import { Injectable } from '@nestjs/common';
import { AssetKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { slugify } from '../../common/utils/slug.util';
import { renderDesignPage } from '../../render/design';
import {
  audioExtension,
  captionsSrt,
  designDocSchema,
  designNotesText,
  exportableAudio,
  exportableGifs,
  exportablePageIndices,
  exportableVideos,
  pageCaption,
  pageDuration,
  pageVoice,
  voiceScript,
  videoExtension,
  type DesignDoc,
} from '../../render/design-doc';
import { designToPdf } from '../../render/design-pdf';
import { svgToJpeg, svgToPixels } from '../../render/raster';
import { blendTransition, encodeGif, planGif, transitionProgress, type RgbaFrame } from '../../render/gif';
import { morphPage } from '../../render/morph';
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
  /** Pistes audio jointes au ZIP (voix off, musique, sons). */
  audioTracks?: number;
  /** Clips vidéo joints au ZIP. */
  videoClips?: number;
  /** GIF animés : intégrés animés au SVG, joints tels quels au ZIP JPG, 0 au PDF fixe. */
  gifImages?: number;
  expiresAt: string;
}

export interface StudioExportFile {
  data: Buffer;
  fileName: string;
  mimeType: string;
  pages: number;
  notesPages: number;
  audioTracks: number;
  videoClips: number;
  gifImages: number;
}

