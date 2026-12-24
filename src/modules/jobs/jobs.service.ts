import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { JobKind, JobStatus, LedgerReason, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REDIS } from '../../common/redis/redis.module';
import { StorageService } from '../../common/storage/storage.service';
import { normalizeIdempotencyKey } from '../../common/utils/idempotency.util';
import { slugify } from '../../common/utils/slug.util';
import { IMAGE_ASPECTS, IMAGE_STYLES } from '../../shared/ai-schemas';
import { FREE_DAILY_QUOTAS } from '../../shared/credit-costs';
import { GENERATION_ATTEMPTS, GENERATION_QUEUE, GenerationJobData } from '../../shared/queues';
import { CreditsService } from '../credits/credits.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { GenerationRunnerService } from './generation-runner.service';
import { JobEventsService } from './job-events.service';
import {
  toImageDetailDto,
  toJobAcceptedDto,
  toImageStatsDto,
  toJobDto,
  toRecentImageJobDto,
  toRecentPromptDto,
  toImageDeletedDto,
  toImageFavoriteDto,
  toImageTitleDto,
  toJobCanceledDto,
} from './jobs.presenter';

export interface EnqueueParams {
  workspaceId: string;
  projectId: string;
  kind: JobKind;
  input: Prisma.InputJsonValue;
  cost: number;
  idempotencyKey: string | undefined;
  actorId: string;
}

const IDEMPOTENCY_TTL_S = 24 * 3600;
const TERMINAL = new Set<JobStatus>([JobStatus.SUCCEEDED, JobStatus.FAILED, JobStatus.CANCELED]);

