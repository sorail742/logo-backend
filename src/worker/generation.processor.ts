import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { GenerationRunnerService } from '../modules/jobs/generation-runner.service';
import { GENERATION_QUEUE, GenerationJobData } from '../shared/queues';

/**
 * Consommateur BullMQ de la file de génération : délègue à l'exécuteur
 * partagé avec le mode intégré de l'API (JOBS_INLINE). L'échec définitif
 * (FAILED + remboursement) n'intervient qu'après la dernière tentative.
 */
@Processor(GENERATION_QUEUE, { concurrency: 4 })
export class GenerationProcessor extends WorkerHost {
  private readonly logger = new Logger(GenerationProcessor.name);

  constructor(private readonly runner: GenerationRunnerService) {
    super();
  }

  async process(job: Job<GenerationJobData>): Promise<unknown> {
    const ran = await this.runner.processById(job.data.jobId, {
      allowRunning: job.attemptsMade > 0,
      failOnError: false,
    });
    return { skipped: !ran };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job<GenerationJobData> | undefined, err: Error) {
    if (!job) return;
    const final = err instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
    this.logger.warn(
      `Tâche ${job.data.jobId} en échec (tentative ${job.attemptsMade}) : ${err.message}`,
    );
    if (final) await this.runner.fail(job.data.jobId, err);
  }
}