/**
 * Produit le fichier d'export d'une création : PDF (notes en pages de fin),
 * GIF animé de la page composée, SVG ou JPG par page (ZIP dès qu'il y a plusieurs pages ou des notes à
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
  if (input.format === 'gif') {
    // GIF animé de la page composée : animations d'éléments jouées image par
    // image (10 par seconde, total borné), vrai GIF89a en boucle. Les notes
    // ne voyagent pas dans un GIF : refus clair plutôt que perte silencieuse.
    if (input.includeNotes) {
      throw new Error(
        'Les notes du présentateur ne voyagent pas dans un GIF : exportez en PDF ou JPG pour les joindre',
      );
    }
    const seconds = Math.min(4, Math.max(0.5, input.gifSeconds ?? 2));
    const side = Math.min(720, Math.max(240, Math.round(input.gifSide ?? 720)));
    const plan = planGif(pages.length, seconds);
    const frames: RgbaFrame[] = [];
    for (const [at, index] of pages.entries()) {
      const previous = at > 0 ? frames[frames.length - 1] : undefined;
      const transition = doc.pages[index]?.transition ?? null;
      for (let step = 0; step < plan.framesPerPage; step++) {
        const tMs = (step / plan.framesPerPage) * seconds * 1000;
        // Morph : la page intermédiaire appariée est rendue pour de vrai.
        const frameDoc =
          previous && transition?.kind === 'morph' && at > 0
            ? { ...doc, pages: doc.pages.map((p, i) => (i === index ? morphPage(doc.pages[pages[at - 1]!]!, p, transitionProgress(transition, tMs, seconds)) : p)) }
            : doc;
        const svg = renderDesignPage(frameDoc, index, { projectName, frameTimeMs: tMs, captions: true });
        const frame = svgToPixels(svg, { size: side });
        frames.push(
          previous && transition && transition.kind !== 'morph'
            ? blendTransition(previous, frame, transition.kind, transitionProgress(transition, tMs, seconds))
            : frame,
        );
      }
    }
    return {
      data: Buffer.from(encodeGif(frames, plan.delayCs)),
      fileName: `${slug}.gif`,
      mimeType: 'image/gif',
      pages: pages.length,
      notesPages: 0,
      audioTracks: 0,
      videoClips: 0,
      gifImages: exportableGifs(doc, pages).length,
    };
  }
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
      // Le PDF est visuel : audio et vidéo voyagent dans les exports ZIP et la présentation.
      audioTracks: 0,
      videoClips: 0,
      gifImages: 0,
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

  const audio = exportableAudio(doc, pages);
  const videos = exportableVideos(doc, pages);
  const gifs = exportableGifs(doc, pages);
  // SVG : le GIF animé est intégré tel quel dans la page, il bouge à
  // l'ouverture. JPG : image fixe (première image du GIF), donc le fichier
  // animé d'origine voyage dans le ZIP pour ne rien perdre.
  const joinedGifs = input.format === 'jpg' ? gifs : [];
  const srt = captionsSrt(doc, pages);
  const script = voiceScript(doc, pages);
  if (pages.length === 1 && !notes && !audio.length && !videos.length && !joinedGifs.length && !srt && !script) {
    return {
      data: renderPage(pages[0]),
      fileName: `${slug}.${extension}`,
      mimeType: input.format === 'jpg' ? 'image/jpeg' : 'image/svg+xml',
      pages: 1,
      notesPages: 0,
      audioTracks: 0,
      videoClips: 0,
      gifImages: gifs.length,
    };
  }
  const entries: ZipEntry[] = pages.map((index) => ({
    path: `${slug}/${slug}-page-${index + 1}.${extension}`,
    data: renderPage(index),
  }));
  if (notes) entries.push({ path: `${slug}/notes.txt`, data: notes });
  // Audio joint tel quel (décodé de la data URL bornée) + manifeste lisible :
  // nom, type, page, volume et rognage, pour remonter la voix off ailleurs.
  const manifest: string[] = [];
  audio.forEach((track, i) => {
    const file = `${slug}-audio-${i + 1}.${audioExtension(track)}`;
    entries.push({
      path: `${slug}/audio/${file}`,
      data: Buffer.from(track.src.split(',')[1] ?? '', 'base64'),
    });
    const page = track.pageId ? doc.pages.findIndex((pg) => pg.id === track.pageId) + 1 : 0;
    manifest.push(
      `${file} — ${track.name} (${track.kind}${page ? `, page ${page}` : ', toute la création'}, ` +
        `volume ${Math.round(track.volume * 100)} %${track.muted ? ', muet' : ''}${track.loop ? ', boucle' : ''}, ` +
        `${(track.startSec ?? 0).toFixed(1)} s à ${(track.endSec ?? track.durationSec).toFixed(1)} s)`,
    );
  });
  if (manifest.length) entries.push({ path: `${slug}/audio.txt`, data: `${manifest.join('\n')}\n` });
  // Vidéo jointe telle quelle (décodée de la data URL bornée) + manifeste
  // avec la timeline, pour remonter le montage ailleurs.
  if (videos.length || srt || script) {
    const videoManifest: string[] = [
      `Timeline : ${pages
        .map(
          (i) =>
            `page ${i + 1} ${pageDuration(doc.pages[i]).toFixed(1)} s` +
            (doc.pages[i].transition
              ? `, transition ${doc.pages[i].transition.kind} ${doc.pages[i].transition.durationSec.toFixed(1)} s`
              : '') +
            (pageCaption(doc.pages[i]) ? `, sous-titre « ${pageCaption(doc.pages[i])!.text} »` : '') +
            (pageVoice(doc.pages[i]) ? `, voix de synthèse « ${pageVoice(doc.pages[i])!.text} »` : ''),
        )
        .join(', ')}`,
    ];
    videos.forEach(({ el, pageIndex }, i) => {
      const file = `${slug}-video-${i + 1}.${videoExtension(el)}`;
      entries.push({
        path: `${slug}/video/${file}`,
        data: Buffer.from(el.src.split(',')[1] ?? '', 'base64'),
      });
      videoManifest.push(
        `${file} — ${el.name ?? 'Clip'} (page ${pageIndex + 1}, ` +
          `volume ${Math.round(el.volume * 100)} %${el.muted ? ', muet' : ''}${el.loop ? ', boucle' : ''}, ` +
          `${(el.startSec ?? 0).toFixed(1)} s à ${(el.endSec ?? el.durationSec).toFixed(1)} s)`,
      );
    });
    entries.push({ path: `${slug}/video.txt`, data: `${videoManifest.join('\n')}\n` });
    if (srt) entries.push({ path: `${slug}/${slug}-sous-titres.srt`, data: srt });
    if (script) entries.push({ path: `${slug}/${slug}-voix-synthese.txt`, data: script });
  }
  if (joinedGifs.length) {
    const gifManifest: string[] = [];
    joinedGifs.forEach(({ el, pageIndex }, i) => {
      const file = `${slug}-gif-${i + 1}.gif`;
      entries.push({
        path: `${slug}/gif/${file}`,
        data: Buffer.from(el.src.split(',')[1] ?? '', 'base64'),
      });
      gifManifest.push(
        `${file} — ${el.name ?? el.alt ?? 'GIF animé'} (page ${pageIndex + 1}, ${el.naturalWidth} × ${el.naturalHeight} px, animé tel quel ; la page JPG montre sa première image)`,
      );
    });
    entries.push({ path: `${slug}/gif.txt`, data: `${gifManifest.join('\n')}\n` });
  }
  return {
    data: createZip(entries),
    fileName: `${slug}-${extension}.zip`,
    mimeType: 'application/zip',
    pages: pages.length,
    notesPages: notes ? 1 : 0,
    audioTracks: audio.length,
    videoClips: videos.length,
    gifImages: gifs.length,
  };
}

/** Exports du Studio produits par le worker : PDF d'impression, GIF animé, SVG ou JPG. */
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
      audioTracks: file.audioTracks,
      videoClips: file.videoClips,
      gifImages: file.gifImages,
      expiresAt: new Date(Date.now() + EXPORT_RETENTION_DAYS * 86_400_000).toISOString(),
    };
    await this.prisma.generationJob.update({
      where: { id: jobId },
      data: { result: result as unknown as Prisma.InputJsonValue },
    });
    return result;
  }
}