@Injectable()
export class JobsService implements OnModuleInit {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly credits: CreditsService,
    @InjectQueue(GENERATION_QUEUE) private readonly queue: Queue<GenerationJobData>,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly moduleRef: ModuleRef,
    private readonly events: JobEventsService,
  ) {}

  /**
   * Cycle d'une génération (§11.4) : idempotence, débit + création de la tâche QUEUED dans
   * une même transaction, puis mise en file BullMQ. Renvoie l'identifiant de la tâche.
   */
  async enqueue(p: EnqueueParams): Promise<{ jobId: string; costCredits: number }> {
    const key = normalizeIdempotencyKey(p.idempotencyKey);
    const redisKey = `idem:gen:${p.workspaceId}:${key}`;

    const reserved = await this.redis.set(redisKey, 'pending', 'EX', IDEMPOTENCY_TTL_S, 'NX');
    if (!reserved) {
      const existing = await this.redis.get(redisKey);
      if (!existing || existing === 'pending') {
        throw new ConflictException('Requête identique déjà en cours de traitement');
      }
      const job = await this.prisma.generationJob.findUnique({ where: { id: existing } });
      if (job) return toJobAcceptedDto({ jobId: job.id, costCredits: job.costCredits });
    }

    try {
      const job = await this.prisma.$transaction(async (tx) => {
        const costCredits = await this.resolveCost(tx, p);
        const created = await tx.generationJob.create({
          data: {
            projectId: p.projectId,
            kind: p.kind,
            input: p.input,
            costCredits,
            status: JobStatus.QUEUED,
            requestedById: p.actorId,
          },
        });
        // Décrément conditionnel : en cas de course, la transaction entière est annulée.
        await this.credits.debit(tx, {
          workspaceId: p.workspaceId,
          amount: costCredits,
          reason: LedgerReason.GENERATION,
          jobId: created.id,
          actorId: p.actorId,
          note: p.kind,
        });
        return created;
      });

      await this.queue.add(
        p.kind,
        { jobId: job.id },
        {
          jobId: job.id,
          attempts: GENERATION_ATTEMPTS,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      );
      await this.redis.set(redisKey, job.id, 'EX', IDEMPOTENCY_TTL_S);
      this.runInline(job.id);
      if (job.costCredits > 0) {
        const { creditBalance } = await this.credits.balance(p.workspaceId);
        await this.notifications.creditsDebited(
          p.workspaceId,
          creditBalance + job.costCredits,
          creditBalance,
        );
      }
      return toJobAcceptedDto({ jobId: job.id, costCredits: job.costCredits });
    } catch (err) {
      await this.redis.del(redisKey);
      throw err;
    }
  }

  /**
   * Au démarrage en mode intégré, reprendre les tâches restées QUEUED
   * (créées avant l'activation du mode intégré, ou pendant un redéploiement
   * avant leur prise en charge). Sans cela, elles resteraient en attente
   * pour toujours, crédits déjà débités. La prise en charge atomique du
   * runner (QUEUED → RUNNING) évite tout doublon avec un worker éventuel.
   * Les tâches RUNNING ne sont pas reprises : leur exécution a pu produire
   * des effets partiels, les relancer risquerait des doublons.
   */
  onModuleInit() {
    if (this.config.get<boolean>('JOBS_INLINE') === false) return;
    setImmediate(() => {
      void this.recoverQueuedJobs().catch((err: Error) => {
        this.logger.warn(`Reprise des tâches en file impossible : ${err.message}`);
      });
    });
  }

  /** Exécute, une à une, les plus anciennes tâches encore en file. Renvoie leur nombre. */
  async recoverQueuedJobs(limit = 20): Promise<number> {
    if (this.config.get<boolean>('JOBS_INLINE') === false) return 0;
    const queued = await this.prisma.generationJob.findMany({
      where: { status: JobStatus.QUEUED },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    if (queued.length === 0) return 0;
    const runner = this.getRunner();
    if (!runner) return 0;
    this.logger.log(`Reprise de ${queued.length} tâche(s) restée(s) en file (mode intégré)`);
    for (const { id } of queued) {
      try {
        await runner.processById(id);
      } catch (err) {
        // processById a déjà marqué l'échec et remboursé ; continuer les suivantes.
        this.logger.warn(`Tâche ${id} (reprise) : ${(err as Error).message}`);
      }
    }
    return queued.length;
  }

  private getRunner(): GenerationRunnerService | null {
    try {
      // Import paresseux : un import statique créerait un cycle avec les
      // modules générateurs qui dépendent eux-mêmes de JobsService.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { GenerationRunnerService } = require('./generation-runner.service') as {
        GenerationRunnerService: new (...args: never[]) => GenerationRunnerService;
      };
      return this.moduleRef.get(GenerationRunnerService, { strict: false });
    } catch (err) {
      this.logger.warn(`Mode intégré indisponible : ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Mode intégré (défaut) : l'API exécute la tâche elle-même, sans worker
   * séparé. La tâche reste aussi en file BullMQ ; la prise en charge
   * atomique évite tout doublon si un worker tourne en parallèle.
   */
  private runInline(jobId: string) {
    if (this.config.get<boolean>('JOBS_INLINE') === false) return;
    setImmediate(() => {
      const runner = this.getRunner();
      if (!runner) return;
      runner.processById(jobId).catch((err: Error) => {
        this.logger.warn(`Tâche ${jobId} (mode intégré) : ${err.message}`);
      });
    });
  }

  /** Coût à débiter : le prix plein si le solde suffit, 0 si le quota quotidien gratuit le couvre. */
  private async resolveCost(tx: Prisma.TransactionClient, p: EnqueueParams): Promise<number> {
    if (p.cost <= 0) return 0;
    const ws = await tx.workspace.findUniqueOrThrow({
      where: { id: p.workspaceId },
      select: { creditBalance: true },
    });
    if (ws.creditBalance >= p.cost) return p.cost;

    const quota = FREE_DAILY_QUOTAS[p.kind] ?? 0;
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const usedToday = await tx.generationJob.count({
      where: {
        kind: p.kind,
        costCredits: 0,
        createdAt: { gte: startOfDay },
        status: { not: JobStatus.FAILED },
        project: { workspaceId: p.workspaceId },
      },
    });
    if (usedToday < quota) return 0;

    throw new HttpException(
      {
        message: 'Crédits insuffisants et quota gratuit du jour atteint',
        code: 'INSUFFICIENT_CREDITS',
        quota,
        usedToday,
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  /** Tâche ; ses fichiers ne sont signés que pour qui peut télécharger (§3). */
  async get(jobId: string, { canDownload = true }: { canDownload?: boolean } = {}) {
    const job = await this.prisma.generationJob.findUniqueOrThrow({
      where: { id: jobId },
      select: {
        id: true,
        projectId: true,
        kind: true,
        status: true,
        costCredits: true,
        provider: true,
        error: true,
        result: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
      },
    });
    return toJobDto(
      job,
      canDownload ? await this.publicResult(job.result) : withoutFiles(job.result),
    );
  }

  /**
   * Résultat exposé : un fichier produit est servi par une URL signée tant qu'il existe ; une
   * liste d'images (Studio) l'est image par image.
   */
  private async publicResult(result: Prisma.JsonValue) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
    const record = result as Record<string, Prisma.JsonValue>;
    if (Array.isArray(record.images)) {
      // Résultat relu en base : une entrée hors forme (nulle, identifiant ou
      // clé absents, dimensions absurdes) est sautée et signalée expirée,
      // jamais une erreur qui masque tout le lot. Un lot fait 4 images au
      // plus ; borne large pour les anciens lots.
      const entries = record.images.slice(0, 16).map((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
        const { assetId, storageKey, width, height } = entry as Record<string, unknown>;
        if (
          typeof assetId !== 'string' || !assetId || assetId.length > 128 ||
          typeof storageKey !== 'string' || !storageKey || storageKey.length > 512
        ) return null;
        const dimension = (value: unknown) =>
          Number.isInteger(value) && (value as number) > 0 && (value as number) <= 8192
            ? (value as number)
            : 0;
        return { assetId, storageKey, width: dimension(width), height: dimension(height) };
      });
      const images = await Promise.all(
        entries.map(async (entry, index) => {
            if (!entry) return null;
            const { assetId, storageKey, width, height } = entry;
            const asset = await this.prisma.asset.findUnique({
              where: { id: assetId },
              select: { name: true, tags: true, sizeBytes: true, mimeType: true },
            });
            if (!asset) return null;
            // Deux URL signées : affichage dans la page, et téléchargement
            // direct (pièce jointe) pour garder l'image sans passer par le Studio.
            const [url, downloadUrl] = await Promise.all([
              this.storage.signedUrl(storageKey, { inline: true }),
              this.storage.signedUrl(storageKey, {
                fileName: asset.name.startsWith('marka-') ? asset.name : `marka-${asset.name || `image-${index + 1}.png`}`,
              }),
            ]);
            // assetId : référence sûre pour récupérer les octets via l'API
            // authentifiée (le fetch navigateur d'une URL signée S3 est
            // bloqué par CORS, l'image ne se posait pas dans le Studio).
            return {
              assetId,
              url,
              downloadUrl,
              width,
              height,
              favorite: asset.tags.includes('favorite'),
              // Titre personnalisé donné par l'utilisateur, sinon null.
              title: titleFromTags(asset.tags),
              // Poids réel du fichier, affiché avant téléchargement ;
              // une valeur absurde en base ne sort jamais telle quelle.
              sizeBytes:
                Number.isInteger(asset.sizeBytes) && asset.sizeBytes > 0 && asset.sizeBytes <= 100_000_000
                  ? asset.sizeBytes
                  : null,
              // Format réel du fichier (PNG/JPEG/WebP), pour l'afficher et
              // nommer le téléchargement avec la bonne extension.
              mimeType: sanitizeMimeType(asset.mimeType),
            };
        }),
      );
      return {
        ...record,
        images: images.filter((i) => i !== null),
        expired: record.images.length > entries.length || images.some((i) => !i),
      };
    }
    const { storageKey, assetId, ...rest } = record;
    if (typeof storageKey !== 'string' || typeof assetId !== 'string') return result;
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      select: { name: true },
    });
    if (!asset) return { ...rest, expired: true };
    const downloadUrl = await this.storage.signedUrl(storageKey, { fileName: asset.name });
    return { ...rest, downloadUrl };
  }

  /**
   * Historique des images générées d'un projet (les plus récentes d'abord) :
   * sans lui, les propositions disparaissaient au rechargement de la page.
   * Borné à 8 lots ; les images ne sont signées que pour qui peut télécharger.
   */
  async recentImages(
    projectId: string,
    {
      canDownload = true,
      limit,
      sort,
      style,
      q,
      favorite,
      aspect,
      provider,
      period,
      withPalette,
      palette,
      cost,
      withTitle,
      withoutFavorite,
      withoutTitle,
      withoutPalette,
      withStyle,
      withoutStyle,
      multipleImages,
      singleImage,
      allFavorites,
      allTitled,
      partiallyFavorites,
      partiallyTitled,
      nonSquare,
      nonPortrait,
      nonLandscape,
      richPalette,
      simplePalette,
      detailedPrompt,
      concisePrompt,
      withoutPrompt,
      withPrompt,
      withAspect,
      withoutAspect,
      withDimensions,
      withoutDimensions,
      withDuration,
      withoutDuration,
      withProvider,
      withoutProvider,
      withSize,
      withoutSize,
      withFinishedAt,
      withoutFinishedAt,
      withStartedAt,
      withoutStartedAt,
      withCreatedAt,
      withoutCreatedAt,
      withCost,
      withoutCost,
      incoherentDates,
      coherentDates,
      withMimeType,
    }: {
      canDownload?: boolean;
      limit?: number;
      sort?: 'recent' | 'oldest' | 'favorites' | 'fastest' | 'slowest' | 'cheapest' | 'priciest' | 'largest' | 'smallest' | 'resolution' | 'title' | 'title-desc' | 'most-images' | 'fewest-images' | 'most-favorites' | 'fewest-favorites' | 'most-titled' | 'fewest-titled' | 'low-resolution' | 'most-colors' | 'fewest-colors' | 'widest' | 'tallest' | 'narrowest' | 'shortest' | 'most-square' | 'least-square' | 'longest-prompt' | 'shortest-prompt';
      style?: string;
      q?: string;
      favorite?: boolean;
      aspect?: string;
      provider?: string;
      period?: 'today' | 'week' | 'month';
      withPalette?: boolean;
      palette?: string[];
      cost?: 'free' | 'paid';
      withTitle?: boolean;
      withoutFavorite?: boolean;
      withoutTitle?: boolean;
      withoutPalette?: boolean;
      withStyle?: boolean;
      withoutStyle?: boolean;
      multipleImages?: boolean;
      singleImage?: boolean;
      allFavorites?: boolean;
      allTitled?: boolean;
      partiallyFavorites?: boolean;
      partiallyTitled?: boolean;
      nonSquare?: boolean;
      nonPortrait?: boolean;
      nonLandscape?: boolean;
      richPalette?: boolean;
      simplePalette?: boolean;
      detailedPrompt?: boolean;
      concisePrompt?: boolean;
      withoutPrompt?: boolean;
      withPrompt?: boolean;
      withAspect?: boolean;
      withoutAspect?: boolean;
      withDimensions?: boolean;
      withoutDimensions?: boolean;
      withDuration?: boolean;
      withoutDuration?: boolean;
      withProvider?: boolean;
      withoutProvider?: boolean;
      withSize?: boolean;
      withoutSize?: boolean;
      withFinishedAt?: boolean;
      withoutFinishedAt?: boolean;
      withStartedAt?: boolean;
      withoutStartedAt?: boolean;
      withCreatedAt?: boolean;
      withoutCreatedAt?: boolean;
      withCost?: boolean;
      withoutCost?: boolean;
      incoherentDates?: boolean;
      coherentDates?: boolean;
      withMimeType?: boolean;
    } = {},
  ) {
    // « Voir plus » de l'historique : borné côté serveur, jamais de lecture sans limite.
    const take = Number.isFinite(limit) ? Math.min(24, Math.max(1, Math.floor(limit as number))) : 8;
    // Recherche par mot de la description : le filtre JSON de Prisma ne sait
    // pas ignorer casse et accents, on balaye donc un nombre borné de lots
    // (100) puis on filtre ici, avant de ne garder que la page demandée.
    const needle = q ? normalizeSearch(q) : '';
    // Palette exacte demandée (clic sur les pastilles d'une carte) :
    // 2 à 6 couleurs #rrggbb, comparées sans tenir compte de la casse.
    const wantedPalette = sanitizePalette(palette).map((c) => c.toLowerCase());
    const paletteFilter = wantedPalette.length >= 2 ? wantedPalette : null;
    // Favoris seulement, ou tri « favoris d'abord » : les identifiants des
    // images étoilées du projet, pour retrouver un favori ancien sans
    // charger tout l'historique côté client (le filtre ne voyait que les
    // lots déjà affichés).
    const favoritesFirst = sort === 'favorites';
    // Tri « plus anciennes » : même balayage borné (100 derniers lots),
    // date de création réelle croissante, date invalide/absente en dernier.
    const oldestFirst = sort === 'oldest';
    // Tri « plus rapides » : la durée vit dans startedAt/finishedAt, on
    // balaye donc 100 lots puis on trie ici (durées inconnues en dernier).
    const fastestFirst = sort === 'fastest';
    // Tri « plus lentes » : même balayage borné, durée réelle décroissante
    // (repérer les générations qui ont traîné), durée inconnue en dernier.
    const slowestFirst = sort === 'slowest';
    // Tri « moins chères » : même balayage borné, coût réel croissant
    // (quota gratuit en tête), coût incohérent en dernier.
    const cheapestFirst = sort === 'cheapest';
    // Tri « plus chères » : même balayage borné, coût réel décroissant
    // (voir où partent les crédits), coût incohérent en dernier.
    const priciestFirst = sort === 'priciest';
    // Tri « plus lourdes » : même balayage borné, plus gros fichier du lot
    // d'abord (retrouver ce qui pèse pour nettoyer), poids inconnu en dernier.
    const largestFirst = sort === 'largest';
    // Tri « plus légères » : même balayage borné, lot le plus léger d'abord
    // (fichiers faciles à partager), poids inconnu en dernier.
    const smallestFirst = sort === 'smallest';
    // Tri « plus haute résolution » : même balayage borné, plus grand
    // nombre de pixels du lot d'abord (prêt pour l'impression),
    // dimensions inconnues ou absurdes en dernier.
    const resolutionFirst = sort === 'resolution' || sort === 'low-resolution';
    // Tri « basse résolution » : même balayage borné, plus petit nombre
    // de pixels du lot d'abord (repérer les images à régénérer en plus
    // net), dimensions inconnues ou absurdes toujours en dernier.
    const lowResolutionFirst = sort === 'low-resolution';
    // Tri « plus de couleurs » : même balayage borné, palette assainie la
    // plus riche d'abord (retrouver une identité colorée), lot sans
    // palette valide (moins de 2 couleurs) en dernier.
    const mostColorsFirst = sort === 'most-colors';
    // Tri « moins de couleurs » : même balayage borné, palette assainie la
    // plus sobre d'abord (identité épurée), sans palette valide en dernier.
    const fewestColorsFirst = sort === 'fewest-colors';
    // Tri « plus larges » : même balayage borné, plus grande largeur réelle
    // du lot d'abord (retrouver une couverture ou bannière), largeur
    // inconnue ou absurde en dernier.
    const widestFirst = sort === 'widest';
    // Tri « plus hautes » : même balayage borné, plus grande hauteur réelle
    // du lot d'abord (retrouver une story ou affiche portrait), hauteur
    // inconnue ou absurde en dernier.
    const tallestFirst = sort === 'tallest';
    // Tri « moins larges » : même balayage borné, plus petite largeur réelle
    // maximale du lot d'abord (retrouver un format étroit), largeur inconnue
    // ou absurde toujours en dernier.
    const narrowestFirst = sort === 'narrowest';
    // Tri « moins hautes » : même balayage borné, plus petite hauteur réelle
    // maximale du lot d'abord (retrouver un format bas, bannière), hauteur
    // inconnue ou absurde toujours en dernier.
    const shortestFirst = sort === 'shortest';
    // Tri « plus carrées » : même balayage borné, lot dont une image est la
    // plus proche du format carré d'abord (post réseaux sociaux), dimensions
    // inconnues ou absurdes toujours en dernier.
    const mostSquareFirst = sort === 'most-square';
    // Tri « plus allongées » : même balayage borné, lot dont une image
    // s'éloigne le plus du carré d'abord (bannière, story), dimensions
    // inconnues ou absurdes toujours en dernier.
    const leastSquareFirst = sort === 'least-square';
    // Tri « descriptions détaillées » : même balayage borné, brief le plus
    // riche d'abord (retrouver une description à réutiliser), lot sans
    // description exploitable toujours en dernier.
    const longestPromptFirst = sort === 'longest-prompt';
    // Tri « descriptions concises » : même balayage borné, brief le plus
    // court d'abord (idées simples à relancer), lot sans description
    // exploitable toujours en dernier.
    const shortestPromptFirst = sort === 'shortest-prompt';
    // Tri « A → Z » : même balayage borné, titre personnalisé sinon idée,
    // casse et accents ignorés, lot sans libellé en dernier.
    const titleFirst = sort === 'title' || sort === 'title-desc';
    const titleDesc = sort === 'title-desc';
    // Tri « plus d'images » : même balayage borné, lots avec le plus de
    // propositions d'abord (retrouver une génération riche), lot sans
    // image connue en dernier.
    const mostImagesFirst = sort === 'most-images';
    // Tri « moins d'images » : même balayage borné, lots avec le moins de
    // propositions d'abord (repérer les générations pauvres), lot sans
    // image connue en dernier.
    const fewestImagesFirst = sort === 'fewest-images';
    // Tri « plus de favoris » : même balayage borné, lots avec le plus
    // d'images étoilées d'abord (retrouver ses meilleures générations),
    // lot sans image connue en dernier.
    const mostFavoritesFirst = sort === 'most-favorites';
    // Tri « moins de favoris » : même balayage borné, lots avec le moins
    // d'images étoilées d'abord (repérer les générations jamais retenues,
    // à relancer ou nettoyer), lot sans image connue en dernier.
    const fewestFavoritesFirst = sort === 'fewest-favorites';
    // Tri « plus de renommées » : même balayage borné, lots avec le plus
    // d'images renommées d'abord (propositions retenues), lot sans image
    // connue en dernier.
    const mostTitledFirst = sort === 'most-titled';
    // Tri « moins de renommées » : même balayage borné, lots avec le moins
    // d'images renommées d'abord (repérer les propositions jamais nommées,
    // à organiser ou nettoyer), lot sans image connue en dernier.
    const fewestTitledFirst = sort === 'fewest-titled';
    const favoriteIds = favorite || withoutFavorite || allFavorites || partiallyFavorites || favoritesFirst || mostFavoritesFirst || fewestFavoritesFirst
      ? new Set(
          (
            await this.prisma.asset.findMany({
              where: {
                kind: 'GENERATED',
                tags: { hasEvery: ['favorite', `project:${projectId}`] },
              },
              select: { id: true },
              take: 500,
            })
          ).map((asset) => asset.id),
        )
      : null;
    // Filtre par période choisie dans le main : aujourd'hui (depuis minuit
    // UTC, l'heure de Conakry), 7 derniers jours ou 30 derniers jours.
    const periodStart =
      period === 'today'
        ? new Date(new Date().setUTCHours(0, 0, 0, 0))
        : period === 'week'
          ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
          : period === 'month'
            ? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
            : null;
    const scanned = await this.prisma.generationJob.findMany({
      where: {
        projectId,
        ...(periodStart ? { createdAt: { gte: periodStart } } : {}),
        kind: JobKind.STUDIO_IMAGES,
        status: JobStatus.SUCCEEDED,
        // Filtre par origine (IA réelle / démonstration), validée en amont :
        // retrouver les vraies générations parmi les visuels de démo.
        ...(provider ? { provider } : {}),
        // Filtre par coût : quota gratuit du jour (0 crédit) ou crédits payés.
        ...(cost === 'free' ? { costCredits: 0 } : cost === 'paid' ? { costCredits: { gt: 0 } } : {}),
        // Filtres par style et/ou format choisis dans le main : correspondance
        // exacte sur l'input du lot, validée en amont (auto + IMAGE_STYLES,
        // IMAGE_ASPECTS). Deux filtres JSON sur le même champ passent par AND.
        ...(style || aspect
          ? {
              AND: [
                ...(style ? [{ input: { path: ['style'], equals: style } }] : []),
                ...(aspect ? [{ input: { path: ['aspect'], equals: aspect } }] : []),
              ],
            }
          : {}),
      },
      // Récentes d'abord : défaut, et base stable des tris en mémoire
      // (« favoris d'abord », « plus anciennes » sur le balayage borné).
      orderBy: { createdAt: 'desc' },
      // « Avec palette » : même balayage borné, la palette vit dans l'input JSON.
      take: needle || favoriteIds || withPalette || withoutPalette || withStyle || withoutStyle || multipleImages || singleImage || allFavorites || allTitled || partiallyFavorites || partiallyTitled || nonSquare || nonPortrait || nonLandscape || richPalette || simplePalette || detailedPrompt || concisePrompt || withoutPrompt || withPrompt || withAspect || withoutAspect || withDimensions || withoutDimensions || withDuration || withoutDuration || withProvider || withoutProvider || withSize || withoutSize || withFinishedAt || withoutFinishedAt || withStartedAt || withoutStartedAt || withCreatedAt || withoutCreatedAt || withCost || withoutCost || incoherentDates || coherentDates || withMimeType || paletteFilter || withTitle || withoutTitle || oldestFirst || fastestFirst || slowestFirst || cheapestFirst || priciestFirst || largestFirst || smallestFirst || resolutionFirst || titleFirst || mostImagesFirst || fewestImagesFirst || mostFavoritesFirst || fewestFavoritesFirst || mostTitledFirst || fewestTitledFirst || mostColorsFirst || fewestColorsFirst || widestFirst || tallestFirst || narrowestFirst || shortestFirst || mostSquareFirst || leastSquareFirst || longestPromptFirst || shortestPromptFirst ? 100 : take,
      select: { id: true, input: true, result: true, provider: true, costCredits: true, startedAt: true, finishedAt: true, createdAt: true },
    });
    // Recherche aussi dans les titres personnalisés (« Affiche finale ») :
    // ils vivent en étiquette sur l'asset, on ne lit que les assets des lots
    // déjà balayés (bornés) et seulement ceux de ce projet.
    const titleMatchIds = new Set<string>();
    // « Renommées seulement » : mêmes assets bornés, titre valide assaini.
    const titledIds = new Set<string>();
    // Titres personnalisés assainis par asset, pour le tri « A → Z ».
    const titleById = new Map<string, string>();
    // Poids réels des images des lots balayés, pour les tris par poids.
    const sizeById = new Map<string, number>();
    // Assets au type de fichier connu (PNG/JPEG/WebP assaini).
    const mimeTypeIds = new Set<string>();
    if (needle || withTitle || withoutTitle || allTitled || partiallyTitled || largestFirst || smallestFirst || titleFirst || mostTitledFirst || fewestTitledFirst || withSize || withoutSize || withMimeType) {
      const assetIds = [
        ...new Set(
          scanned.flatMap((job) => {
            const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
            return Array.isArray(images)
              ? images
                  .map((image) => image.assetId)
                  .filter((id): id is string => typeof id === 'string')
              : [];
          }),
        ),
      ];
      if (assetIds.length > 0) {
        const titled = await this.prisma.asset.findMany({
          where: {
            id: { in: assetIds },
            kind: 'GENERATED',
            tags: { hasEvery: [`project:${projectId}`] },
          },
          select: { id: true, tags: true, sizeBytes: true, mimeType: true },
          take: 500,
        });
        for (const asset of titled) {
          const title = Array.isArray(asset.tags) ? titleFromTags(asset.tags) : null;
          if (title) { titledIds.add(asset.id); titleById.set(asset.id, title); }
          if (title && needle && normalizeSearch(title).includes(needle)) titleMatchIds.add(asset.id);
          // Même assainissement que l'affichage : entier borné seulement.
          if (
            Number.isInteger(asset.sizeBytes) &&
            asset.sizeBytes > 0 &&
            asset.sizeBytes <= 100_000_000
          ) {
            sizeById.set(asset.id, asset.sizeBytes);
          }
          // Même assainissement que l'affichage : PNG, JPEG ou WebP.
          if (sanitizeMimeType(asset.mimeType)) mimeTypeIds.add(asset.id);
        }
      }
    }
    const hasFavorite = (job: (typeof scanned)[number]) => {
      const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
      return (
        Array.isArray(images) &&
        images.some(
          (image) => typeof image.assetId === 'string' && favoriteIds?.has(image.assetId),
        )
      );
    };
    const jobs =
      needle || favoriteIds || withPalette || withoutPalette || withStyle || withoutStyle || multipleImages || singleImage || allFavorites || allTitled || partiallyFavorites || partiallyTitled || nonSquare || nonPortrait || nonLandscape || richPalette || simplePalette || detailedPrompt || concisePrompt || withoutPrompt || withPrompt || withAspect || withoutAspect || withDimensions || withoutDimensions || withDuration || withoutDuration || withProvider || withoutProvider || withSize || withoutSize || withFinishedAt || withoutFinishedAt || withStartedAt || withoutStartedAt || withCreatedAt || withoutCreatedAt || withCost || withoutCost || incoherentDates || coherentDates || withMimeType || paletteFilter || withTitle || withoutTitle || oldestFirst || fastestFirst || slowestFirst || cheapestFirst || priciestFirst || largestFirst || smallestFirst || resolutionFirst || titleFirst || mostImagesFirst || fewestImagesFirst || mostFavoritesFirst || fewestFavoritesFirst || mostTitledFirst || fewestTitledFirst || mostColorsFirst || fewestColorsFirst || widestFirst || tallestFirst || narrowestFirst || shortestFirst || mostSquareFirst || leastSquareFirst || longestPromptFirst || shortestPromptFirst
        ? scanned
            .filter((job) => {
              if (needle) {
                const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                const promptMatches =
                  typeof prompt === 'string' && normalizeSearch(prompt).includes(needle);
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const titleMatches =
                  Array.isArray(images) &&
                  images.some(
                    (image) => typeof image.assetId === 'string' && titleMatchIds.has(image.assetId),
                  );
                if (!promptMatches && !titleMatches) return false;
              }
              // Filtre « prompt détaillé » : brief d'au moins 80 caractères
              // (espaces de bord ignorés), à relancer ou à reprendre tel quel.
              if (detailedPrompt) {
                const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                if (typeof prompt !== 'string' || prompt.trim().length < 80) return false;
              }
              // Filtre « prompt concis » : brief non vide de moins de
              // 80 caractères, idée simple à relancer ou à enrichir.
              if (concisePrompt) {
                const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.trim().length >= 80) return false;
              }
              // Filtre « sans prompt » : lots sans description exploitable
              // (absente, vide ou non textuelle), à compléter ou à relancer.
              if (withoutPrompt) {
                const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                if (typeof prompt === 'string' && prompt.trim().length > 0) return false;
              }
              // Filtre « avec prompt » : lots dont la description est
              // réutilisable telle quelle pour relancer une variante.
              if (withPrompt) {
                const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                if (typeof prompt !== 'string' || prompt.trim().length === 0) return false;
              }
              // Filtre « avec format » : format précis choisi (carré,
              // portrait ou paysage), pas une valeur absente ou inconnue.
              if (withAspect) {
                const lotAspect = (job.input as { aspect?: unknown } | null)?.aspect;
                if (
                  typeof lotAspect !== 'string' ||
                  !(IMAGE_ASPECTS as readonly string[]).includes(lotAspect)
                ) {
                  return false;
                }
              }
              // Filtre « sans format » : aucun format connu choisi
              // (absent ou valeur inconnue), à préciser à la relance.
              if (withoutAspect) {
                const lotAspect = (job.input as { aspect?: unknown } | null)?.aspect;
                if (
                  typeof lotAspect === 'string' &&
                  (IMAGE_ASPECTS as readonly string[]).includes(lotAspect)
                ) {
                  return false;
                }
              }
              // Filtre « avec dimensions » : au moins une image dont la
              // largeur et la hauteur réelles sont connues (1–8192 px),
              // prête à vérifier avant export ou impression.
              if (withDimensions) {
                const images = (job.result as { images?: { width?: unknown; height?: unknown }[] } | null)?.images;
                if (
                  !Array.isArray(images) ||
                  !images.some(
                    (image) =>
                      Number.isInteger(image.width) &&
                      (image.width as number) > 0 &&
                      (image.width as number) <= 8192 &&
                      Number.isInteger(image.height) &&
                      (image.height as number) > 0 &&
                      (image.height as number) <= 8192,
                  )
                ) {
                  return false;
                }
              }
              // Filtre « sans dimensions » : aucune image dont la taille
              // réelle est connue (absente ou invalide), à vérifier avant
              // de réutiliser le lot pour un export ou une impression.
              if (withoutDimensions) {
                const images = (job.result as { images?: { width?: unknown; height?: unknown }[] } | null)?.images;
                if (
                  Array.isArray(images) &&
                  images.some(
                    (image) =>
                      Number.isInteger(image.width) &&
                      (image.width as number) > 0 &&
                      (image.width as number) <= 8192 &&
                      Number.isInteger(image.height) &&
                      (image.height as number) > 0 &&
                      (image.height as number) <= 8192,
                  )
                ) {
                  return false;
                }
              }
              // Filtre « avec durée » : durée réelle connue et valide
              // (0 à 1 h), pour comparer les temps de génération.
              if (withDuration && sanitizeDurationMs(job.startedAt, job.finishedAt) === null) return false;
              // Filtre « sans durée » : temps de génération inconnu ou invalide.
              if (withoutDuration && sanitizeDurationMs(job.startedAt, job.finishedAt) !== null) return false;
              // Filtre « date de fin connue » : horodatage de fin réel et
              // valide, même sans début exploitable (durée inconnue).
              if (withFinishedAt && !(job.finishedAt instanceof Date && Number.isFinite(job.finishedAt.getTime()))) return false;
              // Filtre « sans date de fin » : horodatage de fin absent ou
              // invalide, à repérer sans le confondre avec un lot daté.
              if (withoutFinishedAt && job.finishedAt instanceof Date && Number.isFinite(job.finishedAt.getTime())) return false;
              // Filtre « date de début connue » : horodatage de début réel
              // et valide, même sans fin exploitable (durée inconnue).
              if (withStartedAt && !(job.startedAt instanceof Date && Number.isFinite(job.startedAt.getTime()))) return false;
              // Filtre « sans date de début » : horodatage de début absent ou
              // invalide, à repérer sans le confondre avec un lot daté.
              if (withoutStartedAt && job.startedAt instanceof Date && Number.isFinite(job.startedAt.getTime())) return false;
              // Filtre « date de création connue » : horodatage de création
              // réel et valide, pour situer le lot dans le temps.
              if (withCreatedAt && !(job.createdAt instanceof Date && Number.isFinite(job.createdAt.getTime()))) return false;
              // Filtre « sans date de création » : horodatage de création
              // absent ou invalide, à repérer sans le confondre avec un lot daté.
              if (withoutCreatedAt && job.createdAt instanceof Date && Number.isFinite(job.createdAt.getTime())) return false;
              // Filtre « coût connu » : coût réel en crédits entier et
              // borné (0 à 1000, même assainissement que l'affichage),
              // pour auditer la dépense sans valeur incohérente.
              if (withCost && !(Number.isInteger(job.costCredits) && job.costCredits >= 0 && job.costCredits <= 1000)) return false;
              // Filtre « coût inconnu » : coût absent ou incohérent
              // (hors entier 0 à 1000), à repérer sans le confondre
              // avec un lot gratuit ou auditable.
              if (withoutCost && Number.isInteger(job.costCredits) && job.costCredits >= 0 && job.costCredits <= 1000) return false;
              // Filtre « dates incohérentes » : fin antérieure au début
              // (deux dates valides), lot à auditer plutôt qu'à présenter
              // comme une génération normale.
              if (incoherentDates) {
                const started = job.startedAt ? new Date(job.startedAt).getTime() : NaN;
                const finished = job.finishedAt ? new Date(job.finishedAt).getTime() : NaN;
                if (!(Number.isFinite(started) && Number.isFinite(finished) && finished < started)) return false;
              }
              // Filtre « dates cohérentes » : début et fin valides avec
              // fin postérieure ou égale au début, lot présentable
              // comme une génération normale et auditable.
              if (coherentDates) {
                const started = job.startedAt ? new Date(job.startedAt).getTime() : NaN;
                const finished = job.finishedAt ? new Date(job.finishedAt).getTime() : NaN;
                if (!(Number.isFinite(started) && Number.isFinite(finished) && finished >= started)) return false;
              }
              // Filtre « type de fichier connu » : au moins une image
              // PNG, JPEG ou WebP identifiée, prête à télécharger avec
              // la bonne extension ; type absent ou inconnu écarté.
              if (withMimeType) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const known =
                  Array.isArray(images) &&
                  images.some(
                    (image) => typeof image.assetId === 'string' && mimeTypeIds.has(image.assetId),
                  );
                if (!known) return false;
              }
              // Filtre « origine connue » : fournisseur réel identifié
              // (IA Cloudflare ou démonstration), jamais une valeur absente
              // ou inconnue présentée comme une vraie génération.
              if (withProvider && job.provider !== 'cloudflare-flux' && job.provider !== 'mock') return false;
              // Filtre « origine inconnue » : fournisseur absent ou non
              // identifié, à repérer sans le confondre avec une vraie génération.
              if (withoutProvider && (job.provider === 'cloudflare-flux' || job.provider === 'mock')) return false;
              // Filtre « avec poids » : au moins une image dont la taille
              // fichier réelle est connue (1 octet à 100 Mo, même borne
              // que l'affichage), avant partage ou nettoyage du stockage.
              if (withSize) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                if (
                  !Array.isArray(images) ||
                  !images.some(
                    (image) =>
                      typeof image.assetId === 'string' && sizeById.has(image.assetId),
                  )
                ) {
                  return false;
                }
              }
              // Filtre « sans poids » : aucune image dont la taille
              // fichier réelle soit connue (asset absent, 0 octet ou
              // hors borne), à repérer avant nettoyage du stockage.
              if (withoutSize) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                if (
                  Array.isArray(images) &&
                  images.some(
                    (image) =>
                      typeof image.assetId === 'string' && sizeById.has(image.assetId),
                  )
                ) {
                  return false;
                }
              }
              if (withTitle) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                if (
                  !Array.isArray(images) ||
                  !images.some(
                    (image) => typeof image.assetId === 'string' && titledIds.has(image.assetId),
                  )
                ) {
                  return false;
                }
              }
              // Filtre « toutes renommées » : lots entièrement organisés,
              // chaque image réelle porte un titre valide.
              if (allTitled) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const ids = Array.isArray(images)
                  ? images.map((image) => image.assetId).filter((id): id is string => typeof id === 'string' && id !== '')
                  : [];
                if (ids.length === 0 || !ids.every((id) => titledIds.has(id))) return false;
              }
              // Filtre « renommées partielles » : organisation à finir,
              // au moins un titre mais pas toutes les images.
              if (partiallyTitled) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const ids = Array.isArray(images)
                  ? images.map((image) => image.assetId).filter((id): id is string => typeof id === 'string' && id !== '')
                  : [];
                const titled = ids.filter((id) => titledIds.has(id)).length;
                if (titled === 0 || titled === ids.length) return false;
              }
              if (withoutTitle) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                if (
                  Array.isArray(images) &&
                  images.some(
                    (image) => typeof image.assetId === 'string' && titledIds.has(image.assetId),
                  )
                ) {
                  return false;
                }
              }
              if (withPalette || withoutPalette || richPalette || simplePalette || paletteFilter) {
                const palette = (job.input as { palette?: unknown } | null)?.palette;
                // Même assainissement que l'affichage : 2 couleurs #rrggbb au moins.
                const colors = sanitizePalette(palette).map((c) => c.toLowerCase());
                // « Sans palette » : lots générés sans couleurs choisies,
                // à reprendre avec une identité ; combiné à « avec
                // palette » ou à une palette exacte, vide par construction.
                if (withoutPalette && colors.length >= 2) return false;
                if ((withPalette || paletteFilter) && colors.length < 2) return false;
                // « Palette riche » : identité colorée d'au moins
                // 4 couleurs valides, pas une simple paire.
                if (richPalette && colors.length < 4) return false;
                // « Palette sobre » : identité resserrée de 2 ou 3
                // couleurs valides, ni absente ni riche.
                if (simplePalette && (colors.length < 2 || colors.length > 3)) return false;
                // Palette exacte : mêmes couleurs, même ordre, rien de plus.
                if (
                  paletteFilter &&
                  (colors.length !== paletteFilter.length ||
                    colors.some((color, i) => color !== paletteFilter[i]))
                ) {
                  return false;
                }
              }
              // Filtre « avec style » : style précis choisi (wax, bogolan…),
              // pas le mode automatique ni une valeur inconnue ; combiné à
              // style=auto, vide par construction.
              if (withStyle) {
                const lotStyle = (job.input as { style?: unknown } | null)?.style;
                if (
                  typeof lotStyle !== 'string' ||
                  !(IMAGE_STYLES as readonly string[]).includes(lotStyle)
                ) {
                  return false;
                }
              }
              // Filtre « sans style » : mode automatique ou valeur inconnue,
              // à reprendre avec un style précis ; combiné à un style
              // précis, vide par construction.
              if (withoutStyle) {
                const lotStyle = (job.input as { style?: unknown } | null)?.style;
                if (
                  typeof lotStyle === 'string' &&
                  (IMAGE_STYLES as readonly string[]).includes(lotStyle)
                ) {
                  return false;
                }
              }
              // Filtre « plusieurs variantes » : lots avec au moins deux
              // images réelles (assetId valide), pour comparer les
              // propositions d'un même brief côte à côte.
              // Filtre « non carré » : formats portrait/paysage (story,
              // bannière) ; carré, absent ou inconnu écartés.
              if (nonSquare) {
                const lotAspect = (job.input as { aspect?: unknown } | null)?.aspect;
                if (lotAspect !== 'portrait' && lotAspect !== 'landscape') return false;
              }
              // Filtre « non portrait » : formats carré/paysage (fil,
              // bannière) ; portrait, absent ou inconnu écartés.
              if (nonPortrait) {
                const lotAspect = (job.input as { aspect?: unknown } | null)?.aspect;
                if (lotAspect !== 'square' && lotAspect !== 'landscape') return false;
              }
              // Filtre « non paysage » : formats carré/portrait (fil,
              // story) ; paysage, absent ou inconnu écartés.
              if (nonLandscape) {
                const lotAspect = (job.input as { aspect?: unknown } | null)?.aspect;
                if (lotAspect !== 'square' && lotAspect !== 'portrait') return false;
              }
              if (multipleImages) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const count = Array.isArray(images)
                  ? images.filter((image) => typeof image.assetId === 'string' && image.assetId !== '').length
                  : 0;
                if (count < 2) return false;
              }
              // Filtre « image unique » : inverse du précédent, lots
              // avec exactement une image réelle, à relancer en variantes.
              if (singleImage) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const count = Array.isArray(images)
                  ? images.filter((image) => typeof image.assetId === 'string' && image.assetId !== '').length
                  : 0;
                if (count !== 1) return false;
              }
              // Filtre « favoris seulement » : le tri « favoris d'abord »
              // seul ne retire rien, il réordonne plus bas.
              if (favorite && !hasFavorite(job)) return false;
              // Filtre « sans favori » : lots jamais retenus, à trier
              // (étoiler, relancer ou nettoyer) sans les lots déjà choisis.
              if (withoutFavorite && hasFavorite(job)) return false;
              // Filtre « toutes favorites » : lots entièrement retenus,
              // chaque image réelle étoilée (pas seulement une).
              if (allFavorites) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const ids = Array.isArray(images)
                  ? images.map((image) => image.assetId).filter((id): id is string => typeof id === 'string' && id !== '')
                  : [];
                if (ids.length === 0 || !ids.every((id) => favoriteIds?.has(id))) return false;
              }
              // Filtre « favorites partielles » : sélection à finir,
              // au moins une étoile mais pas toutes les images.
              if (partiallyFavorites) {
                const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                const ids = Array.isArray(images)
                  ? images.map((image) => image.assetId).filter((id): id is string => typeof id === 'string' && id !== '')
                  : [];
                const starred = ids.filter((id) => favoriteIds?.has(id)).length;
                if (starred === 0 || starred === ids.length) return false;
              }
              return true;
            })
            // « Favoris d'abord » : partition stable, les lots étoilés en
            // tête, l'ordre récent conservé dans chaque groupe.
            .sort((a, b) => {
              if (favoritesFirst) return Number(hasFavorite(b)) - Number(hasFavorite(a));
              if (fastestFirst || slowestFirst) {
                const da = sanitizeDurationMs(a.startedAt, a.finishedAt);
                const db = sanitizeDurationMs(b.startedAt, b.finishedAt);
                if (da === null) return db === null ? 0 : 1;
                return db === null ? -1 : slowestFirst ? db - da : da - db;
              }
              if (cheapestFirst || priciestFirst) {
                const cost = (job: (typeof scanned)[number]) =>
                  Number.isInteger(job.costCredits) && job.costCredits >= 0 && job.costCredits <= 1000
                    ? job.costCredits
                    : null;
                const ca = cost(a);
                const cb = cost(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : priciestFirst ? cb - ca : ca - cb;
              }
              if (largestFirst || smallestFirst) {
                const biggest = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const sizes = images
                    .map((image) =>
                      typeof image.assetId === 'string' ? sizeById.get(image.assetId) : undefined,
                    )
                    .filter((size): size is number => size !== undefined);
                  return sizes.length > 0 ? Math.max(...sizes) : null;
                };
                const sa = biggest(a);
                const sb = biggest(b);
                if (sa === null) return sb === null ? 0 : 1;
                return sb === null ? -1 : largestFirst ? sb - sa : sa - sb;
              }
              if (resolutionFirst) {
                const pixels = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { width?: unknown; height?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const areas = images
                    .map((image) =>
                      Number.isInteger(image.width) && (image.width as number) > 0 && (image.width as number) <= 8192 &&
                      Number.isInteger(image.height) && (image.height as number) > 0 && (image.height as number) <= 8192
                        ? (image.width as number) * (image.height as number)
                        : undefined,
                    )
                    .filter((area): area is number => area !== undefined);
                  return areas.length > 0 ? Math.max(...areas) : null;
                };
                const pa = pixels(a);
                const pb = pixels(b);
                if (pa === null) return pb === null ? 0 : 1;
                return pb === null ? -1 : lowResolutionFirst ? pa - pb : pb - pa;
              }
              if (widestFirst) {
                const widest = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { width?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const widths = images
                    .map((image) =>
                      Number.isInteger(image.width) && (image.width as number) > 0 && (image.width as number) <= 8192
                        ? (image.width as number)
                        : undefined,
                    )
                    .filter((width): width is number => width !== undefined);
                  return widths.length > 0 ? Math.max(...widths) : null;
                };
                const wa = widest(a);
                const wb = widest(b);
                if (wa === null) return wb === null ? 0 : 1;
                return wb === null ? -1 : wb - wa;
              }
              if (tallestFirst) {
                const tallest = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { height?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const heights = images
                    .map((image) =>
                      Number.isInteger(image.height) && (image.height as number) > 0 && (image.height as number) <= 8192
                        ? (image.height as number)
                        : undefined,
                    )
                    .filter((height): height is number => height !== undefined);
                  return heights.length > 0 ? Math.max(...heights) : null;
                };
                const ha = tallest(a);
                const hb = tallest(b);
                if (ha === null) return hb === null ? 0 : 1;
                return hb === null ? -1 : hb - ha;
              }
              if (narrowestFirst) {
                const narrowest = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { width?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const widths = images
                    .map((image) =>
                      Number.isInteger(image.width) && (image.width as number) > 0 && (image.width as number) <= 8192
                        ? (image.width as number)
                        : undefined,
                    )
                    .filter((width): width is number => width !== undefined);
                  return widths.length > 0 ? Math.max(...widths) : null;
                };
                const wa = narrowest(a);
                const wb = narrowest(b);
                if (wa === null) return wb === null ? 0 : 1;
                return wb === null ? -1 : wa - wb;
              }
              if (shortestFirst) {
                const shortest = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { height?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const heights = images
                    .map((image) =>
                      Number.isInteger(image.height) && (image.height as number) > 0 && (image.height as number) <= 8192
                        ? (image.height as number)
                        : undefined,
                    )
                    .filter((height): height is number => height !== undefined);
                  return heights.length > 0 ? Math.max(...heights) : null;
                };
                const ha = shortest(a);
                const hb = shortest(b);
                if (ha === null) return hb === null ? 0 : 1;
                return hb === null ? -1 : ha - hb;
              }
              if (mostSquareFirst) {
                const squareness = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { width?: unknown; height?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const deviations = images
                    .map((image) =>
                      Number.isInteger(image.width) && (image.width as number) > 0 && (image.width as number) <= 8192 &&
                      Number.isInteger(image.height) && (image.height as number) > 0 && (image.height as number) <= 8192
                        ? Math.abs(Math.log((image.width as number) / (image.height as number)))
                        : undefined,
                    )
                    .filter((deviation): deviation is number => deviation !== undefined);
                  return deviations.length > 0 ? Math.min(...deviations) : null;
                };
                const da = squareness(a);
                const db = squareness(b);
                if (da === null) return db === null ? 0 : 1;
                return db === null ? -1 : da - db;
              }
              if (leastSquareFirst) {
                const elongation = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { width?: unknown; height?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images)) return null;
                  const deviations = images
                    .map((image) =>
                      Number.isInteger(image.width) && (image.width as number) > 0 && (image.width as number) <= 8192 &&
                      Number.isInteger(image.height) && (image.height as number) > 0 && (image.height as number) <= 8192
                        ? Math.abs(Math.log((image.width as number) / (image.height as number)))
                        : undefined,
                    )
                    .filter((deviation): deviation is number => deviation !== undefined);
                  return deviations.length > 0 ? Math.max(...deviations) : null;
                };
                const da = elongation(a);
                const db = elongation(b);
                if (da === null) return db === null ? 0 : 1;
                return db === null ? -1 : db - da;
              }
              if (longestPromptFirst || shortestPromptFirst) {
                const length = (job: (typeof scanned)[number]) => {
                  const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                  if (typeof prompt !== 'string') return null;
                  const trimmed = prompt.trim();
                  return trimmed.length > 0 ? Math.min(trimmed.length, 10000) : null;
                };
                const la = length(a);
                const lb = length(b);
                if (la === null) return lb === null ? 0 : 1;
                return lb === null ? -1 : shortestPromptFirst ? la - lb : lb - la;
              }
              if (oldestFirst) {
                const created = (job: (typeof scanned)[number]) =>
                  job.createdAt instanceof Date && Number.isFinite(job.createdAt.getTime())
                    ? job.createdAt.getTime()
                    : null;
                const ca = created(a);
                const cb = created(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : ca - cb;
              }
              if (titleFirst) {
                const label = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                  const title = Array.isArray(images)
                    ? images
                        .map((image) =>
                          typeof image.assetId === 'string' ? titleById.get(image.assetId) : undefined,
                        )
                        .find((value) => value !== undefined)
                    : undefined;
                  const prompt = (job.input as { prompt?: unknown } | null)?.prompt;
                  const text = title ?? (typeof prompt === 'string' ? prompt : '');
                  return normalizeSearch(text);
                };
                const la = label(a);
                const lb = label(b);
                if (!la) return lb ? 1 : 0;
                return lb ? (titleDesc ? lb.localeCompare(la) : la.localeCompare(lb)) : -1;
              }
              if (mostFavoritesFirst || fewestFavoritesFirst) {
                const count = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images) || images.length === 0) return null;
                  const ids = new Set(
                    images
                      .map((image) => image.assetId)
                      .filter((id): id is string => typeof id === 'string' && (favoriteIds?.has(id) ?? false)),
                  );
                  return Math.min(ids.size, 100);
                };
                const ca = count(a);
                const cb = count(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : fewestFavoritesFirst ? ca - cb : cb - ca;
              }
              if (mostTitledFirst || fewestTitledFirst) {
                const count = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
                  if (!Array.isArray(images) || images.length === 0) return null;
                  const ids = new Set(
                    images
                      .map((image) => image.assetId)
                      .filter((id): id is string => typeof id === 'string' && titledIds.has(id)),
                  );
                  return Math.min(ids.size, 100);
                };
                const ca = count(a);
                const cb = count(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : fewestTitledFirst ? ca - cb : cb - ca;
              }
              if (mostColorsFirst || fewestColorsFirst) {
                const count = (job: (typeof scanned)[number]) => {
                  const palette = (job.input as { palette?: unknown } | null)?.palette;
                  const colors = sanitizePalette(palette);
                  return colors.length >= 2 ? Math.min(colors.length, 6) : null;
                };
                const ca = count(a);
                const cb = count(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : fewestColorsFirst ? ca - cb : cb - ca;
              }
              if (mostImagesFirst || fewestImagesFirst) {
                const count = (job: (typeof scanned)[number]) => {
                  const images = (job.result as { images?: unknown } | null)?.images;
                  return Array.isArray(images) && images.length > 0
                    ? Math.min(images.length, 100)
                    : null;
                };
                const ca = count(a);
                const cb = count(b);
                if (ca === null) return cb === null ? 0 : 1;
                return cb === null ? -1 : fewestImagesFirst ? ca - cb : cb - ca;
              }
              return 0;
            })
            .slice(0, take)
        : scanned;
    const lots = await Promise.all(
      jobs.map(async (job) => {
        const input = job.input as { prompt?: unknown; style?: unknown; aspect?: unknown; palette?: unknown } | null;
        const result = canDownload
          ? ((await this.publicResult(job.result)) as { images?: unknown } | null)
          : null;
        return {
          id: job.id,
          prompt: typeof input?.prompt === 'string' ? input.prompt : '',
          // Style et format choisis à la génération, pour les réafficher et
          // les reprendre ; une valeur inconnue retombe sur auto / carré.
          style: sanitizeStyle(input?.style),
          aspect: sanitizeAspect(input?.aspect),
          // Fournisseur assaini : seules les valeurs connues sortent.
          provider: sanitizeProvider(job.provider),
          // Couleurs utilisées à la génération, pour les réafficher et les
          // reprendre ; seules des couleurs #rrggbb (2 à 6) sortent.
          palette: sanitizePalette(input?.palette),
          // Coût réel du lot, pour l'afficher sur la carte d'historique :
          // entier borné seulement, sinon null (jamais un coût inventé).
          costCredits:
            Number.isInteger(job.costCredits) && job.costCredits >= 0 && job.costCredits <= 1000
              ? job.costCredits
              : null,
          // Durée réelle du lot, comme dans la visionneuse : bornes
          // incohérentes ou absentes = null, jamais un temps inventé.
          durationMs: sanitizeDurationMs(job.startedAt, job.finishedAt),
          createdAt: job.createdAt,
          images: Array.isArray(result?.images) ? result.images : [],
        };
      }),
    );
    return lots.map(toRecentImageJobDto);
  }

  /**
   * Idées déjà générées dans ce projet, dédupliquées (casse et accents
   * ignorés), la plus récente d'abord : le main IA propose de les relancer
   * en un toucher, style et format restaurés. Balayage borné à 100 lots,
   * rien d'autre de l'input n'est exposé.
   */
  async recentPrompts(projectId: string, { limit }: { limit?: number } = {}) {
    const take = Number.isFinite(limit) ? Math.min(12, Math.max(1, Math.floor(limit as number))) : 6;
    const jobs = await this.prisma.generationJob.findMany({
      where: { projectId, kind: JobKind.STUDIO_IMAGES, status: JobStatus.SUCCEEDED },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { input: true, createdAt: true },
    });
    const seen = new Map<
      string,
      { prompt: string; style: string; aspect: string; palette: string[]; lastUsedAt: Date; count: number }
    >();
    for (const job of jobs) {
      const input = job.input as { prompt?: unknown; style?: unknown; aspect?: unknown; palette?: unknown } | null;
      const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
      if (prompt.length < 3) continue;
      const key = normalizeSearch(prompt);
      const existing = seen.get(key);
      if (existing) {
        existing.count += 1;
        continue;
      }
      seen.set(key, {
        prompt,
        style:
          input?.style === 'auto' ||
          (typeof input?.style === 'string' && (IMAGE_STYLES as readonly string[]).includes(input.style))
            ? input.style
            : 'auto',
        aspect:
          typeof input?.aspect === 'string' && (IMAGE_ASPECTS as readonly string[]).includes(input.aspect)
            ? input.aspect
            : 'square',
        palette: sanitizePalette(input?.palette),
        lastUsedAt: job.createdAt,
        count: 1,
      });
    }
    return [...seen.values()].slice(0, take).map(toRecentPromptDto);
  }

  /**
   * Export CSV de l'historique d'images du projet (200 derniers lots réussis) :
   * une ligne par image encore présente, métadonnées assainies seulement —
   * aucune URL signée, aucune clé de stockage. Séparateur point-virgule et
   * BOM pour Excel en français ; toute cellule commençant par =, +, - ou @
   * est neutralisée (injection de formule), guillemets échappés.
   */
  async exportImagesCsv(projectId: string): Promise<string> {
    const jobs = await this.prisma.generationJob.findMany({
      where: { projectId, kind: JobKind.STUDIO_IMAGES, status: JobStatus.SUCCEEDED },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { input: true, result: true, provider: true, costCredits: true, createdAt: true },
    });
    const assetIds = [
      ...new Set(
        jobs.flatMap((job) => {
          const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
          return Array.isArray(images)
            ? images.map((image) => image.assetId).filter((id): id is string => typeof id === 'string')
            : [];
        }),
      ),
    ];
    const assets = assetIds.length
      ? await this.prisma.asset.findMany({
          where: { id: { in: assetIds }, kind: 'GENERATED', tags: { hasEvery: [`project:${projectId}`] } },
          select: { id: true, tags: true, mimeType: true, sizeBytes: true },
          take: 1000,
        })
      : [];
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const rows: string[][] = [
      ['date', 'idee', 'titre', 'style', 'format', 'origine', 'credits', 'favori', 'type', 'poids_octets'],
    ];
    for (const job of jobs) {
      const input = job.input as { prompt?: unknown; style?: unknown; aspect?: unknown } | null;
      const images = (job.result as { images?: { assetId?: unknown }[] } | null)?.images;
      if (!Array.isArray(images)) continue;
      for (const image of images) {
        if (typeof image.assetId !== 'string') continue;
        const asset = byId.get(image.assetId);
        if (!asset) continue; // image supprimée ou hors projet : pas de ligne
        const tags = Array.isArray(asset.tags) ? asset.tags : [];
        rows.push([
          job.createdAt instanceof Date && !Number.isNaN(job.createdAt.getTime())
            ? job.createdAt.toISOString()
            : '',
          typeof input?.prompt === 'string' ? input.prompt.slice(0, 500) : '',
          titleFromTags(tags) ?? '',
          sanitizeStyle(input?.style),
          sanitizeAspect(input?.aspect),
          sanitizeProvider(job.provider) ?? '',
          Number.isInteger(job.costCredits) && job.costCredits >= 0 ? String(job.costCredits) : '',
          tags.includes('favorite') ? 'oui' : 'non',
          sanitizeMimeType(asset.mimeType) ?? '',
          Number.isInteger(asset.sizeBytes) && asset.sizeBytes >= 0 ? String(asset.sizeBytes) : '',
        ]);
      }
    }
    return '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }

  /**
   * Compteurs réels du projet pour le main IA : générations réussies,
   * images encore présentes et favoris. Comptés en base (jamais estimés
   * depuis la page d'historique affichée), bornés au projet par ses
   * étiquettes d'assets ; rien d'autre n'est exposé.
   */
  async imageStats(projectId: string) {
    const succeeded = { projectId, kind: JobKind.STUDIO_IMAGES, status: JobStatus.SUCCEEDED };
    // « Aujourd'hui » depuis minuit UTC = heure de Conakry, comme le filtre période.
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    // Activité des 7 derniers jours (UTC = heure de Conakry), du plus ancien
    // à aujourd'hui : un compteur borné par jour, jamais d'estimation.
    const dayStarts = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(startOfToday);
      day.setUTCDate(day.getUTCDate() - (6 - i));
      return day;
    });
    const [
      generations,
      freeGenerations,
      paidGenerations,
      spent,
      generationsToday,
      aiGenerations,
      demoGenerations,
      failedGenerations,
      last,
      images,
      favorites,
      titled,
      storage,
      timed,
      styled,
      previousWeekGenerations,
      ...dailyCounts
    ] = await Promise.all([
        this.prisma.generationJob.count({ where: succeeded }),
        this.prisma.generationJob.count({ where: { ...succeeded, costCredits: 0 } }),
        this.prisma.generationJob.count({ where: { ...succeeded, costCredits: { gt: 0 } } }),
        this.prisma.generationJob.aggregate({ where: succeeded, _sum: { costCredits: true } }),
        this.prisma.generationJob.count({
          where: { ...succeeded, createdAt: { gte: startOfToday } },
        }),
        this.prisma.generationJob.count({ where: { ...succeeded, provider: 'cloudflare-flux' } }),
        this.prisma.generationJob.count({ where: { ...succeeded, provider: 'mock' } }),
        // Échecs réels du projet (annulations exclues : choix de l'utilisateur).
        this.prisma.generationJob.count({
          where: { projectId, kind: JobKind.STUDIO_IMAGES, status: JobStatus.FAILED },
        }),
        this.prisma.generationJob.aggregate({
          where: succeeded,
          _max: { createdAt: true },
          _min: { createdAt: true },
        }),
        this.prisma.asset.count({
          where: { kind: 'GENERATED', tags: { has: `project:${projectId}` } },
        }),
        this.prisma.asset.count({
          where: { kind: 'GENERATED', tags: { hasEvery: ['favorite', `project:${projectId}`] } },
        }),
        this.prisma.asset.count({
          where: { kind: 'GENERATED', tags: { hasEvery: ['titled', `project:${projectId}`] } },
        }),
        // Poids total réel des images encore présentes du projet.
        this.prisma.asset.aggregate({
          where: { kind: 'GENERATED', tags: { has: `project:${projectId}` } },
          _sum: { sizeBytes: true },
        }),
        // Bornes des 100 dernières générations réussies, pour la durée moyenne réelle.
        this.prisma.generationJob.findMany({
          where: { ...succeeded, startedAt: { not: null }, finishedAt: { not: null } },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: { startedAt: true, finishedAt: true },
        }),
        // Styles et formats des 100 dernières générations réussies, pour les plus utilisés.
        this.prisma.generationJob.findMany({
          where: succeeded,
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: { input: true },
        }),
        // Semaine précédente (7 jours avant la fenêtre affichée), pour la tendance.
        this.prisma.generationJob.count({
          where: {
            ...succeeded,
            createdAt: {
              gte: new Date(dayStarts[0].getTime() - 7 * 86_400_000),
              lt: dayStarts[0],
            },
          },
        }),
        ...dayStarts.map((start, i) =>
          this.prisma.generationJob.count({
            where: {
              ...succeeded,
              createdAt: {
                gte: start,
                lt: i < 6 ? dayStarts[i + 1] : new Date(start.getTime() + 86_400_000),
              },
            },
          }),
        ),
      ]);
    const creditsSpent =
      Number.isInteger(spent._sum.costCredits) && (spent._sum.costCredits as number) > 0
        ? (spent._sum.costCredits as number)
        : 0;
    // Part des images présentes marquées en favori : dérivée des compteurs
    // réels, aucune requête supplémentaire ; incohérent ou sans image = null.
    const favoriteRatePercent =
      Number.isInteger(images) && images > 0 && Number.isInteger(favorites) &&
      favorites >= 0 && favorites <= images
        ? Math.round((favorites / images) * 100)
        : null;
    const attempts = generations + failedGenerations;
    const successRatePercent =
      attempts > 0 ? Math.round((generations / attempts) * 100) : null;
    const rawStorage = storage._sum.sizeBytes;
    const storageBytes =
      rawStorage === null
        ? 0
        : Number.isInteger(rawStorage) && rawStorage >= 0 && rawStorage <= 100_000_000_000
          ? rawStorage
          : null;
    const durations = timed
      .map((job) =>
        job.startedAt && job.finishedAt ? job.finishedAt.getTime() - job.startedAt.getTime() : null,
      )
      .filter((ms): ms is number => ms !== null && ms >= 0 && ms <= 3_600_000);
    const averageDurationMs =
      durations.length > 0
        ? Math.round(durations.reduce((sum, ms) => sum + ms, 0) / durations.length)
        : null;
    // Style explicite le plus utilisé (auto et valeurs inconnues ignorés,
    // égalité tranchée par le plus récent) ; aucun style explicite = null.
    const styleCounts = new Map<string, number>();
    for (const job of styled) {
      const style = (job.input as { style?: unknown } | null)?.style;
      if (typeof style === 'string' && (IMAGE_STYLES as readonly string[]).includes(style)) {
        styleCounts.set(style, (styleCounts.get(style) ?? 0) + 1);
      }
    }
    let topStyle: { style: string; count: number } | null = null;
    for (const job of styled) {
      const style = (job.input as { style?: unknown } | null)?.style;
      if (typeof style !== 'string') continue;
      const count = styleCounts.get(style);
      if (count !== undefined && (topStyle === null || count > topStyle.count)) {
        topStyle = { style, count };
      }
    }
    // Format le plus utilisé, même règle (valeurs inconnues ignorées,
    // égalité tranchée par le plus récent) ; aucun format valide = null.
    const aspectCounts = new Map<string, number>();
    for (const job of styled) {
      const aspect = (job.input as { aspect?: unknown } | null)?.aspect;
      if (typeof aspect === 'string' && (IMAGE_ASPECTS as readonly string[]).includes(aspect)) {
        aspectCounts.set(aspect, (aspectCounts.get(aspect) ?? 0) + 1);
      }
    }
    let topAspect: { aspect: string; count: number } | null = null;
    for (const job of styled) {
      const aspect = (job.input as { aspect?: unknown } | null)?.aspect;
      if (typeof aspect !== 'string') continue;
      const count = aspectCounts.get(aspect);
      if (count !== undefined && (topAspect === null || count > topAspect.count)) {
        topAspect = { aspect, count };
      }
    }
    // Palette la plus utilisée, même règle : seules les palettes valides
    // (>= 2 couleurs hex, normalisées en minuscules) comptent, égalité
    // tranchée par la plus récente ; aucune palette valide = null.
    const paletteCounts = new Map<string, number>();
    for (const job of styled) {
      const colors = sanitizePalette((job.input as { palette?: unknown } | null)?.palette).map((c) =>
        c.toLowerCase(),
      );
      if (colors.length >= 2) {
        const key = colors.join(',');
        paletteCounts.set(key, (paletteCounts.get(key) ?? 0) + 1);
      }
    }
    let topPalette: { colors: string[]; count: number } | null = null;
    for (const job of styled) {
      const colors = sanitizePalette((job.input as { palette?: unknown } | null)?.palette).map((c) =>
        c.toLowerCase(),
      );
      if (colors.length < 2) continue;
      const count = paletteCounts.get(colors.join(','));
      if (count !== undefined && (topPalette === null || count > topPalette.count)) {
        topPalette = { colors, count };
      }
    }
    // Tendance d'activité : 7 derniers jours (somme des compteurs quotidiens
    // assainis) contre les 7 jours précédents ; pourcentage null sans base de
    // comparaison (jamais un « +∞ % » inventé).
    const last7Days = dailyCounts.reduce(
      (sum: number, count) => sum + (Number.isInteger(count) && (count as number) >= 0 ? (count as number) : 0),
      0,
    );
    const previous7Days =
      Number.isInteger(previousWeekGenerations) && previousWeekGenerations >= 0
        ? previousWeekGenerations
        : 0;
    const activityTrend = {
      last7Days,
      previous7Days,
      changePercent:
        previous7Days > 0 ? Math.round(((last7Days - previous7Days) / previous7Days) * 100) : null,
    };
    // Jours actifs et meilleur jour, dérivés des mêmes compteurs assainis :
    // égalité tranchée par le jour le plus récent, aucun jour actif = null.
    const sanitizedDaily = dailyCounts.map((count) =>
      Number.isInteger(count) && (count as number) >= 0 ? (count as number) : 0,
    );
    let bestDay: { date: string; count: number } | null = null;
    sanitizedDaily.forEach((count, i) => {
      if (count > 0 && (bestDay === null || count >= bestDay.count)) {
        bestDay = { date: dayStarts[i].toISOString().slice(0, 10), count };
      }
    });
    // Série en cours : jours actifs consécutifs se terminant aujourd'hui,
    // ou hier si aujourd'hui n'a encore rien (la série n'est pas rompue).
    // Bornée à la fenêtre de 7 jours affichée.
    let currentStreak = 0;
    for (let i = sanitizedDaily.length - 1; i >= 0; i -= 1) {
      if (sanitizedDaily[i] > 0) currentStreak += 1;
      else if (i === sanitizedDaily.length - 1) continue;
      else break;
    }
    const activitySummary = {
      activeDays: sanitizedDaily.filter((count) => count > 0).length,
      bestDay,
      currentStreak,
    };
    const lastAt = last._max.createdAt;
    const lastGenerationAt =
      lastAt instanceof Date && Number.isFinite(lastAt.getTime()) ? lastAt.toISOString() : null;
    const firstAt = last._min.createdAt;
    const firstGenerationAt =
      firstAt instanceof Date && Number.isFinite(firstAt.getTime()) ? firstAt.toISOString() : null;
    return toImageStatsDto({
      generations,
      freeGenerations,
      paidGenerations,
      creditsSpent,
      generationsToday,
      aiGenerations,
      demoGenerations,
      failedGenerations,
      successRatePercent,
      lastGenerationAt,
      firstGenerationAt,
      images,
      favorites,
      favoriteRatePercent,
      titled,
      storageBytes,
      averageDurationMs,
      topStyle,
      topAspect,
      topPalette,
      activityTrend,
      activitySummary,
      activityLast7Days: dayStarts.map((start, i) => ({
        date: start.toISOString().slice(0, 10),
        count:
          Number.isInteger(dailyCounts[i]) && (dailyCounts[i] as number) >= 0
            ? (dailyCounts[i] as number)
            : 0,
      })),
    });
  }

  /**
   * Annule une tâche encore en file : passage atomique QUEUED → CANCELED et
   * remboursement dans la même transaction. Une tâche déjà prise en charge
   * (RUNNING) n'est pas interrompue : son exécution a pu engager le quota du
   * fournisseur, l'annuler créerait un remboursement sans arrêt réel.
   * Répéter l'annulation d'une tâche déjà annulée est sans effet.
   */
  async cancel(jobId: string): Promise<{ id: string; status: JobStatus }> {
    const canceled = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.generationJob.updateMany({
        where: { id: jobId, status: JobStatus.QUEUED },
        data: { status: JobStatus.CANCELED, finishedAt: new Date() },
      });
      if (updated.count > 0) await this.credits.refundJob(tx, jobId);
      return updated.count > 0;
    });
    if (canceled) {
      await this.events.publish({ jobId, status: JobStatus.CANCELED });
      return toJobCanceledDto({ id: jobId, status: JobStatus.CANCELED });
    }
    const job = await this.prisma.generationJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { status: true },
    });
    if (job.status === JobStatus.CANCELED) return toJobCanceledDto({ id: jobId, status: job.status });
    throw new ConflictException(
      job.status === JobStatus.RUNNING
        ? 'La génération est déjà en cours, elle ne peut plus être annulée'
        : 'Cette génération est déjà terminée',
    );
  }

  /**
   * Octets d'une image générée, servis par l'API authentifiée : le navigateur
   * ne peut pas fetcher l'URL signée du stockage (CORS du compartiment), ce
   * qui laissait le Studio sur une feuille blanche. Aucune URL fournie par le
   * client n'est fetchée (anti-SSRF) : on ne sert que l'asset du projet,
   * vérifié par son étiquette et sa clé de stockage, et seulement à qui peut
   * télécharger. Toute autre demande est un 404 sans détail.
   */
  async imageContent(projectId: string, assetId: string, { canDownload }: { canDownload: boolean }) {
    if (!canDownload) throw new ForbiddenException('Téléchargement non autorisé');
    const asset = await this.findProjectImage(projectId, assetId);
    // Image générée : même plafond que la lecture blob côté navigateur (32 Mio).
    const data = await this.storage.get(asset.storageKey, 32 * 1024 * 1024);
    // Jamais de fichier vide annoncé comme téléchargé, ni de type arbitraire
    // venu de la base : seuls les formats réellement générés sortent, alignés
    // sur l'extension du nom de fichier.
    if (!data?.length) throw new NotFoundException('Image introuvable');
    const contentType =
      asset.mimeType === 'image/jpeg' || asset.mimeType === 'image/webp'
        ? asset.mimeType
        : 'image/png';
    return {
      data,
      contentType,
      name: await this.imageDownloadName(projectId, asset),
    };
  }

  /**
   * Détail d'une image générée pour l'aperçu plein écran du main IA : URL
   * signée fraîche (celle des cartes expire pendant que la page reste
   * ouverte) et métadonnées du lot assainies — idée, style, format,
   * palette, fournisseur connu, dimensions et poids réels. Même
   * vérification d'appartenance que les octets ; sans droit de
   * téléchargement, aucune URL ne sort ; autre projet = 404 sans détail.
   */
  async imageDetail(projectId: string, assetId: string, { canDownload }: { canDownload: boolean }) {
    if (!canDownload) throw new ForbiddenException('Téléchargement non autorisé');
    const asset = await this.findProjectImage(projectId, assetId);
    const jobId = asset.tags.find((tag) => tag.startsWith('job:'))?.slice(4);
    const job = jobId
      ? await this.prisma.generationJob.findUnique({
          where: { id: jobId },
          select: {
            projectId: true,
            input: true,
            result: true,
            provider: true,
            createdAt: true,
            costCredits: true,
            startedAt: true,
            finishedAt: true,
          },
        })
      : null;
    // Le lot n'est lu que s'il appartient au même projet ; sinon le détail
    // reste celui de l'asset seul, sans rien révéler d'un autre projet.
    const own = job?.projectId === projectId ? job : null;
    const input = own?.input as
      | { prompt?: unknown; style?: unknown; aspect?: unknown; palette?: unknown }
      | null
      | undefined;
    const images = (own?.result as { images?: { assetId?: unknown; width?: unknown; height?: unknown }[] } | null)
      ?.images;
    const entry = Array.isArray(images) ? images.find((image) => image.assetId === assetId) : undefined;
    const dimension = (value: unknown) =>
      Number.isInteger(value) && (value as number) > 0 && (value as number) <= 8192
        ? (value as number)
        : null;
    // Navigation dans la visionneuse : voisines plus ancienne / plus récente
    // parmi les images générées du même projet (même appartenance vérifiée
    // que l'image elle-même), position réelle depuis la plus récente.
    const projectImages = {
      kind: 'GENERATED' as const,
      tags: { has: `project:${projectId}` },
      storageKey: { startsWith: 'studio-images/', contains: `/${projectId}/` },
    };
    const olderWhere = {
      ...projectImages,
      OR: [
        { createdAt: { lt: asset.createdAt } },
        { createdAt: asset.createdAt, id: { lt: assetId } },
      ],
    };
    const newerWhere = {
      ...projectImages,
      OR: [
        { createdAt: { gt: asset.createdAt } },
        { createdAt: asset.createdAt, id: { gt: assetId } },
      ],
    };
    // Images du même lot pour la bande de miniatures de la visionneuse :
    // même appartenance vérifiée (étiquettes projet + lot, clé de stockage
    // du projet), bornées à 8, URLs signées fraîches comme l'image elle-même.
    const batchAssets =
      own && jobId
        ? await this.prisma.asset.findMany({
            where: {
              ...projectImages,
              tags: { hasEvery: [`project:${projectId}`, `job:${jobId}`] },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 8,
            select: { id: true, storageKey: true, tags: true },
          })
        : [];
    const batch = await Promise.all(
      batchAssets.map(async (sibling) => ({
        id: sibling.id,
        url: await this.storage.signedUrl(sibling.storageKey, { inline: true }),
        favorite: sibling.tags.includes('favorite'),
      })),
    );
    const [url, downloadUrl, older, newer, newerCount, total] = await Promise.all([
      this.storage.signedUrl(asset.storageKey, { inline: true }),
      this.storage.signedUrl(asset.storageKey, {
        fileName: asset.name.startsWith('marka-') ? asset.name : `marka-${asset.name || 'image.png'}`,
      }),
      this.prisma.asset.findFirst({
        where: olderWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      }),
      this.prisma.asset.findFirst({
        where: newerWhere,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      }),
      this.prisma.asset.count({ where: newerWhere }),
      this.prisma.asset.count({ where: projectImages }),
    ]);
    // Coût et durée réels du lot, assainis : un coût absurde ou une durée
    // incohérente (horloge, lot ancien sans bornes) devient null, jamais
    // un chiffre inventé affiché à l'utilisateur.
    const costCredits =
      own && Number.isInteger(own.costCredits) && own.costCredits >= 0 && own.costCredits <= 1000
        ? own.costCredits
        : null;
    const rawDuration =
      own?.startedAt && own.finishedAt
        ? own.finishedAt.getTime() - own.startedAt.getTime()
        : null;
    const durationMs =
      rawDuration !== null && rawDuration >= 0 && rawDuration <= 3_600_000 ? rawDuration : null;
    return toImageDetailDto({
      id: assetId,
      url,
      downloadUrl,
      prompt: typeof input?.prompt === 'string' ? input.prompt : '',
      style: sanitizeStyle(input?.style),
      aspect: sanitizeAspect(input?.aspect),
      palette: sanitizePalette(input?.palette),
      provider: sanitizeProvider(own?.provider),
      favorite: asset.tags.includes('favorite'),
      title: titleFromTags(asset.tags),
      width: dimension(entry?.width),
      height: dimension(entry?.height),
      sizeBytes:
        Number.isInteger(asset.sizeBytes) && asset.sizeBytes > 0 && asset.sizeBytes <= 100_000_000
          ? asset.sizeBytes
          : null,
      mimeType: sanitizeMimeType(asset.mimeType),
      createdAt: own?.createdAt ?? asset.createdAt,
      olderAssetId: older?.id ?? null,
      newerAssetId: newer?.id ?? null,
      position: newerCount + 1,
      total: Math.max(total, newerCount + 1),
      batch,
      costCredits,
      durationMs,
    });
  }

  /**
   * Nom de fichier parlant pour le téléchargement : l'idée qui a généré
   * l'image, assainie en slug (accents retirés, 40 caractères max, aucun
   * caractère d'en-tête), plus le numéro dans le lot. Le prompt n'est lu
   * que sur le lot du même projet ; tout échec retombe sur un nom sûr,
   * jamais sur le nom interne brut ni sur une erreur de téléchargement.
   */
  private async imageDownloadName(
    projectId: string,
    asset: { name: string; mimeType: string | null; tags: string[] },
  ): Promise<string> {
    const index = /-(\d+)\.[a-z0-9]+$/i.exec(asset.name)?.[1] ?? '1';
    const ext =
      asset.mimeType === 'image/jpeg' ? 'jpg' : asset.mimeType === 'image/webp' ? 'webp' : 'png';
    // Le titre personnalisé prime sur l'idée : le fichier téléchargé porte
    // le nom que l'utilisateur a choisi pour cette image.
    const title = titleFromTags(asset.tags);
    let slug = title ? slugify(title).replace(/-+$/, '') : '';
    const jobId = slug ? undefined : asset.tags.find((tag) => tag.startsWith('job:'))?.slice(4);
    if (jobId) {
      try {
        const job = await this.prisma.generationJob.findUnique({
          where: { id: jobId },
          select: { projectId: true, input: true },
        });
        const prompt =
          job?.projectId === projectId &&
          job.input !== null &&
          typeof job.input === 'object' &&
          !Array.isArray(job.input)
            ? (job.input as Record<string, unknown>).prompt
            : null;
        if (typeof prompt === 'string') slug = slugify(prompt).replace(/-+$/, '');
      } catch (error) {
        this.logger.warn(`Nom de téléchargement non dérivé pour le lot ${jobId} : ${String(error)}`);
      }
    }
    return slug ? `marka-${slug}-${index}.${ext}` : `marka-image-${index}.${ext}`;
  }

  /**
   * Supprime une image générée du projet (historique et propositions) :
   * l'asset disparaît d'abord, donc plus aucun lien signé ne la sert, puis
   * l'objet de stockage est retiré au mieux (un échec laisse un orphelin
   * invisible, jamais une image cassée affichée). Même vérification
   * d'appartenance que la lecture des octets ; sinon 404 sans détail.
   */
  async deleteImage(projectId: string, assetId: string): Promise<{ id: string; deleted: true }> {
    const asset = await this.findProjectImage(projectId, assetId);
    await this.prisma.asset.delete({ where: { id: assetId } });
    try {
      await this.storage.delete(asset.storageKey);
    } catch (error) {
      this.logger.warn(`Objet de stockage non supprimé pour l'image ${assetId} : ${String(error)}`);
    }
    return toImageDeletedDto({ id: assetId, deleted: true });
  }

  /**
   * Marque ou démarque une image générée comme favorite (étiquette sur
   * l'asset, aucune migration) : on retrouve ses meilleures propositions
   * dans l'historique. Même vérification d'appartenance que la lecture ;
   * sinon 404 sans détail. Idempotent.
   */
  async setFavorite(
    projectId: string,
    assetId: string,
    favorite: boolean,
  ): Promise<{ id: string; favorite: boolean }> {
    const asset = await this.findProjectImage(projectId, assetId);
    const tags = favorite
      ? [...new Set([...asset.tags, 'favorite'])]
      : asset.tags.filter((tag) => tag !== 'favorite');
    if (tags.length !== asset.tags.length) {
      await this.prisma.asset.update({ where: { id: assetId }, data: { tags } });
    }
    return toImageFavoriteDto({ id: assetId, favorite });
  }

  /**
   * Donne (ou retire, avec null) un titre personnalisé à une image générée :
   * étiquette `title:<encodé>` sur l'asset, aucune migration. Le titre
   * s'affiche sur la carte et la visionneuse, et nomme le fichier téléchargé.
   * Même vérification d'appartenance que la lecture ; sinon 404 sans détail.
   */
  async setTitle(
    projectId: string,
    assetId: string,
    title: string | null,
  ): Promise<{ id: string; title: string | null }> {
    const asset = await this.findProjectImage(projectId, assetId);
    const kept = asset.tags.filter((tag) => !tag.startsWith('title:') && tag !== 'titled');
    const tags = title ? [...kept, 'titled', `title:${encodeURIComponent(title)}`] : kept;
    if (tags.join('\n') !== asset.tags.join('\n')) {
      await this.prisma.asset.update({ where: { id: assetId }, data: { tags } });
    }
    return toImageTitleDto({ id: assetId, title });
  }

  /** Asset seulement s'il est une image générée de ce projet, sinon 404 sans détail. */
  private async findProjectImage(projectId: string, assetId: string) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      select: {
        kind: true,
        name: true,
        storageKey: true,
        mimeType: true,
        tags: true,
        sizeBytes: true,
        createdAt: true,
      },
    });
    const belongs =
      asset !== null &&
      asset.kind === 'GENERATED' &&
      asset.tags.includes(`project:${projectId}`) &&
      asset.storageKey.startsWith('studio-images/') &&
      asset.storageKey.includes(`/${projectId}/`);
    if (!belongs) throw new NotFoundException('Image introuvable');
    return asset;
  }

  isTerminal(status: JobStatus) {
    return TERMINAL.has(status);
  }
}

