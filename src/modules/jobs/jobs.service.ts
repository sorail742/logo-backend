import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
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
import { IMAGE_STYLES } from '../../shared/ai-schemas';
import { FREE_DAILY_QUOTAS } from '../../shared/credit-costs';
import { GENERATION_ATTEMPTS, GENERATION_QUEUE, GenerationJobData } from '../../shared/queues';
import { CreditsService } from '../credits/credits.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { GenerationRunnerService } from './generation-runner.service';
import { JobEventsService } from './job-events.service';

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
    const key = validateIdempotencyKey(p.idempotencyKey);
    const redisKey = `idem:gen:${p.workspaceId}:${key}`;

    const reserved = await this.redis.set(redisKey, 'pending', 'EX', IDEMPOTENCY_TTL_S, 'NX');
    if (!reserved) {
      const existing = await this.redis.get(redisKey);
      if (!existing || existing === 'pending') {
        throw new ConflictException('Requête identique déjà en cours de traitement');
      }
      const job = await this.prisma.generationJob.findUnique({ where: { id: existing } });
      if (job) return { jobId: job.id, costCredits: job.costCredits };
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
      return { jobId: job.id, costCredits: job.costCredits };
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
    return {
      ...job,
      result: canDownload ? await this.publicResult(job.result) : withoutFiles(job.result),
    };
  }

  /**
   * Résultat exposé : un fichier produit est servi par une URL signée tant qu'il existe ; une
   * liste d'images (Studio) l'est image par image.
   */
  private async publicResult(result: Prisma.JsonValue) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
    const record = result as Record<string, Prisma.JsonValue>;
    if (Array.isArray(record.images)) {
      const images = await Promise.all(
        (record.images as { assetId: string; storageKey: string; width: number; height: number }[]).map(
          async ({ assetId, storageKey, width, height }, index) => {
            const asset = await this.prisma.asset.findUnique({
              where: { id: assetId },
              select: { name: true, tags: true },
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
            return { assetId, url, downloadUrl, width, height, favorite: asset.tags.includes('favorite') };
          },
        ),
      );
      return { ...record, images: images.filter((i) => i !== null), expired: images.some((i) => !i) };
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
    { canDownload = true, limit }: { canDownload?: boolean; limit?: number } = {},
  ) {
    // « Voir plus » de l'historique : borné côté serveur, jamais de lecture sans limite.
    const take = Number.isFinite(limit) ? Math.min(24, Math.max(1, Math.floor(limit as number))) : 8;
    const jobs = await this.prisma.generationJob.findMany({
      where: { projectId, kind: JobKind.STUDIO_IMAGES, status: JobStatus.SUCCEEDED },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, input: true, result: true, provider: true, createdAt: true },
    });
    return Promise.all(
      jobs.map(async (job) => {
        const input = job.input as { prompt?: unknown; style?: unknown } | null;
        const result = canDownload
          ? ((await this.publicResult(job.result)) as { images?: unknown } | null)
          : null;
        return {
          id: job.id,
          prompt: typeof input?.prompt === 'string' ? input.prompt : '',
          // Style choisi à la génération, pour le réafficher et le reprendre ;
          // une valeur inconnue (ancien lot, donnée altérée) retombe sur auto.
          style:
            input?.style === 'auto' ||
            (typeof input?.style === 'string' &&
              (IMAGE_STYLES as readonly string[]).includes(input.style))
              ? input.style
              : 'auto',
          provider: job.provider,
          createdAt: job.createdAt,
          images: Array.isArray(result?.images) ? result.images : [],
        };
      }),
    );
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
      return { id: jobId, status: JobStatus.CANCELED };
    }
    const job = await this.prisma.generationJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { status: true },
    });
    if (job.status === JobStatus.CANCELED) return { id: jobId, status: job.status };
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
    const data = await this.storage.get(asset.storageKey);
    return { data, contentType: asset.mimeType || 'image/png', name: asset.name };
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
    return { id: assetId, deleted: true };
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
    return { id: assetId, favorite };
  }

  /** Asset seulement s'il est une image générée de ce projet, sinon 404 sans détail. */
  private async findProjectImage(projectId: string, assetId: string) {
    const asset = await this.prisma.asset.findUnique({
      where: { id: assetId },
      select: { kind: true, name: true, storageKey: true, mimeType: true, tags: true },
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

function validateIdempotencyKey(key: string | undefined): string {
  if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    throw new BadRequestException(
      'En-tête Idempotency-Key obligatoire (8 à 128 caractères alphanumériques, - ou _)',
    );
  }
  return key;
}

/** Résultat sans fichier ni lien : ce que voit un lecteur non autorisé à télécharger. */
function withoutFiles(result: Prisma.JsonValue): Prisma.JsonValue {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const { storageKey: _key, assetId: _asset, images, ...rest } = result as Record<string, Prisma.JsonValue>;
  return { ...rest, ...(Array.isArray(images) && { images: [] }), restricted: true };
}
