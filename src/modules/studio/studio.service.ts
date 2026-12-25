import {
  BadRequestException,
  ConflictException,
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
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { domainToASCII } from 'node:url';
import { buildDesignSiteHtml, buildDesignSiteLockHtml } from '../../render/design-site';
import { sanitizeSvg } from '../../render/svg';
import { videoExportPlan } from '../../render/video-plan';
import { JobsService } from '../jobs/jobs.service';
import type {
  CreateStudioDesignDto,
  ExportStudioDesignDto,
  VideoPlanStudioDesignDto,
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
  format: 'pdf' | 'svg' | 'jpg' | 'gif';
  pages: number[];
  cropMarks: boolean;
  includeNotes?: boolean;
  quality?: number;
  /** GIF animé : durée par page (s) et côté le plus long (px), bornés au DTO. */
  gifSeconds?: number;
  gifSide?: number;
}

/** Instantanés conservés par création ; les plus anciens sont purgés. */
export const MAX_STUDIO_VERSIONS = 20;

/** Ligne StudioDesign avec les champs site web (client régénéré au postinstall). */
interface WebRow extends StudioDesign {
  webSlug: string | null;
  webPublishedAt: Date | null;
  webDoc: Prisma.JsonValue | null;
  webViews: number;
  webPasswordHash: string | null;
  webDomain: string | null;
  webDomainToken: string | null;
  webDomainVerifiedAt: Date | null;
}
interface WebDesignDelegate {
  findUnique(args: unknown): Promise<WebRow | null>;
  update(args: unknown): Promise<WebRow>;
}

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

/** Domaine canonique (minuscules, punycode) ou null si la forme est refusée. */
export function normalizeWebDomain(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!cleaned || cleaned.length > 253 || /[\s/:@?#[\]]/.test(cleaned)) return null;
  const ascii = domainToASCII(cleaned);
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split('.');
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
  }
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) return null;
  if (/(?:^|\.)(?:localhost|local|internal)$/.test(ascii)) return null;
  return ascii;
}