/** Résultat sans fichier ni lien : ce que voit un lecteur non autorisé à télécharger. */
function withoutFiles(result: Prisma.JsonValue): Prisma.JsonValue {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const { storageKey: _key, assetId: _asset, images, ...rest } = result as Record<string, Prisma.JsonValue>;
  return { ...rest, ...(Array.isArray(images) && { images: [] }), restricted: true };
}

/** Minuscules sans accents, pour une recherche tolérante (« affiche » trouve « Affiche »). */
function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Style d'un lot : auto ou un style connu, sinon auto (rien d'autre ne sort). */
function sanitizeStyle(value: unknown): string {
  return value === 'auto' ||
    (typeof value === 'string' && (IMAGE_STYLES as readonly string[]).includes(value))
    ? (value as string)
    : 'auto';
}

/** Format d'un lot : une orientation connue, sinon carré. */
function sanitizeAspect(value: unknown): string {
  return typeof value === 'string' && (IMAGE_ASPECTS as readonly string[]).includes(value)
    ? value
    : 'square';
}

/** Fournisseur : mock (démonstration) ou cloudflare-flux (IA réelle), sinon null. */
function sanitizeProvider(value: unknown): string | null {
  return value === 'mock' || value === 'cloudflare-flux' ? value : null;
}

/** Palette d'un lot : 2 à 6 couleurs #rrggbb, sinon liste vide (rien d'autre ne sort). */
function sanitizePalette(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const colors = value.filter(
    (color): color is string => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color),
  );
  return colors.length >= 2 ? colors.slice(0, 6) : [];
}

