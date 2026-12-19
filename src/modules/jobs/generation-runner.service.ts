import { Injectable, Logger } from '@nestjs/common';
import { JobKind, JobStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { BrandKitFilesService } from '../brand-kits/brand-kit-files.service';
import { CreditsService } from '../credits/credits.service';
import { LogoExportService } from '../logos/logo-export.service';
import { LogoGeneratorService } from '../logos/logo-generator.service';
import { NameGeneratorService } from '../names/name-generator.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SignatureBatchService } from '../signatures/signature-batch.service';
import { SloganGeneratorService } from '../slogans/slogan-generator.service';
import { StudioExportService } from '../studio/studio-export.service';
import { StudioImagesService } from '../studio/studio-images.service';
import { JobEventsService } from './job-events.service';

const READY_MESSAGES: Partial<Record<JobKind, { title: string; page: string; email: boolean }>> = {
  BRAND_GUIDE: { title: 'Charte graphique prête', page: 'kit', email: true },
  EXPORT_ZIP: { title: 'Archive du kit prête', page: 'kit', email: true },
  LOGO_EXPORT: { title: 'Export du logo prêt', page: 'logos', email: false },
  SIGNATURE: { title: 'Signatures en lot prêtes', page: 'signatures', email: false },
  DESIGN_EXPORT: { title: 'Export de création prêt', page: 'studio', email: false },
};

/**
 * Exécuteur des tâches de génération, partagé par le worker BullMQ et par
 * l'API en mode intégré (JOBS_INLINE, sans worker séparé). La prise en
 * charge est atomique (QUEUED → RUNNING) : si les deux tournent, un seul
 * exécute la tâche.
 */
@Injectable()
export class GenerationRunnerService {
  private readonly logger = new Logger(GenerationRunnerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly credits: CreditsService,
    private readonly events: JobEventsService,
    private readonly names: NameGeneratorService,
    private readonly logos: LogoGeneratorService,
    private readonly logoExports: LogoExportService,
    private readonly slogans: SloganGeneratorService,
    private readonly signatureBatches: SignatureBatchService,
    private readonly kitFiles: BrandKitFilesService,
    private readonly notifications: NotificationsService,
    private readonly studioExports: StudioExportService,
    private readonly studioImages: StudioImagesService,
  ) {}

  /**
   * Exécute la tâche si elle est encore en file ; renvoie false si déjà prise ou terminée.
   * Le worker BullMQ autorise la reprise d'une tâche RUNNING (nouvelle tentative) et
   * diffère l'échec définitif à sa dernière tentative.
   */
  async processById(
    jobId: string,
    options: { allowRunning?: boolean; failOnError?: boolean } = {},
  ): Promise<boolean> {
    const claimed = await this.prisma.generationJob.updateMany({
      where: {
        id: jobId,
        status: options.allowRunning
          ? { in: [JobStatus.QUEUED, JobStatus.RUNNING] }
          : JobStatus.QUEUED,
      },
      data: { status: JobStatus.RUNNING, startedAt: new Date(), error: null },
    });
    if (claimed.count === 0) return false;
    const record = await this.prisma.generationJob.findUniqueOrThrow({ where: { id: jobId } });
    await this.events.publish({ jobId, status: JobStatus.RUNNING });
    try {
      await this.run(record.kind, jobId);
    } catch (err) {
      if (options.failOnError !== false) await this.fail(jobId, err as Error);
      throw err;
    }
    const done = await this.prisma.generationJob.updateMany({
      where: { id: jobId, status: JobStatus.RUNNING },
      data: { status: JobStatus.SUCCEEDED, finishedAt: new Date() },
    });
    if (done.count === 0) return false;
    await this.events.publish({ jobId, status: JobStatus.SUCCEEDED });
    await this.notifyReady(record);
    return true;
  }

  /** Échec définitif : passage en FAILED et remboursement, une seule fois. */
  async fail(jobId: string, err: Error): Promise<void> {
    this.logger.warn(`Tâche ${jobId} en échec : ${err.message}`);
    const failed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.generationJob.updateMany({
        where: { id: jobId, status: { notIn: [JobStatus.FAILED, JobStatus.SUCCEEDED, JobStatus.CANCELED] } },
        data: { status: JobStatus.FAILED, finishedAt: new Date(), error: err.message.slice(0, 500) },
      });
      if (updated.count > 0) await this.credits.refundJob(tx, jobId);
      return updated.count > 0;
    });
    if (failed) {
      await this.events.publish({
        jobId,
        status: JobStatus.FAILED,
        error: 'La génération a échoué, vos crédits ont été remboursés.',
      });
    }
  }

  private async run(kind: JobKind, jobId: string) {
    switch (kind) {
      case JobKind.NAMES:
        return { created: await this.names.runJob(jobId) };
      case JobKind.LOGOS:
        return { created: await this.logos.runJob(jobId) };
      case JobKind.LOGO_EXPORT: {
        const { fileName, files } = await this.logoExports.runJob(jobId);
        return { fileName, files };
      }
      case JobKind.SLOGANS:
        return { created: await this.slogans.runJob(jobId) };
      case JobKind.SIGNATURE: {
        const { fileName, count } = await this.signatureBatches.runJob(jobId);
        return { fileName, count };
      }
      case JobKind.BRAND_GUIDE: {
        const { fileName, sizeBytes } = await this.kitFiles.runGuide(jobId);
        return { fileName, sizeBytes };
      }
      case JobKind.EXPORT_ZIP: {
        const { fileName, files } = await this.kitFiles.runZip(jobId);
        return { fileName, files };
      }
      case JobKind.DESIGN_EXPORT: {
        const { fileName, pages } = await this.studioExports.runJob(jobId);
        return { fileName, pages };
      }
      case JobKind.STUDIO_IMAGES: {
        const { images, provider } = await this.studioImages.runJob(jobId);
        return { images: images.length, provider };
      }
      default:
        throw new Error(`Type de génération ${kind} pas encore disponible`);
    }
  }

  private async notifyReady(job: {
    id: string;
    kind: JobKind;
    projectId: string;
    requestedById: string | null;
  }) {
    const ready = READY_MESSAGES[job.kind];
    if (!ready || !job.requestedById) return;
    try {
      const project = await this.prisma.project.findUnique({
        where: { id: job.projectId },
        select: { title: true, chosenName: { select: { value: true } } },
      });
      const name = project?.chosenName?.value ?? project?.title ?? '';
      await this.notifications.notify(
        [job.requestedById],
        {
          type: 'EXPORT_READY',
          title: ready.title,
          body: `${name} : le fichier est disponible pendant 7 jours.`,
          href: `/app/projets/${job.projectId}/${ready.page}`,
        },
        { email: ready.email },
      );
    } catch (err) {
      this.logger.warn(`Notification d'export non envoyée (${job.id}) : ${(err as Error).message}`);
    }
  }
}
