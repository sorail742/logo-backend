import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { JobKind, Prisma, type StudioDesign } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  designDocSchema,
  exportablePageIndices,
  MAX_DOC_BYTES,
  MAX_PAGES,
  type DesignDoc,
} from '../../render/design-doc';
import { sanitizeSvg } from '../../render/svg';
import { JobsService } from '../jobs/jobs.service';
import type {
  CreateStudioDesignDto,
  ExportStudioDesignDto,
  UpdateStudioDesignDto,
} from './studio.dto';
import { toStudioDesign, toStudioSummary } from './studio.presenter';

interface Ctx {
  projectId: string;
  workspaceId: string;
  actorId: string;
}

/** Entrée d'une tâche DESIGN_EXPORT (pages déjà résolues, masquées exclues). */
export interface StudioExportInput {
  designId: string;
  format: 'pdf' | 'svg' | 'jpg';
  pages: number[];
  cropMarks: boolean;
  includeNotes?: boolean;
  quality?: number;
}

/** Instantanés conservés par création ; les plus anciens sont purgés. */
export const MAX_STUDIO_VERSIONS = 20;

const SUMMARY_ORDER = [{ updatedAt: 'desc' as const }, { id: 'desc' as const }];

/** Sérialisation stable (clés triées) pour comparer deux documents. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Studio de création : publications, affiches, flyers, cartes, présentations (documents). */
@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  /**
   * Valide un document reçu de l'éditeur : schéma, taille totale et SVG intégrés (nettoyés
   * comme un logo importé, §14.1). Erreurs au format problem+json.
   */
  parseDoc(raw: unknown): DesignDoc {
    if ((JSON.stringify(raw) ?? '').length > MAX_DOC_BYTES) {
      throw new PayloadTooLargeException(
        'Création trop lourde : réduisez le nombre ou la taille des images',
      );
    }
    const parsed = designDocSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Document de création invalide',
        errors: parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    const doc = parsed.data;
    for (const page of doc.pages) {
      for (const el of page.elements) {
        if (el.type !== 'svg') continue;
        const clean = sanitizeSvg(el.svg);
        if (!clean)
          throw new UnprocessableEntityException(`SVG non pris en charge dans l’élément ${el.id}`);
        el.svg = clean;
      }
    }
    return doc;
  }

  /** Création active (hors corbeille) ou 404 : une création supprimée n'existe plus. */
  private async findActive(designId: string): Promise<StudioDesign> {
    const design = await this.prisma.studioDesign.findUnique({ where: { id: designId } });
    if (!design || design.deletedAt) throw new NotFoundException('Création introuvable');
    return design;
  }

  /** Liste d'un projet : créations actives, ou corbeille seule avec trash. */
  async list(projectId: string, trash = false) {
    const rows = await this.prisma.studioDesign.findMany({
      where: { projectId, deletedAt: trash ? { not: null } : null },
      orderBy: SUMMARY_ORDER,
      take: 200,
    });
    return rows.map(toStudioSummary);
  }

  async create(ctx: Ctx, dto: CreateStudioDesignDto) {
    const doc = this.parseDoc(dto.doc);
    const design = await this.prisma.studioDesign.create({
      data: {
        projectId: ctx.projectId,
        name: dto.name.trim(),
        format: dto.format,
        width: Math.round(doc.width),
        height: Math.round(doc.height),
        doc: doc as unknown as Prisma.InputJsonValue,
        thumbnail: dto.thumbnail ?? null,
        createdById: ctx.actorId,
      },
    });
    return toStudioDesign(design);
  }

  async get(designId: string) {
    const design = await this.findActive(designId);
    // Document relu validé comme à la duplication et à l'export : un document
    // corrompu est refusé proprement au lieu de planter l'éditeur, et les
    // dimensions renvoyées sont celles du document validé.
    const doc = this.parseDoc(design.doc);
    return toStudioDesign({
      ...design,
      doc: doc as unknown as Prisma.JsonValue,
      width: Math.round(doc.width),
      height: Math.round(doc.height),
    });
  }

  /**
   * Instantané de l'état courant avant qu'il soit remplacé, sauf s'il est déjà
   * le dernier instantané (sauvegardes automatiques répétées). Plafond de
   * MAX_STUDIO_VERSIONS : les plus anciens sont purgés.
   */
  private async snapshot(design: StudioDesign) {
    const latest = await this.prisma.studioDesignVersion.findFirst({
      where: { designId: design.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { doc: true },
    });
    if (latest && stableStringify(latest.doc) === stableStringify(design.doc)) return;
    await this.prisma.studioDesignVersion.create({
      data: {
        designId: design.id,
        name: design.name,
        doc: design.doc as Prisma.InputJsonValue,
        thumbnail: design.thumbnail,
      },
    });
    const stale = await this.prisma.studioDesignVersion.findMany({
      where: { designId: design.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: MAX_STUDIO_VERSIONS,
      select: { id: true },
    });
    if (stale.length) {
      await this.prisma.studioDesignVersion.deleteMany({
        where: { id: { in: stale.map((v) => v.id) } },
      });
    }
  }

  /** Sauvegarde (automatique côté éditeur) : nom, document, aperçu. */
  async update(designId: string, dto: UpdateStudioDesignDto) {
    const current = await this.findActive(designId);
    const doc = dto.doc ? this.parseDoc(dto.doc) : undefined;
    // Le document change : l'ancien part dans l'historique avant d'être écrasé.
    if (doc && stableStringify(doc) !== stableStringify(current.doc)) {
      await this.snapshot(current);
    }
    const design = await this.prisma.studioDesign.update({
      where: { id: designId },
      data: {
        ...(dto.name && { name: dto.name.trim() }),
        ...(doc && {
          doc: doc as unknown as Prisma.InputJsonValue,
          width: Math.round(doc.width),
          height: Math.round(doc.height),
        }),
        ...(dto.thumbnail && { thumbnail: dto.thumbnail }),
      },
    });
    return toStudioSummary(design);
  }

  async duplicate(designId: string, actorId: string) {
    const source = await this.findActive(designId);
    // Document relu validé avant copie : un document corrompu est refusé
    // proprement au lieu d'être dupliqué tel quel.
    const doc = this.parseDoc(source.doc);
    const copy = await this.prisma.studioDesign.create({
      data: {
        projectId: source.projectId,
        name: `${source.name} (copie)`.slice(0, 120),
        format: source.format,
        width: Math.round(doc.width),
        height: Math.round(doc.height),
        doc: doc as unknown as Prisma.InputJsonValue,
        thumbnail: source.thumbnail,
        createdById: actorId,
      },
    });
    return toStudioDesign(copy);
  }

  /** Favori / non-favori ; renvoie le résumé à jour. */
  async setFavorite(designId: string, isFavorite: boolean) {
    await this.findActive(designId);
    const design = await this.prisma.studioDesign.update({
      where: { id: designId },
      data: { isFavorite },
    });
    return toStudioSummary(design);
  }

  /** Suppression douce : la création part à la corbeille, restaurable. */
  async remove(designId: string) {
    await this.findActive(designId);
    await this.prisma.studioDesign.update({
      where: { id: designId },
      data: { deletedAt: new Date() },
    });
  }

  /** Sortie de corbeille ; déjà active = résumé inchangé (idempotent). */
  async undelete(designId: string) {
    const design = await this.prisma.studioDesign.findUnique({ where: { id: designId } });
    if (!design) throw new NotFoundException('Création introuvable');
    if (!design.deletedAt) return toStudioSummary(design);
    const restored = await this.prisma.studioDesign.update({
      where: { id: designId },
      data: { deletedAt: null },
    });
    return toStudioSummary(restored);
  }

  /** Historique : instantanés du plus récent au plus ancien, sans les documents. */
  async listVersions(designId: string) {
    await this.findActive(designId);
    const rows = await this.prisma.studioDesignVersion.findMany({
      where: { designId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_STUDIO_VERSIONS,
      select: { id: true, name: true, createdAt: true, doc: true },
    });
    return rows.map(({ doc, ...version }) => ({
      ...version,
      pageCount:
        doc && typeof doc === 'object' && Array.isArray((doc as { pages?: unknown }).pages)
          ? Math.min((doc as { pages: unknown[] }).pages.length, MAX_PAGES)
          : 0,
    }));
  }

  private async findVersion(designId: string, versionId: string) {
    const design = await this.findActive(designId);
    const version = await this.prisma.studioDesignVersion.findFirst({
      where: { id: versionId, designId },
    });
    if (!version) throw new NotFoundException('Version introuvable');
    return { design, version };
  }

  /** Restaure un instantané ; l'état courant est d'abord mis dans l'historique. */
  async restoreVersion(designId: string, versionId: string) {
    const { design, version } = await this.findVersion(designId, versionId);
    // Valider AVANT l'instantané : une version corrompue est refusée sans
    // toucher ni à la création ni à l'historique.
    const doc = this.parseDoc(version.doc);
    await this.snapshot(design);
    const restored = await this.prisma.studioDesign.update({
      where: { id: designId },
      data: {
        name: version.name,
        doc: doc as unknown as Prisma.InputJsonValue,
        thumbnail: version.thumbnail,
        width: Math.round(doc.width),
        height: Math.round(doc.height),
      },
    });
    return toStudioDesign(restored);
  }

  /** Duplique un instantané en nouvelle création du même projet (résumé). */
  async duplicateVersion(designId: string, versionId: string, actorId: string) {
    const { design, version } = await this.findVersion(designId, versionId);
    const doc = this.parseDoc(version.doc);
    const copy = await this.prisma.studioDesign.create({
      data: {
        projectId: design.projectId,
        name: `${version.name} (copie)`.slice(0, 120),
        format: design.format,
        width: Math.round(doc.width),
        height: Math.round(doc.height),
        doc: doc as unknown as Prisma.InputJsonValue,
        thumbnail: version.thumbnail,
        createdById: actorId,
      },
    });
    return toStudioSummary(copy);
  }

  /** PDF, SVG ou JPG, produit par le worker (0 crédit). Pages masquées exclues. */
  async requestExport(
    ctx: Ctx,
    designId: string,
    dto: ExportStudioDesignDto,
    idempotencyKey: string,
  ) {
    const design = await this.findActive(designId);
    const doc = this.parseDoc(design.doc);
    const pages = exportablePageIndices(doc, dto.pages);
    if (!pages.length) {
      throw new BadRequestException(
        'Aucune page visible à exporter : toutes les pages sont masquées ou hors de la sélection',
      );
    }
    const input: StudioExportInput = {
      designId,
      format: dto.format,
      pages,
      cropMarks: dto.cropMarks ?? false,
      includeNotes: dto.includeNotes ?? false,
      quality: dto.quality ?? 92,
    };
    return this.jobs.enqueue({
      workspaceId: ctx.workspaceId,
      projectId: ctx.projectId,
      kind: JobKind.DESIGN_EXPORT,
      input: input as unknown as Prisma.InputJsonValue,
      cost: 0,
      idempotencyKey,
      actorId: ctx.actorId,
    });
  }
}