/** Durée réelle d'un lot : bornes absentes ou incohérentes = null. */
function sanitizeDurationMs(startedAt: Date | null, finishedAt: Date | null): number | null {
  if (!startedAt || !finishedAt) return null;
  const raw = finishedAt.getTime() - startedAt.getTime();
  return raw >= 0 && raw <= 3_600_000 ? raw : null;
}

/** Format de fichier : PNG, JPEG ou WebP seulement, sinon null (jamais affiché tel quel). */
function sanitizeMimeType(value: unknown): string | null {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp' ? value : null;
}

/**
 * Titre personnalisé d'une image, porté par une étiquette `title:<encodé>`
 * (aucune migration, comme l'étoile favorite). À la lecture, tout ce qui
 * n'est pas un titre propre (1 à 60 caractères, aucun caractère de contrôle)
 * devient null : une étiquette abîmée en base n'est jamais affichée telle quelle.
 */
function titleFromTags(tags: string[]): string | null {
  const tag = tags.find((value) => value.startsWith('title:'));
  if (!tag) return null;
  try {
    const title = decodeURIComponent(tag.slice('title:'.length)).trim();
    return title.length >= 1 && title.length <= 60 && ![...title].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
      ? title
      : null;
  } catch {
    return null;
  }
}

/** Cellule CSV sûre : formule neutralisée, guillemets doublés, toujours citée. */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
