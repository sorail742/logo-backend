import { Injectable } from '@nestjs/common';
import { AssetKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { slugify } from '../../common/utils/slug.util';
import { renderDesignPage } from '../../render/design';
import {
  designDocSchema,
  designNotesText,
  exportablePageIndices,
  type DesignDoc,
} from '../../render/design-doc';
import { designToPdf } from '../../render/design-pdf';
import { svgToJpeg } from '../../render/raster';
import { createZip, type ZipEntry } from '../../render/zip';
import { EXPORT_RETENTION_DAYS } from '../logos/logo-export.service';
import type { StudioExportInput } from './studio.service';

/** Résultat enregistré dans GenerationJob.result (lien signé exposé par GET /jobs/:jid). */
export interface StudioExportResult {
  assetId: string;
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  pages: number;
  /** Pages de notes jointes (PDF) ou 1 si notes.txt est dans le ZIP, sinon 0. */
  notesPages?: number;
  expiresAt: string;
}

export interface StudioExportFile {
  data: Buffer;
  fileName: string;
  mimeType: string;
  pages: number;
  notesPages: number;
}

/**
 * Produit le fichier d'export d'une création : PDF (notes en pages de fin),
 * SVG ou JPG par page (ZIP dès qu'il y a plusieurs pages ou des notes à
 * joindre en notes.txt). Les pages masquées sont exclues même si l'entrée de
 * la tâche les contient (ancienne tâche, sélection explicite) ; aucune page
 * visible = erreur claire. Exporté pour les tests.
 */
export async function buildStudioExport(
  doc: DesignDoc,
  name: string,
  input: StudioExportInput,
  projectName?: string,
): Promise<StudioExportFile> {
  const pages = exportablePageIndices(doc, input.pages);
  if (!pages.length) {
    throw new Error('Aucune page visible à exporter : toutes les pages sont masquées');
  }
  const slug = slugify(name) || 'creation';
  const notes = input.includeNotes ? designNotesText(doc, pages) : '';
  const notesPages = notes ? pages.filter((i) => doc.pages[i].notes?.trim()).length : 0;

  if (input.format === 'pdf') {
    const data = await designToPdf(doc, {
      title: name,
      pages,
      cropMarks: input.cropMarks,
      projectName,
      includeNotes: !!input.includeNotes,
    });
    return {
      data,
      fileName: `${slug}.pdf`,
      mimeType: 'application/pdf',
      pages: pages.length,
      notesPages,
    };
  }

  const extension = input.format === 'jpg' ? 'jpg' : 'svg';
  const renderPage = (index: number): Buffer => {
    const svg = renderDesignPage(doc, index, { projectName });
    if (input.format !== 'jpg') return Buffer.from(svg);
    // JPG à la taille du document (côté le plus long borné), qualité demandée.
    const size = Math.min(4000, Math.max(16, Math.round(Math.max(doc.width, doc.height))));
    return svgToJpeg(svg, { size, quality: input.quality ?? 92 });
  };

  if (pages.length === 1 && !notes) {
    return {
      data: renderPage(pages[0]),
      fileName: `${slug}.${extension}`,
      mimeType: input.format === 'jpg' ? 'image/jpeg' : 'image/svg+xml',
      pages: 1,
      notesPages: 0,
    };
  }
  const entries: ZipEntry[] = pages.map((index) => ({
    path: `${slug}/${slug}-page-${index + 1}.${extension}`,
    data: renderPage(index),
  }));
  if (notes) entries.push({ path: `${slug}/notes.txt`, data: notes });
  return {
    data: createZip(entries),
    fileName: `${slug}-${extension}.zip`,
    mimeType: 'application/zip',
    pages: pages.length,
    notesPages: notes ? 1 : 0,
  };
}

/** Exports du Studio produits par le worker : PDF d'impression, SVG ou JPG. */
@Injectable()
export class StudioExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async runJob(jobId: string): Promise<StudioExportResult> {
    const job = await this.prisma.generationJob.findUniqueOrThrow({
      where: { id: jobId },
      include: { project: { select: { workspaceId: true } } },
    });
    const input = job.input as unknown as StudioExportInput;
    const design = await this.prisma.studioDesign.findUniqueOrThrow({
      where: { id: input.designId },
      include: { project: { select: { title: true, chosenName: { select: { value: true } } } } },
    });
    // Texte dynamique {{projet}} : nom retenu, sinon titre de travail du projet.
    const projectName = design.project.chosenName?.value ?? design.project.title;
    const doc = designDocSchema.parse(design.doc);
    const file = await buildStudioExport(doc, design.name, input, projectName);

    const storageKey = `studio/${job.project.workspaceId}/${design.id}/${jobId}/${file.fileName}`;
    await this.storage.put(storageKey, file.data, file.mimeType);
    const asset = await this.prisma.asset.create({
      data: {
        kind: AssetKind.EXPORT,
        name: file.fileName,
        storageKey,
        mimeType: file.mimeType,
        sizeBytes: file.data.length,
        tags: [`studio:${design.id}`, `job:${jobId}`],
      },
    });
    const result: StudioExportResult = {
      assetId: asset.id,
      storageKey,
      fileName: file.fileName,
      sizeBytes: file.data.length,
      pages: file.pages,
      notesPages: file.notesPages,
      expiresAt: new Date(Date.now() + EXPORT_RETENTION_DAYS * 86_400_000).toISOString(),
    };
    await this.prisma.generationJob.update({
      where: { id: jobId },
      data: { result: result as unknown as Prisma.InputJsonValue },
    });
    return result;
  }
}