export type TxtResolver = (host: string) => Promise<string[][]>;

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

  /**
   * Sauvegarde (automatique côté éditeur) : nom, document, aperçu.
   * Co-édition : quand l'éditeur déclare sa version de base, une sauvegarde
   * reposant sur une version dépassée est refusée en 409 sans rien écraser ;
   * l'écriture elle-même est conditionnée à cette version, donc deux
   * sauvegardes simultanées ne peuvent pas passer toutes les deux.
   */
  async update(designId: string, dto: UpdateStudioDesignDto) {
    const current = await this.findActive(designId);
    const doc = dto.doc ? this.parseDoc(dto.doc) : undefined;
    const baseMs = dto.baseUpdatedAt ? Date.parse(dto.baseUpdatedAt) : null;
    if (doc && baseMs !== null && current.updatedAt.getTime() !== baseMs) {
      throw new ConflictException(
        'Un autre membre vient d’enregistrer cette création : fusion des deux versions requise',
      );
    }
    // Le document change : l'ancien part dans l'historique avant d'être écrasé.
    if (doc && stableStringify(doc) !== stableStringify(current.doc)) {
      await this.snapshot(current);
    }
    const data = {
      ...(dto.name && { name: dto.name.trim() }),
      ...(doc && {
        doc: doc as unknown as Prisma.InputJsonValue,
        width: Math.round(doc.width),
        height: Math.round(doc.height),
      }),
      ...(dto.thumbnail && { thumbnail: dto.thumbnail }),
    };
    if (doc && baseMs !== null) {
      const written = await this.prisma.studioDesign.updateMany({
        where: { id: designId, updatedAt: current.updatedAt, deletedAt: null },
        data,
      });
      if (!written.count) {
        throw new ConflictException(
          'Un autre membre vient d’enregistrer cette création : fusion des deux versions requise',
        );
      }
      return toStudioSummary(await this.findActive(designId));
    }
    const design = await this.prisma.studioDesign.update({
      where: { id: designId },
      data,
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

  /** État du site web de la création (adresse conservée après dépublication). */
  private webState(design: WebRow) {
    return {
      published: Boolean(design.webPublishedAt && design.webSlug),
      slug: design.webSlug ?? null,
      publishedAt: design.webPublishedAt?.toISOString() ?? null,
      views: design.webViews ?? 0,
      passwordProtected: Boolean(design.webPasswordHash),
      domain: design.webDomain ?? null,
      domainVerified: Boolean(design.webDomain && design.webDomainVerifiedAt),
      domainTxtHost: design.webDomain ? `_marka.${design.webDomain}` : null,
      domainTxtValue: design.webDomainToken ?? null,
      dirty: Boolean(
        design.webPublishedAt && design.updatedAt.getTime() > design.webPublishedAt.getTime(),
      ),
    };
  }

  private webDesigns(): WebDesignDelegate {
    return this.prisma.studioDesign as unknown as WebDesignDelegate;
  }

  async webStatus(designId: string) {
    return this.webState((await this.findActive(designId)) as WebRow);
  }

  /**
   * Publie (ou republie) la création comme site web : instantané du document
   * validé, adresse stable générée une fois (nom + suffixe aléatoire, jamais
   * devinable par simple énumération des noms).
   */
  async publishWeb(designId: string) {
    const design = (await this.findActive(designId)) as WebRow;
    const doc = this.parseDoc(design.doc);
    let slug = design.webSlug;
    if (!slug) {
      const base =
        design.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40)
          .replace(/-+$/, '') || 'creation';
      for (let attempt = 0; attempt < 5 && !slug; attempt++) {
        const candidate = `${base}-${randomBytes(4).toString('hex')}`;
        const taken = await this.webDesigns().findUnique({
          where: { webSlug: candidate },
          select: { id: true },
        });
        if (!taken) slug = candidate;
      }
      if (!slug) throw new ConflictException('Adresse du site indisponible, réessayez');
    }
    const updated = await this.webDesigns().update({
      where: { id: designId },
      data: {
        webSlug: slug,
        webPublishedAt: new Date(),
        webDoc: doc as unknown as Prisma.InputJsonValue,
      },
    });
    return this.webState(updated);
  }

  /** Dépublie le site (adresse conservée pour republier à la même adresse). */
  async unpublishWeb(designId: string) {
    await this.findActive(designId);
    const updated = await this.webDesigns().update({
      where: { id: designId },
      data: { webPublishedAt: null, webDoc: Prisma.DbNull },
    });
    return this.webState(updated);
  }

  /** Empreinte scrypt salée ; le mot en clair ne touche jamais la base. */
  private hashWebPassword(password: string): string {
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 32);
    return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
  }

  private verifyWebPassword(password: string, stored: string): boolean {
    const [kind, salt64, hash64] = stored.split('$');
    if (kind !== 'scrypt' || !salt64 || !hash64) return false;
    const expected = Buffer.from(hash64, 'base64url');
    if (expected.length !== 32) return false;
    const actual = scryptSync(password.slice(0, 72), Buffer.from(salt64, 'base64url'), 32);
    return timingSafeEqual(actual, expected);
  }

  /**
   * Jeton d'accès du visiteur : lié à l'adresse et à l'empreinte courante,
   * donc changer ou retirer le mot de passe invalide les anciens accès.
   */
  private webAccessToken(slug: string, stored: string): string {
    return createHmac('sha256', stored).update(`marka-site:${slug}`).digest('hex');
  }

  /** Pose ou retire (null) le mot de passe du site publié. */
  async setWebPassword(designId: string, password: string | null) {
    await this.findActive(designId);
    if (password !== null && (password.length < 4 || password.length > 72))
      throw new BadRequestException('Mot de passe de 4 à 72 caractères');
    const updated = await this.webDesigns().update({
      where: { id: designId },
      data: { webPasswordHash: password === null ? null : this.hashWebPassword(password) },
    });
    return this.webState(updated);
  }

  /**
   * Rattache un domaine personnalisé (ou le retire avec null). La preuve de
   * propriété est un TXT `_marka.<domaine>` portant le jeton renvoyé ici ;
   * tant qu'elle n'est pas vérifiée, le domaine ne sert rien.
   */
  async setWebDomain(designId: string, domain: string | null) {
    const design = (await this.findActive(designId)) as WebRow;
    if (domain === null) {
      const updated = await this.webDesigns().update({
        where: { id: designId },
        data: { webDomain: null, webDomainToken: null, webDomainVerifiedAt: null },
      });
      return this.webState(updated);
    }
    const normalized = normalizeWebDomain(domain);
    if (!normalized)
      throw new BadRequestException('Domaine invalide : écrivez par exemple boutique.gn ou www.boutique.gn');
    if (design.webDomain === normalized) return this.webState(design);
    const taken = await this.webDesigns().findUnique({
      where: { webDomain: normalized },
      select: { id: true },
    });
    if (taken) throw new ConflictException('Ce domaine est déjà rattaché à une autre création');
    const updated = await this.webDesigns().update({
      where: { id: designId },
      data: {
        webDomain: normalized,
        webDomainToken: `marka-verification=${randomBytes(16).toString('hex')}`,
        webDomainVerifiedAt: null,
      },
    });
    return this.webState(updated);
  }

  /** Vérifie le TXT de preuve, borné à 5 secondes, jamais en boucle. */
  async verifyWebDomain(designId: string, resolver: TxtResolver = resolveTxt) {
    const design = (await this.findActive(designId)) as WebRow;
    if (!design.webDomain || !design.webDomainToken)
      throw new BadRequestException('Rattachez d’abord un domaine');
    if (design.webDomainVerifiedAt) return this.webState(design);
    let records: string[][] = [];
    try {
      records = await Promise.race([
        resolver(`_marka.${design.webDomain}`),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error('dns-timeout')), 5000);
          timer.unref?.();
        }),
      ]);
    } catch {
      records = [];
    }
    const found = records.some((chunks) => chunks.join('').trim() === design.webDomainToken);
    if (!found)
      throw new BadRequestException(
        `Enregistrement TXT introuvable sur _marka.${design.webDomain} : ajoutez la valeur indiquée chez votre hébergeur DNS, attendez quelques minutes, puis réessayez`,
      );
    const updated = await this.webDesigns().update({
      where: { id: designId },
      data: { webDomainVerifiedAt: new Date() },
    });
    return this.webState(updated);
  }

  private async publishedWebDesign(slug: string): Promise<WebRow> {
    if (!/^[a-z0-9](?:[a-z0-9-]{1,60}[a-z0-9])$/.test(slug))
      throw new NotFoundException('Site introuvable');
    const design = await this.webDesigns().findUnique({ where: { webSlug: slug } });
    if (!design || design.deletedAt || !design.webPublishedAt || !design.webDoc)
      throw new NotFoundException('Site introuvable');
    return design;
  }

  /**
   * Ouvre un site protégé : renvoie le jeton d'accès si le mot est juste,
   * null sinon (même réponse pour un site sans mot de passe : rien à ouvrir).
   */
  async unlockWeb(slug: string, password: string): Promise<string | null> {
    const design = await this.publishedWebDesign(slug);
    if (!design.webPasswordHash) return null;
    if (!this.verifyWebPassword(password ?? '', design.webPasswordHash)) return null;
    return this.webAccessToken(slug, design.webPasswordHash);
  }

  /** Page publique du site de la création ; 404 si dépubliée ou supprimée. */
  async publicWebHtml(slug: string, accessToken?: string): Promise<string> {
    const design = await this.publishedWebDesign(slug);
    if (design.webPasswordHash) {
      const expected = this.webAccessToken(slug, design.webPasswordHash);
      const given = Buffer.from(accessToken ?? '');
      const wanted = Buffer.from(expected);
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted))
        return buildDesignSiteLockHtml(design.name);
    }
    const doc = this.parseDoc(design.webDoc);
    await this.webDesigns().update({
      where: { id: design.id },
      data: { webViews: { increment: 1 } },
    });
    return buildDesignSiteHtml(design.name, doc);
  }

  /** Page verrouillée avec erreur, après un mot de passe incorrect. */
  async lockedWebHtml(slug: string): Promise<string> {
    const design = await this.publishedWebDesign(slug);
    return buildDesignSiteLockHtml(design.name, true);
  }

  /** Création publiée et domaine prouvé pour ce nom d'hôte, sinon 404. */
  private async publishedWebDesignByDomain(host: string): Promise<WebRow> {
    const domain = normalizeWebDomain((host ?? '').split(':')[0]);
    if (!domain) throw new NotFoundException('Site introuvable');
    const design = await this.webDesigns().findUnique({ where: { webDomain: domain } });
    if (
      !design || design.deletedAt || !design.webPublishedAt || !design.webDoc ||
      !design.webSlug || !design.webDomainVerifiedAt
    )
      throw new NotFoundException('Site introuvable');
    return design;
  }

  /** Page publique servie sous le domaine personnalisé vérifié. */
  async publicWebHtmlByDomain(host: string, cookieHeader = '') {
    const design = await this.publishedWebDesignByDomain(host);
    const match = new RegExp(`(?:^|;\\s*)marka_site_${design.webSlug!.replace(/-/g, '\\-')}=([a-f0-9]{64})`).exec(cookieHeader);
    return { slug: design.webSlug!, html: await this.publicWebHtml(design.webSlug!, match?.[1]) };
  }

  async unlockWebByDomain(host: string, password: string) {
    const design = await this.publishedWebDesignByDomain(host);
    return { slug: design.webSlug!, token: await this.unlockWeb(design.webSlug!, password) };
  }

  async lockedWebHtmlByDomain(host: string) {
    const design = await this.publishedWebDesignByDomain(host);
    return this.lockedWebHtml(design.webSlug!);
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

  /**
   * Plan borné de l'export vidéo monté, relu sur le document enregistré :
   * durées réelles de la timeline et pistes mixées, rien d'inventé.
   */
  async videoPlan(designId: string, dto: VideoPlanStudioDesignDto) {
    const design = await this.findActive(designId);
    const doc = this.parseDoc(design.doc);
    const pages = exportablePageIndices(doc, dto.pages);
    if (!pages.length) {
      throw new BadRequestException(
        'Aucune page visible à exporter : toutes les pages sont masquées ou hors de la sélection',
      );
    }
    return videoExportPlan(doc, pages, dto.maxSide ?? 720);
  }

  /** PDF, SVG, JPG ou GIF animé, produit par le worker (0 crédit). Pages masquées exclues. */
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
      gifSeconds: dto.gifSeconds ?? 2,
      gifSide: dto.gifSide ?? 720,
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
