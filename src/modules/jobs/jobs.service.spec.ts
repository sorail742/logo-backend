import { JobStatus } from '@prisma/client';
import { JobsService } from './jobs.service';

/**
 * Reprise au démarrage des tâches restées QUEUED en mode intégré :
 * sans elle, une tâche créée avant l'activation du mode intégré (ou avant
 * un redéploiement) resterait en attente pour toujours, crédits débités.
 */
describe('JobsService.recoverQueuedJobs', () => {
  function makeService(options: { inline?: boolean; queued?: { id: string }[] } = {}) {
    const processById = jest.fn().mockResolvedValue(true);
    const findMany = jest.fn().mockResolvedValue(options.queued ?? []);
    const service = new JobsService(
      { generationJob: { findMany } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { get: () => options.inline ?? true } as never,
      { get: () => ({ processById }) } as never,
    );
    return { service, processById, findMany };
  }

  it('exécute les tâches en file, de la plus ancienne à la plus récente', async () => {
    const { service, processById, findMany } = makeService({
      queued: [{ id: 'job-1' }, { id: 'job-2' }],
    });

    await expect(service.recoverQueuedJobs()).resolves.toBe(2);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: JobStatus.QUEUED },
        orderBy: { createdAt: 'asc' },
      }),
    );
    expect(processById.mock.calls.map(([id]) => id)).toEqual(['job-1', 'job-2']);
  });

  it("continue après l'échec d'une tâche", async () => {
    const { service, processById } = makeService({
      queued: [{ id: 'job-1' }, { id: 'job-2' }],
    });
    processById.mockRejectedValueOnce(new Error('quota épuisé'));

    await expect(service.recoverQueuedJobs()).resolves.toBe(2);
    expect(processById).toHaveBeenCalledTimes(2);
  });

  it('ne reprend rien quand un worker dédié est utilisé (JOBS_INLINE=false)', async () => {
    const { service, processById, findMany } = makeService({
      inline: false,
      queued: [{ id: 'job-1' }],
    });

    await expect(service.recoverQueuedJobs()).resolves.toBe(0);
    expect(findMany).not.toHaveBeenCalled();
    expect(processById).not.toHaveBeenCalled();
  });

  it('ne fait rien quand la file est vide', async () => {
    const { service, processById } = makeService({ queued: [] });

    await expect(service.recoverQueuedJobs()).resolves.toBe(0);
    expect(processById).not.toHaveBeenCalled();
  });
});
