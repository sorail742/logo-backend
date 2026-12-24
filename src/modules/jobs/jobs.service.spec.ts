import { JobStatus } from '@prisma/client';
import { JobsService } from './jobs.service';
import { JobsController } from './jobs.controller';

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
      { refundJob: jest.fn() } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { get: () => options.inline ?? true } as never,
      { get: () => ({ processById }) } as never,
      { publish: jest.fn() } as never,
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


describe('JobsService.cancel', () => {
  function makeCancelService(status: JobStatus, updatedCount: number) {
    const refundJob = jest.fn().mockResolvedValue(undefined);
    const publish = jest.fn().mockResolvedValue(undefined);
    const tx = {
      generationJob: { updateMany: jest.fn().mockResolvedValue({ count: updatedCount }) },
    };
    const prisma = {
      $transaction: jest.fn((fn: (t: typeof tx) => Promise<boolean>) => fn(tx)),
      generationJob: { findUniqueOrThrow: jest.fn().mockResolvedValue({ status }) },
    };
    const service = new JobsService(
      prisma as never,
      { refundJob } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { get: () => true } as never,
      { get: () => null } as never,
      { publish } as never,
    );
    return { service, refundJob, publish, tx };
  }

  it('annule une tâche en file, rembourse et publie l’événement', async () => {
    const { service, refundJob, publish, tx } = makeCancelService(JobStatus.QUEUED, 1);
    await expect(service.cancel('job-1')).resolves.toEqual({
      id: 'job-1',
      status: JobStatus.CANCELED,
    });
    expect(tx.generationJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'job-1', status: JobStatus.QUEUED } }),
    );
    expect(refundJob).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith({ jobId: 'job-1', status: JobStatus.CANCELED });
  });

  it('refuse d’annuler une génération déjà en cours, sans remboursement', async () => {
    const { service, refundJob, publish } = makeCancelService(JobStatus.RUNNING, 0);
    await expect(service.cancel('job-1')).rejects.toThrow(/déjà en cours/);
    expect(refundJob).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('répéter l’annulation d’une tâche annulée est sans effet', async () => {
    const { service, refundJob } = makeCancelService(JobStatus.CANCELED, 0);
    await expect(service.cancel('job-1')).resolves.toEqual({
      id: 'job-1',
      status: JobStatus.CANCELED,
    });
    expect(refundJob).not.toHaveBeenCalled();
  });
});

describe('JobsService.recentImages', () => {
  it('renvoie les lots récents du projet avec leur description, sans image si téléchargement interdit', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'job-1',
        input: { prompt: 'Affiche concert', style: 'wax', aspect: 'portrait', palette: ['#0f6b5c', '#f2b705', 'rouge', 42] },
        result: { images: [{ assetId: 'a', storageKey: 'k', width: 1, height: 1 }] },
        provider: 'mock',
        costCredits: 3,
        startedAt: new Date('2026-12-19T15:59:48Z'),
        finishedAt: new Date('2026-12-19T16:00:00Z'),
        createdAt: new Date('2026-12-19T16:00:00Z'),
      },
      { id: 'job-2', input: { style: 'inconnu', aspect: 'diagonal', palette: ['#ffffff'] }, result: null, provider: 'fournisseur-inconnu', costCredits: 99999, startedAt: new Date('2026-12-19T16:00:00Z'), finishedAt: new Date('2026-12-19T15:00:00Z'), createdAt: new Date() },
    ]);
    const assetFindMany = jest.fn().mockResolvedValue([{ id: 'a' }]);
    const service = new JobsService(
      { generationJob: { findMany }, asset: { findMany: assetFindMany } } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
      { get: () => true } as never, {} as never, {} as never,
    );
    const lots = await service.recentImages('projet-1', { canDownload: false });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ projectId: 'projet-1', status: JobStatus.SUCCEEDED }),
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
    );
    expect(lots[0]).toMatchObject({ id: 'job-1', prompt: 'Affiche concert', style: 'wax', aspect: 'portrait', images: [] });
    expect(lots[1].prompt).toBe('');
    expect(lots[1].style).toBe('auto');
    expect(lots[1].aspect).toBe('square');
    // Palette : seules les couleurs #rrggbb sortent, une seule ne suffit pas.
    expect(lots[0].palette).toEqual(['#0f6b5c', '#f2b705']);
    expect(lots[1].palette).toEqual([]);
    // Fournisseur : connu conservé, inconnu jamais exposé tel quel.
    expect(lots[0].provider).toBe('mock');
    expect(lots[1].provider).toBeNull();
    // Coût réel du lot : entier borné conservé, valeur absurde jamais exposée.
    expect(lots[0].costCredits).toBe(3);
    expect(lots[1].costCredits).toBeNull();
    // Durée réelle du lot : 12 s conservées, bornes incohérentes = null.
    expect(lots[0].durationMs).toBe(12_000);
    expect(lots[1].durationMs).toBeNull();
    // « Voir plus » : la limite demandée est respectée mais bornée à 24 lots.
    await service.recentImages('projet-1', { canDownload: false, limit: 16 });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 16 }));
    await service.recentImages('projet-1', { canDownload: false, limit: 999 });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 24 }));
    // Tri « plus anciennes » : balayage borné à 100 derniers lots (base
    // récente), date de création croissante — job-1 (19 déc.) avant job-2.
    const oldest = await service.recentImages('projet-1', { canDownload: false, sort: 'oldest' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' }, take: 100 }),
    );
    expect(oldest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Date invalide/absente : jamais inventée, lot en dernier ; à date
    // égale, l'ordre récent du balayage est conservé (job-3 avant job-1).
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans date' }, result: null, provider: 'mock', createdAt: new Date('invalide') },
      { id: 'job-3', input: { prompt: 'Même date, plus récent' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Même date' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-0', input: { prompt: 'Première création' }, result: null, provider: 'mock', createdAt: new Date('2026-12-18T16:00:00Z') },
    ]);
    const oldestInvalid = await service.recentImages('projet-1', { canDownload: false, sort: 'oldest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(oldestInvalid.map((lot) => lot.id)).toEqual(['job-0', 'job-3', 'job-1', 'job-2']);
    // Tri « plus rapides » : balayage borné à 100, durée croissante,
    // durée inconnue (job-2) en dernier malgré sa date plus récente.
    const fastest = await service.recentImages('projet-1', { canDownload: false, sort: 'fastest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(fastest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus lentes » : même balayage borné, durée décroissante,
    // durée inconnue (job-2) toujours en dernier.
    const slowest = await service.recentImages('projet-1', { canDownload: false, sort: 'slowest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(slowest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « moins chères » : balayage borné à 100, coût croissant,
    // coût incohérent (job-2, 99999) en dernier.
    const cheapest = await service.recentImages('projet-1', { canDownload: false, sort: 'cheapest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(cheapest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus chères » : même balayage borné, coût décroissant,
    // coût incohérent (job-2, 99999) toujours en dernier.
    const priciest = await service.recentImages('projet-1', { canDownload: false, sort: 'priciest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(priciest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus lourdes » : balayage borné à 100, poids réel du lot
    // (asset du projet), lot sans image connue (job-2) en dernier.
    assetFindMany.mockResolvedValue([{ id: 'a', tags: ['project:projet-1'], sizeBytes: 245_760 }]);
    const largest = await service.recentImages('projet-1', { canDownload: false, sort: 'largest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(assetFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['a'] },
          tags: { hasEvery: ['project:projet-1'] },
        }),
        select: expect.objectContaining({ sizeBytes: true }),
      }),
    );
    expect(largest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus légères » : même balayage borné, lot connu d'abord,
    // lot sans poids connu (job-2) toujours en dernier.
    const smallest = await service.recentImages('projet-1', { canDownload: false, sort: 'smallest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(smallest.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus haute résolution » : même balayage borné, pixels réels
    // du lot (1 × 1), lot sans dimensions connues (job-2) en dernier.
    const resolution = await service.recentImages('projet-1', { canDownload: false, sort: 'resolution' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(resolution.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « basse résolution » : même balayage borné, plus petit lot
    // connu d'abord, lot sans dimensions en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans dimensions' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Grande' }, result: { images: [{ assetId: 'a', width: 2000, height: 2000 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Petite' }, result: { images: [{ assetId: 'b', width: 100, height: 100 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const lowResolution = await service.recentImages('projet-1', { canDownload: false, sort: 'low-resolution' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(lowResolution.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « plus de couleurs » : même balayage borné, palette la plus
    // riche d'abord, lot sans palette valide en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans palette' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Deux couleurs', palette: ['#0f6b5c', '#f2b705'] }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Quatre couleurs', palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const mostColors = await service.recentImages('projet-1', { canDownload: false, sort: 'most-colors' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(mostColors.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « moins de couleurs » : même balayage borné, palette la plus
    // sobre d'abord, lot sans palette valide toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans palette' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Quatre couleurs', palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Deux couleurs', palette: ['#0f6b5c', '#f2b705'] }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const fewestColors = await service.recentImages('projet-1', { canDownload: false, sort: 'fewest-colors' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(fewestColors.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « plus larges » : même balayage borné, plus grande largeur réelle
    // d'abord, lot sans largeur valide toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans largeur' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Couverture' }, result: { images: [{ width: 1920, height: 1080 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Carré' }, result: { images: [{ width: 1024, height: 1024 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const widest = await service.recentImages('projet-1', { canDownload: false, sort: 'widest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(widest.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « plus hautes » : même balayage borné, plus grande hauteur réelle
    // d'abord, lot sans hauteur valide toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans hauteur' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Story' }, result: { images: [{ width: 1080, height: 1920 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Carré' }, result: { images: [{ width: 1024, height: 1024 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const tallest = await service.recentImages('projet-1', { canDownload: false, sort: 'tallest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(tallest.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « moins larges » : même balayage borné, plus petite largeur
    // maximale d'abord, lot sans largeur valide toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans largeur' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Bannière' }, result: { images: [{ width: 1920, height: 1080 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Story' }, result: { images: [{ width: 720, height: 1280 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const narrowest = await service.recentImages('projet-1', { canDownload: false, sort: 'narrowest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(narrowest.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « moins hautes » : même balayage borné, plus petite hauteur
    // maximale d'abord, lot sans hauteur valide toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans hauteur' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Story' }, result: { images: [{ width: 720, height: 1280 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Bannière' }, result: { images: [{ width: 1920, height: 400 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const shortest = await service.recentImages('projet-1', { canDownload: false, sort: 'shortest' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(shortest.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « plus carrées » : même balayage borné, image la plus proche du
    // carré d'abord, lot sans dimensions valides toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans dimensions' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Bannière' }, result: { images: [{ width: 1920, height: 400 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-3', input: { prompt: 'Post carré' }, result: { images: [{ width: 1080, height: 1080 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const mostSquare = await service.recentImages('projet-1', { canDownload: false, sort: 'most-square' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(mostSquare.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « plus allongées » : même balayage borné, image la plus éloignée
    // du carré d'abord, lot sans dimensions valides toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans dimensions' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Post carré' }, result: { images: [{ width: 1080, height: 1080 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Bannière' }, result: { images: [{ width: 1920, height: 400 }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const leastSquare = await service.recentImages('projet-1', { canDownload: false, sort: 'least-square' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(leastSquare.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « descriptions détaillées » : même balayage borné, brief le plus
    // long d'abord, lot sans description exploitable toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: '   ' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Logo simple' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Affiche détaillée pour un restaurant de Conakry, couleurs chaudes, typographie lisible' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const longestPrompt = await service.recentImages('projet-1', { canDownload: false, sort: 'longest-prompt' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(longestPrompt.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « descriptions concises » : même balayage borné, brief le plus
    // court d'abord, lot sans description exploitable toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: '   ' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Affiche détaillée pour un restaurant de Conakry, couleurs chaudes, typographie lisible' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Logo simple' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const shortestPrompt = await service.recentImages('projet-1', { canDownload: false, sort: 'shortest-prompt' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(shortestPrompt.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « A → Z » : même balayage borné, idée « Affiche concert » d'abord,
    // lot sans libellé (job-2) en dernier.
    const byAlpha = await service.recentImages('projet-1', { canDownload: false, sort: 'title' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(byAlpha.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « Z → A » : même balayage borné, ordre alphabétique inverse,
    // lot sans libellé (job-2) toujours en dernier.
    const byAlphaDesc = await service.recentImages('projet-1', { canDownload: false, sort: 'title-desc' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(byAlphaDesc.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Tri « plus d'images » : même balayage borné, lot de 4 propositions
    // en tête malgré sa date plus ancienne, lot sans image en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Une image' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Quatre images' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }, { assetId: 'e' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const mostImages = await service.recentImages('projet-1', { canDownload: false, sort: 'most-images' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(mostImages.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « moins d'images » : même balayage borné, lot d'1 proposition
    // en tête, lot sans image toujours en dernier.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Quatre images' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }, { assetId: 'e' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Une image' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const fewestImages = await service.recentImages('projet-1', { canDownload: false, sort: 'fewest-images' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(fewestImages.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « plus de favoris » : même balayage borné, lot avec 3 images
    // étoilées en tête, lot sans image toujours en dernier.
    assetFindMany.mockResolvedValueOnce([{ id: 'b' }, { id: 'c' }, { id: 'd' }]);
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Aucun favori' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Trois favoris' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }, { assetId: 'e' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const mostFavorites = await service.recentImages('projet-1', { canDownload: false, sort: 'most-favorites' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(mostFavorites.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « plus de renommées » : même balayage borné, lot avec 3 images
    // renommées (titres valides du projet) en tête, lot sans image en dernier.
    assetFindMany.mockResolvedValueOnce([
      { id: 'b', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche B')}`] },
      { id: 'c', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche C')}`] },
      { id: 'd', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche D')}`] },
    ]);
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Aucune renommée' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Trois renommées' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }, { assetId: 'e' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const mostTitled = await service.recentImages('projet-1', { canDownload: false, sort: 'most-titled' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(mostTitled.map((lot) => lot.id)).toEqual(['job-3', 'job-1', 'job-2']);
    // Tri « moins de favoris » : même balayage borné, lot sans favori en
    // tête, lot sans image en dernier.
    assetFindMany.mockResolvedValueOnce([{ id: 'b' }, { id: 'c' }, { id: 'd' }]);
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Trois favoris' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Aucun favori' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const fewestFavorites = await service.recentImages('projet-1', { canDownload: false, sort: 'fewest-favorites' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(fewestFavorites.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Tri « moins de renommées » : même balayage borné, lot sans renommée
    // en tête, lot sans image en dernier.
    assetFindMany.mockResolvedValueOnce([
      { id: 'b', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche B')}`] },
      { id: 'c', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche C')}`] },
      { id: 'd', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche D')}`] },
    ]);
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Sans image' }, result: null, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-3', input: { prompt: 'Trois renommées' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }, { assetId: 'd' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-1', input: { prompt: 'Aucune renommée' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const fewestTitled = await service.recentImages('projet-1', { canDownload: false, sort: 'fewest-titled' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(fewestTitled.map((lot) => lot.id)).toEqual(['job-1', 'job-3', 'job-2']);
    // Recherche par mot de la description, casse et accents ignorés :
    // balayage borné à 100 lots, seul le lot « Affiche concert » correspond.
    const found = await service.recentImages('projet-1', { canDownload: false, q: 'CONCERT' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(found.map((lot) => lot.id)).toEqual(['job-1']);
    // Recherche par titre personnalisé : l'idée ne contient pas « finale »,
    // seul le titre de l'image « a » (étiquette, même projet) correspond.
    assetFindMany.mockImplementation(async ({ where }: { where: { id?: unknown } }) =>
      where.id
        ? [{ id: 'a', tags: ['project:projet-1', `title:${encodeURIComponent('Affiche finale')}`] }]
        : [{ id: 'a' }],
    );
    const byTitle = await service.recentImages('projet-1', { canDownload: false, q: 'FINALE' });
    expect(assetFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['a'] },
          tags: { hasEvery: ['project:projet-1'] },
        }),
      }),
    );
    expect(byTitle.map((lot) => lot.id)).toEqual(['job-1']);
    // Favoris seulement : balayage borné, seul le lot contenant l'image
    // étoilée « a » est retenu, même s'il n'était pas dans la première page.
    const favorites = await service.recentImages('projet-1', { canDownload: false, favorite: true });
    expect(assetFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tags: { hasEvery: ['favorite', 'project:projet-1'] },
        }),
      }),
    );
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(favorites.map((lot) => lot.id)).toEqual(['job-1']);
    // Tri « favoris d'abord » : rien n'est filtré, le lot étoilé remonte en
    // tête même s'il arrivait après un lot plus récent non étoilé.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Récent' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Étoilé' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const favoritesFirst = await service.recentImages('projet-1', {
      canDownload: false,
      sort: 'favorites',
    });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(favoritesFirst.map((lot) => lot.id)).toEqual(['job-1', 'job-2']);
    // Filtres par style et format : correspondance exacte sur l'input du
    // lot, combinables via AND (deux filtres JSON sur le même champ).
    await service.recentImages('projet-1', { canDownload: false, style: 'wax' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [{ input: { path: ['style'], equals: 'wax' } }],
        }),
      }),
    );
    await service.recentImages('projet-1', { canDownload: false, aspect: 'portrait' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [{ input: { path: ['aspect'], equals: 'portrait' } }],
        }),
      }),
    );
    // Filtre par origine : seules les générations IA réelle demandées.
    await service.recentImages('projet-1', { canDownload: false, provider: 'cloudflare-flux' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ provider: 'cloudflare-flux' }),
      }),
    );
    // Filtre par période : borne de date calculée côté serveur.
    await service.recentImages('projet-1', { canDownload: false, period: 'week' });
    const weekWhere = findMany.mock.calls.at(-1)[0].where;
    expect(weekWhere.createdAt.gte).toBeInstanceOf(Date);
    expect(Date.now() - weekWhere.createdAt.gte.getTime()).toBeGreaterThan(6.9 * 24 * 3600 * 1000);
    expect(Date.now() - weekWhere.createdAt.gte.getTime()).toBeLessThan(7.1 * 24 * 3600 * 1000);
    // « Avec palette » : balayage borné, seul le lot avec 2 couleurs
    // #rrggbb valides est retenu (une seule couleur ne suffit pas).
    const withPalette = await service.recentImages('projet-1', { canDownload: false, withPalette: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withPalette.map((lot) => lot.id)).toEqual(['job-1']);
    // Palette exacte : mêmes couleurs (casse ignorée) retenues, ordre ou
    // couleur différents écartés, palette invalide = aucun filtre appliqué.
    const exactPalette = await service.recentImages('projet-1', {
      canDownload: false,
      palette: ['#0F6B5C', '#F2B705'],
    });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(exactPalette.map((lot) => lot.id)).toEqual(['job-1']);
    const otherPalette = await service.recentImages('projet-1', {
      canDownload: false,
      palette: ['#f2b705', '#0f6b5c'],
    });
    expect(otherPalette).toEqual([]);
    // « Renommées seulement » : balayage borné, seul le lot dont une image
    // porte un titre valide du même projet est retenu.
    const withTitle = await service.recentImages('projet-1', { canDownload: false, withTitle: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withTitle.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans favori » : balayage borné, seul le lot sans aucune image
    // étoilée (job-2) est retenu, le lot favori (job-1) est écarté.
    const withoutFavorite = await service.recentImages('projet-1', { canDownload: false, withoutFavorite: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutFavorite.map((lot) => lot.id)).toEqual(['job-2']);
    // « Sans titre » : seul le lot sans image renommée (job-2) est retenu.
    const withoutTitle = await service.recentImages('projet-1', { canDownload: false, withoutTitle: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutTitle.map((lot) => lot.id)).toEqual(['job-2']);
    // « Toutes renommées » : seul le lot dont chaque image réelle porte
    // un titre (a) est retenu ; le lot partiellement renommé est écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Partiel' }, result: { images: [{ assetId: 'a' }, { assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Tout nommé' }, result: { images: [{ assetId: 'a' }, { assetId: '' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const allTitled = await service.recentImages('projet-1', { canDownload: false, allTitled: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(allTitled.map((lot) => lot.id)).toEqual(['job-1']);
    // « Favorites partielles » : seul le lot partiellement étoilé (a oui,
    // b non) est retenu ; le lot entièrement étoilé est écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Tout étoilé' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Partiel' }, result: { images: [{ assetId: 'a' }, { assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const partiallyFavorites = await service.recentImages('projet-1', { canDownload: false, partiallyFavorites: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(partiallyFavorites.map((lot) => lot.id)).toEqual(['job-2']);
    // « Renommées partielles » : seul le lot partiellement renommé (a oui,
    // b non) est retenu ; le lot entièrement renommé est écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Tout nommé' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Partiel' }, result: { images: [{ assetId: 'a' }, { assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const partiallyTitled = await service.recentImages('projet-1', { canDownload: false, partiallyTitled: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(partiallyTitled.map((lot) => lot.id)).toEqual(['job-2']);
    // « Non carré » : seuls portrait/paysage sont retenus ; carré et
    // format inconnu sont écartés.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Carré', aspect: 'square' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Story', aspect: 'portrait' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Inconnu', aspect: 'diagonal' }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const nonSquare = await service.recentImages('projet-1', { canDownload: false, nonSquare: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(nonSquare.map((lot) => lot.id)).toEqual(['job-2']);
    // « Non portrait » : seuls carré/paysage sont retenus ; portrait et
    // format inconnu sont écartés.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Story', aspect: 'portrait' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Bannière', aspect: 'landscape' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Inconnu', aspect: 'diagonal' }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const nonPortrait = await service.recentImages('projet-1', { canDownload: false, nonPortrait: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(nonPortrait.map((lot) => lot.id)).toEqual(['job-2']);
    // « Non paysage » : seuls carré/portrait sont retenus ; paysage et
    // format inconnu sont écartés.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Bannière', aspect: 'landscape' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Story', aspect: 'portrait' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Inconnu', aspect: 'diagonal' }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const nonLandscape = await service.recentImages('projet-1', { canDownload: false, nonLandscape: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(nonLandscape.map((lot) => lot.id)).toEqual(['job-2']);
    // « Palette riche » : seul le lot à 4 couleurs valides est retenu ;
    // paire de couleurs et palette invalide sont écartées.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Riche', palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Paire', palette: ['#0f6b5c', '#f2b705'] }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Invalide', palette: ['#0f6b5c', 'rouge', 42, '#fff'] }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const richPalette = await service.recentImages('projet-1', { canDownload: false, richPalette: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(richPalette.map((lot) => lot.id)).toEqual(['job-1']);
    // « Palette sobre » : paire et trio retenus ; riche et invalide écartés.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Riche', palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Paire', palette: ['#0f6b5c', '#f2b705'] }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 'Trio', palette: ['#0f6b5c', '#f2b705', '#14281d'] }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
      { id: 'job-4', input: { prompt: 'Invalide', palette: ['#0f6b5c', 'rouge'] }, result: { images: [{ assetId: 'd' }] }, provider: 'mock', createdAt: new Date('2026-12-19T14:00:00Z') },
    ]);
    const simplePalette = await service.recentImages('projet-1', { canDownload: false, simplePalette: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(simplePalette.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Prompt détaillé » : seul le brief d'au moins 80 caractères est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Logo simple' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: '  Affiche premium pour un restaurant de Conakry, lumière chaude, plats guinéens fumants, typographie nette  ' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 42 }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const detailedPrompt = await service.recentImages('projet-1', { canDownload: false, detailedPrompt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(detailedPrompt.map((lot) => lot.id)).toEqual(['job-2']);
    // « Prompt concis » : seul le brief non vide de moins de 80 caractères est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: '  Logo simple  ' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: 'Affiche premium pour un restaurant de Conakry, lumière chaude, plats guinéens fumants, typographie nette' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: '   ' }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const concisePrompt = await service.recentImages('projet-1', { canDownload: false, concisePrompt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(concisePrompt.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans prompt » : seuls les lots sans description exploitable
    // (vide ou non textuelle) sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Logo simple' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: '   ' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 42 }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withoutPrompt = await service.recentImages('projet-1', { canDownload: false, withoutPrompt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutPrompt.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Avec prompt » : seul le lot à description non vide est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { prompt: 'Logo simple' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { prompt: '   ' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: { prompt: 42 }, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withPrompt = await service.recentImages('projet-1', { canDownload: false, withPrompt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withPrompt.map((lot) => lot.id)).toEqual(['job-1']);
    // « Avec format » : seuls les formats connus sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { aspect: 'portrait' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { aspect: 'panoramique' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withAspect = await service.recentImages('projet-1', { canDownload: false, withAspect: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withAspect.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans format » : seuls les formats absents ou inconnus sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: { aspect: 'portrait' }, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: { aspect: 'panoramique' }, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withoutAspect = await service.recentImages('projet-1', { canDownload: false, withoutAspect: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutAspect.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Avec dimensions » : seule l'image aux dimensions valides est retenue.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a', width: 1024, height: 768 }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b', width: 0, height: 768 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withDimensions = await service.recentImages('projet-1', { canDownload: false, withDimensions: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withDimensions.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans dimensions » : seuls les lots sans taille réelle valide sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a', width: 1024, height: 768 }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b', width: 0, height: 768 }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withoutDimensions = await service.recentImages('projet-1', { canDownload: false, withoutDimensions: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutDimensions.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Avec durée » : seuls les lots à durée réelle valide sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z'), startedAt: new Date('2026-12-19T17:00:00Z'), finishedAt: new Date('2026-12-19T17:00:05Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z'), startedAt: null, finishedAt: null },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z'), startedAt: new Date('2026-12-19T15:00:10Z'), finishedAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withDuration = await service.recentImages('projet-1', { canDownload: false, withDuration: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withDuration.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans durée » : seuls les lots sans durée réelle valide sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z'), startedAt: new Date('2026-12-19T17:00:00Z'), finishedAt: new Date('2026-12-19T17:00:05Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z'), startedAt: null, finishedAt: null },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z'), startedAt: new Date('2026-12-19T15:00:10Z'), finishedAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withoutDuration = await service.recentImages('projet-1', { canDownload: false, withoutDuration: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutDuration.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Origine connue » : seuls les fournisseurs identifiés sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'cloudflare-flux', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: null, createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'inconnu', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withProvider = await service.recentImages('projet-1', { canDownload: false, withProvider: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withProvider.map((lot) => lot.id)).toEqual(['job-1']);
    // « Origine inconnue » : seuls les fournisseurs absents/inconnus sont retenus.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'cloudflare-flux', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: null, createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'inconnu', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const withoutProvider = await service.recentImages('projet-1', { canDownload: false, withoutProvider: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutProvider.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Avec poids » : seul le lot dont une image a une taille fichier
    // réelle valide est retenu (0 octet et asset absent écartés).
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    assetFindMany.mockResolvedValueOnce([
      { id: 'a', tags: ['project:projet-1'], sizeBytes: 245_760 },
      { id: 'b', tags: ['project:projet-1'], sizeBytes: 0 },
    ]);
    const withSize = await service.recentImages('projet-1', { canDownload: false, withSize: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withSize.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans poids » : seuls les lots sans taille fichier réelle valide
    // sont retenus (0 octet et asset absent), le lot pesé est écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    assetFindMany.mockResolvedValueOnce([
      { id: 'a', tags: ['project:projet-1'], sizeBytes: 245_760 },
      { id: 'b', tags: ['project:projet-1'], sizeBytes: 0 },
    ]);
    const withoutSize = await service.recentImages('projet-1', { canDownload: false, withoutSize: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutSize.map((lot) => lot.id)).toEqual(['job-2', 'job-3']);
    // « Date de fin connue » : seul le lot horodaté est retenu, même
    // sans début (durée inconnue) ; fin absente écartée.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: null, finishedAt: new Date('2026-12-19T17:01:00Z'), createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const withFinishedAt = await service.recentImages('projet-1', { canDownload: false, withFinishedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withFinishedAt.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans date de fin » : seul le lot sans horodatage de fin est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: null, finishedAt: new Date('2026-12-19T17:01:00Z'), createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const withoutFinishedAt = await service.recentImages('projet-1', { canDownload: false, withoutFinishedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutFinishedAt.map((lot) => lot.id)).toEqual(['job-2']);
    // « Date de début connue » : seul le lot horodaté au début est
    // retenu, même sans fin ; début absent écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: new Date('2026-12-19T17:00:00Z'), finishedAt: null, createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: new Date('2026-12-19T16:01:00Z'), createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const withStartedAt = await service.recentImages('projet-1', { canDownload: false, withStartedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withStartedAt.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans date de début » : seul le lot sans début est retenu,
    // même avec une fin datée ; début daté écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: new Date('2026-12-19T17:00:00Z'), finishedAt: null, createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: new Date('2026-12-19T16:01:00Z'), createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const withoutStartedAt = await service.recentImages('projet-1', { canDownload: false, withoutStartedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutStartedAt.map((lot) => lot.id)).toEqual(['job-2']);
    // « Date de création connue » : seul le lot daté est retenu,
    // création absente écartée.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: null },
    ]);
    const withCreatedAt = await service.recentImages('projet-1', { canDownload: false, withCreatedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withCreatedAt.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans date de création » : seul le lot sans horodatage est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', startedAt: null, finishedAt: null, createdAt: null },
    ]);
    const withoutCreatedAt = await service.recentImages('projet-1', { canDownload: false, withoutCreatedAt: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutCreatedAt.map((lot) => lot.id)).toEqual(['job-2']);
    // « Coût connu » : seul le lot au coût entier borné est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', costCredits: 3, startedAt: null, finishedAt: null, createdAt: new Date() },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', costCredits: 99999, startedAt: null, finishedAt: null, createdAt: new Date() },
    ]);
    const withCost = await service.recentImages('projet-1', { canDownload: false, withCost: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withCost.map((lot) => lot.id)).toEqual(['job-1']);
    // « Coût inconnu » : seul le lot au coût incohérent est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', costCredits: 3, startedAt: null, finishedAt: null, createdAt: new Date() },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', costCredits: 99999, startedAt: null, finishedAt: null, createdAt: new Date() },
    ]);
    const withoutCost = await service.recentImages('projet-1', { canDownload: false, withoutCost: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutCost.map((lot) => lot.id)).toEqual(['job-2']);
    // « Dates incohérentes » : seul le lot fini avant son début est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', costCredits: 3, startedAt: new Date('2026-12-20T10:00:00Z'), finishedAt: new Date('2026-12-20T10:01:00Z'), createdAt: new Date() },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', costCredits: 3, startedAt: new Date('2026-12-20T10:01:00Z'), finishedAt: new Date('2026-12-20T10:00:00Z'), createdAt: new Date() },
    ]);
    const incoherentDates = await service.recentImages('projet-1', { canDownload: false, incoherentDates: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(incoherentDates.map((lot) => lot.id)).toEqual(['job-2']);
    // « Dates cohérentes » : seul le lot fini après son début est retenu.
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', costCredits: 3, startedAt: new Date('2026-12-20T10:00:00Z'), finishedAt: new Date('2026-12-20T10:01:00Z'), createdAt: new Date() },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', costCredits: 3, startedAt: new Date('2026-12-20T10:01:00Z'), finishedAt: new Date('2026-12-20T10:00:00Z'), createdAt: new Date() },
    ]);
    const coherentDates = await service.recentImages('projet-1', { canDownload: false, coherentDates: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(coherentDates.map((lot) => lot.id)).toEqual(['job-1']);
    // « Type de fichier connu » : seul le lot PNG identifié est retenu
    // (type inconnu et asset absent écartés).
    findMany.mockResolvedValueOnce([
      { id: 'job-1', input: {}, result: { images: [{ assetId: 'a' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-2', input: {}, result: { images: [{ assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
      { id: 'job-3', input: {}, result: { images: [{ assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    assetFindMany.mockResolvedValueOnce([
      { id: 'a', tags: ['project:projet-1'], mimeType: 'image/png' },
      { id: 'b', tags: ['project:projet-1'], mimeType: 'text/html' },
    ]);
    const withMimeType = await service.recentImages('projet-1', { canDownload: false, withMimeType: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withMimeType.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans palette » : seul le lot sans 2 couleurs valides (job-2) est retenu.
    const withoutPalette = await service.recentImages('projet-1', { canDownload: false, withoutPalette: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutPalette.map((lot) => lot.id)).toEqual(['job-2']);
    // « Avec style » : seul le lot au style précis connu (wax, job-1) est
    // retenu ; le style inconnu de job-2 vaut automatique, donc écarté.
    const withStyle = await service.recentImages('projet-1', { canDownload: false, withStyle: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withStyle.map((lot) => lot.id)).toEqual(['job-1']);
    // « Sans style » : seul le lot au style inconnu (job-2, automatique)
    // est retenu ; le style précis wax de job-1 est écarté.
    const withoutStyle = await service.recentImages('projet-1', { canDownload: false, withoutStyle: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(withoutStyle.map((lot) => lot.id)).toEqual(['job-2']);
    // « Plusieurs variantes » : seul le lot avec au moins deux images
    // réelles est retenu ; une image unique ou un assetId vide ne suffit pas.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Unique' }, result: { images: [{ assetId: 'b' }, { assetId: '' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Variantes' }, result: { images: [{ assetId: 'a' }, { assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const multipleImages = await service.recentImages('projet-1', { canDownload: false, multipleImages: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(multipleImages.map((lot) => lot.id)).toEqual(['job-1']);
    // « Image unique » : seul le lot avec exactement une image réelle
    // est retenu ; variantes et assetId vide sont écartés.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Variantes' }, result: { images: [{ assetId: 'b' }, { assetId: 'c' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Unique' }, result: { images: [{ assetId: 'a' }, { assetId: '' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const singleImage = await service.recentImages('projet-1', { canDownload: false, singleImage: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(singleImage.map((lot) => lot.id)).toEqual(['job-1']);
    // « Toutes favorites » : seul le lot dont chaque image réelle est
    // étoilée (a) est retenu ; le lot partiellement étoilé est écarté.
    findMany.mockResolvedValueOnce([
      { id: 'job-2', input: { prompt: 'Partiel' }, result: { images: [{ assetId: 'a' }, { assetId: 'b' }] }, provider: 'mock', createdAt: new Date('2026-12-19T17:00:00Z') },
      { id: 'job-1', input: { prompt: 'Tout retenu' }, result: { images: [{ assetId: 'a' }, { assetId: '' }] }, provider: 'mock', createdAt: new Date('2026-12-19T16:00:00Z') },
    ]);
    const allFavorites = await service.recentImages('projet-1', { canDownload: false, allFavorites: true });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 100 }));
    expect(allFavorites.map((lot) => lot.id)).toEqual(['job-1']);
    // Filtre par coût : gratuit = 0 crédit, payé = crédits > 0.
    await service.recentImages('projet-1', { canDownload: false, cost: 'free' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ costCredits: 0 }) }),
    );
    await service.recentImages('projet-1', { canDownload: false, cost: 'paid' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ costCredits: { gt: 0 } }) }),
    );
    await service.recentImages('projet-1', { canDownload: false, style: 'wax', aspect: 'portrait' });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: [
            { input: { path: ['style'], equals: 'wax' } },
            { input: { path: ['aspect'], equals: 'portrait' } },
          ],
        }),
      }),
    );
  });
});

describe('JobsService.recentPrompts', () => {
  it('déduplique les idées (casse/accents ignorés), compte les relances, assainit style et format', async () => {
    const findMany = jest.fn().mockResolvedValue([
      { input: { prompt: 'Affiche concert wax', style: 'wax', aspect: 'portrait', palette: ['#e4572e', '#f2a541'] }, createdAt: new Date('2026-12-19T18:00:00Z') },
      { input: { prompt: 'Menu restaurant', style: 'inconnu', aspect: 'diagonal' }, createdAt: new Date('2026-12-19T17:00:00Z') },
      { input: { prompt: 'affiche Concert wax', style: 'auto', aspect: 'square' }, createdAt: new Date('2026-12-19T16:00:00Z') },
      { input: { prompt: '  ' }, createdAt: new Date('2026-12-19T15:00:00Z') },
    ]);
    const service = new JobsService(
      { generationJob: { findMany } } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
      { get: () => true } as never, {} as never, {} as never,
    );
    const ideas = await service.recentPrompts('projet-1');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ projectId: 'projet-1', status: JobStatus.SUCCEEDED }),
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
    expect(ideas).toEqual([
      { prompt: 'Affiche concert wax', style: 'wax', aspect: 'portrait', palette: ['#e4572e', '#f2a541'], lastUsedAt: '2026-12-19T18:00:00.000Z', count: 2 },
      { prompt: 'Menu restaurant', style: 'auto', aspect: 'square', palette: [], lastUsedAt: '2026-12-19T17:00:00.000Z', count: 1 },
    ]);
    // Limite demandée respectée, bornée à 12.
    expect(await service.recentPrompts('projet-1', { limit: 1 })).toHaveLength(1);
    expect(await service.recentPrompts('projet-1', { limit: 999 })).toHaveLength(2);
  });
});

describe('JobsService.get — téléchargement des images générées', () => {
  it('signe une URL d’affichage et une URL de téléchargement par image existante', async () => {
    const signedUrl = jest.fn(async (key: string, options?: { inline?: boolean; fileName?: string }) =>
      options?.inline ? `https://files.example/inline/${key}` : `https://files.example/attachment/${key}?name=${options?.fileName}`,
    );
    const service = new JobsService(
      {
        generationJob: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'job-1',
            result: {
              images: [
                { assetId: 'a1', storageKey: 'k/image-1.png', width: 10, height: 10 },
                { assetId: 'a2', storageKey: 'k/image-2.png', width: 10, height: 10 },
              ],
            },
          }),
        },
        asset: {
          findUnique: jest
            .fn()
            .mockResolvedValueOnce({ name: 'image-1.png', tags: ['favorite'], sizeBytes: 245_760, mimeType: 'image/jpeg' })
            .mockResolvedValueOnce(null),
        },
      } as never,
      {} as never, {} as never, {} as never,
      { signedUrl } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    const job = await service.get('job-1');
    const result = job.result as { images: unknown[]; expired: boolean };
    expect(result.images).toEqual([
      { assetId: 'a1', url: 'https://files.example/inline/k/image-1.png', downloadUrl: 'https://files.example/attachment/k/image-1.png?name=marka-image-1.png', width: 10, height: 10, favorite: true, title: null, sizeBytes: 245_760, mimeType: 'image/jpeg' },
    ]);
    expect(result.expired).toBe(true);
  });

  it('ne signe aucun lien pour un lecteur sans droit de téléchargement', async () => {
    const signedUrl = jest.fn();
    const service = new JobsService(
      {
        generationJob: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'job-1',
            result: { images: [{ assetId: 'a1', storageKey: 'k/image-1.png', width: 1, height: 1 }] },
          }),
        },
        asset: { findUnique: jest.fn() },
      } as never,
      {} as never, {} as never, {} as never,
      { signedUrl } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    const job = await service.get('job-1', { canDownload: false });
    expect((job.result as { images: unknown[] }).images).toEqual([]);
    expect(signedUrl).not.toHaveBeenCalled();
  });
});

describe('JobsService.imageContent — octets via API authentifiée (anti feuille blanche)', () => {
  const asset = {
    kind: 'GENERATED',
    name: 'image-1.png',
    storageKey: 'studio-images/ws-1/projet-1/job-1/image-1.png',
    mimeType: 'image/png',
    tags: ['project:projet-1', 'job:job-1'],
  };
  const make = (
    found: unknown,
    get = jest.fn().mockResolvedValue(Buffer.from('png-bytes')),
    job: unknown = { projectId: 'projet-1', input: { prompt: 'Affiche concert à Conakry !' } },
  ) =>
    new JobsService(
      {
        asset: { findUnique: jest.fn().mockResolvedValue(found) },
        generationJob: { findUnique: jest.fn().mockResolvedValue(job) },
      } as never,
      {} as never, {} as never, {} as never,
      { get } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );

  it('sert les octets de l’image du projet, sans URL cliente', async () => {
    const get = jest.fn().mockResolvedValue(Buffer.from('png-bytes'));
    const out = await make(asset, get).imageContent('projet-1', 'a1', { canDownload: true });
    expect(out.data.toString()).toBe('png-bytes');
    expect(out.contentType).toBe('image/png');
    expect(get).toHaveBeenCalledWith(asset.storageKey, 33_554_432);
    // Nom parlant dérivé de l'idée, assaini (accents, ponctuation retirés).
    expect(out.name).toBe('marka-affiche-concert-a-conakry-1.png');
  });

  it('nom de repli sûr si le lot est absent, d’un autre projet ou illisible', async () => {
    const get = jest.fn().mockResolvedValue(Buffer.from('png-bytes'));
    await expect(make(asset, get, null).imageContent('projet-1', 'a1', { canDownload: true })).resolves.toMatchObject({
      name: 'marka-image-1.png',
    });
    await expect(
      make(asset, get, { projectId: 'autre-projet', input: { prompt: 'Secret' } }).imageContent('projet-1', 'a1', {
        canDownload: true,
      }),
    ).resolves.toMatchObject({ name: 'marka-image-1.png' });
    await expect(
      make(asset, get, { projectId: 'projet-1', input: { prompt: '!!!' } }).imageContent('projet-1', 'a1', {
        canDownload: true,
      }),
    ).resolves.toMatchObject({ name: 'marka-image-1.png' });
  });

  it('ne sert ni fichier vide ni type arbitraire venu de la base', async () => {
    const empty = jest.fn().mockResolvedValue(Buffer.alloc(0));
    await expect(make(asset, empty).imageContent('projet-1', 'a1', { canDownload: true })).rejects.toThrow(
      'Image introuvable',
    );
    const out = await make({ ...asset, mimeType: 'text/html' }).imageContent('projet-1', 'a1', {
      canDownload: true,
    });
    expect(out.contentType).toBe('image/png');
    expect(out.name).toMatch(/\.png$/);
  });

  it('refuse sans droit de téléchargement, sans lire le stockage', async () => {
    const get = jest.fn();
    await expect(make(asset, get).imageContent('projet-1', 'a1', { canDownload: false })).rejects.toThrow();
    expect(get).not.toHaveBeenCalled();
  });

  it('404 sans détail pour un asset d’un autre projet ou inexistant', async () => {
    await expect(make(asset).imageContent('autre-projet', 'a1', { canDownload: true })).rejects.toThrow('Image introuvable');
    await expect(make(null).imageContent('projet-1', 'a1', { canDownload: true })).rejects.toThrow('Image introuvable');
    await expect(
      make({ ...asset, storageKey: 'kits/ws-1/charte.pdf' }).imageContent('projet-1', 'a1', { canDownload: true }),
    ).rejects.toThrow('Image introuvable');
  });
});

describe('JobsService.deleteImage — suppression d’une image générée', () => {
  const asset = {
    kind: 'GENERATED',
    name: 'image-1.png',
    storageKey: 'studio-images/ws-1/projet-1/job-1/image-1.png',
    mimeType: 'image/png',
    tags: ['project:projet-1', 'job:job-1'],
  };
  const make = (found: unknown, del = jest.fn().mockResolvedValue(undefined)) => {
    const assetDelete = jest.fn().mockResolvedValue({});
    const service = new JobsService(
      { asset: { findUnique: jest.fn().mockResolvedValue(found), delete: assetDelete } } as never,
      {} as never, {} as never, {} as never,
      { delete: del } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    return { service, assetDelete };
  };

  it('supprime l’asset puis l’objet de stockage de l’image du projet', async () => {
    const del = jest.fn().mockResolvedValue(undefined);
    const { service, assetDelete } = make(asset, del);
    await expect(service.deleteImage('projet-1', 'a1')).resolves.toEqual({ id: 'a1', deleted: true });
    expect(assetDelete).toHaveBeenCalledWith({ where: { id: 'a1' } });
    expect(del).toHaveBeenCalledWith(asset.storageKey);
  });

  it('404 sans rien supprimer pour un autre projet ou un asset inexistant', async () => {
    const del = jest.fn();
    const other = make(asset, del);
    await expect(other.service.deleteImage('autre-projet', 'a1')).rejects.toThrow('Image introuvable');
    expect(other.assetDelete).not.toHaveBeenCalled();
    const missing = make(null, del);
    await expect(missing.service.deleteImage('projet-1', 'a1')).rejects.toThrow('Image introuvable');
    expect(del).not.toHaveBeenCalled();
  });

  it('un échec du stockage ne ressuscite pas l’image déjà retirée', async () => {
    const del = jest.fn().mockRejectedValue(new Error('stockage injoignable'));
    const { service, assetDelete } = make(asset, del);
    await expect(service.deleteImage('projet-1', 'a1')).resolves.toEqual({ id: 'a1', deleted: true });
    expect(assetDelete).toHaveBeenCalled();
  });
});

describe('JobsService.setFavorite — étoile persistée sur une image générée', () => {
  const asset = {
    kind: 'GENERATED',
    name: 'image-1.png',
    storageKey: 'studio-images/ws-1/projet-1/job-1/image-1.png',
    mimeType: 'image/png',
    tags: ['project:projet-1', 'job:job-1'],
  };
  const make = (found: unknown) => {
    const update = jest.fn().mockResolvedValue({});
    const service = new JobsService(
      { asset: { findUnique: jest.fn().mockResolvedValue(found), update } } as never,
      {} as never, {} as never, {} as never, {} as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    return { service, update };
  };

  it('ajoute puis retire l’étiquette favorite, sans toucher aux autres', async () => {
    const on = make(asset);
    await expect(on.service.setFavorite('projet-1', 'a1', true)).resolves.toEqual({ id: 'a1', favorite: true });
    expect(on.update).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: { tags: ['project:projet-1', 'job:job-1', 'favorite'] },
    });
    const off = make({ ...asset, tags: [...asset.tags, 'favorite'] });
    await expect(off.service.setFavorite('projet-1', 'a1', false)).resolves.toEqual({ id: 'a1', favorite: false });
    expect(off.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { tags: asset.tags } });
  });

  it('idempotent et 404 sans écriture pour un autre projet', async () => {
    const already = make({ ...asset, tags: [...asset.tags, 'favorite'] });
    await already.service.setFavorite('projet-1', 'a1', true);
    expect(already.update).not.toHaveBeenCalled();
    const other = make(asset);
    await expect(other.service.setFavorite('autre-projet', 'a1', true)).rejects.toThrow('Image introuvable');
    expect(other.update).not.toHaveBeenCalled();
  });
});

describe('JobsService.setTitle — titre personnalisé d’une image générée', () => {
  const asset = {
    kind: 'GENERATED',
    name: 'image-1.png',
    storageKey: 'studio-images/ws-1/projet-1/job-1/image-1.png',
    mimeType: 'image/png',
    tags: ['project:projet-1', 'job:job-1', 'favorite'],
  };
  const make = (found: unknown) => {
    const update = jest.fn().mockResolvedValue({});
    const service = new JobsService(
      { asset: { findUnique: jest.fn().mockResolvedValue(found), update } } as never,
      {} as never, {} as never, {} as never, {} as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    return { service, update };
  };

  it('pose, remplace puis retire l’étiquette titre, sans toucher aux autres', async () => {
    const on = make(asset);
    await expect(on.service.setTitle('projet-1', 'a1', 'Affiche finale')).resolves.toEqual({
      id: 'a1',
      title: 'Affiche finale',
    });
    expect(on.update).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: { tags: [...asset.tags, 'titled', 'title:Affiche%20finale'] },
    });
    const replace = make({ ...asset, tags: [...asset.tags, 'title:Ancien'] });
    await replace.service.setTitle('projet-1', 'a1', 'Nouveau');
    expect(replace.update).toHaveBeenCalledWith({
      where: { id: 'a1' },
      data: { tags: [...asset.tags, 'titled', 'title:Nouveau'] },
    });
    const off = make({ ...asset, tags: [...asset.tags, 'titled', 'title:Ancien'] });
    await expect(off.service.setTitle('projet-1', 'a1', null)).resolves.toEqual({
      id: 'a1',
      title: null,
    });
    expect(off.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { tags: asset.tags } });
  });

  it('404 sans écriture pour un autre projet', async () => {
    const other = make(asset);
    await expect(other.service.setTitle('autre-projet', 'a1', 'Titre')).rejects.toThrow(
      'Image introuvable',
    );
    expect(other.update).not.toHaveBeenCalled();
  });
});

describe('JobsService.imageDetail — aperçu plein écran, URL fraîche et métadonnées assainies', () => {
  const asset = {
    kind: 'GENERATED',
    name: 'image-2.png',
    storageKey: 'studio-images/ws-1/projet-1/job-1/image-2.png',
    mimeType: 'image/png',
    tags: ['project:projet-1', 'job:job-1', 'favorite', 'title:Affiche%20finale'],
    sizeBytes: 245_760,
    createdAt: new Date('2026-12-19T18:00:00Z'),
  };
  const job = {
    projectId: 'projet-1',
    input: {
      prompt: 'Affiche concert à Conakry',
      style: 'wax',
      aspect: 'portrait',
      palette: ['#0f6b5c', '#f2b705', 'rouge'],
      secret: 'ne doit pas sortir',
    },
    result: { images: [{ assetId: 'a1', width: 1024, height: 1536 }] },
    provider: 'cloudflare-flux',
    createdAt: new Date('2026-12-19T17:59:00Z'),
    costCredits: 0,
    startedAt: new Date('2026-12-19T17:59:05Z'),
    finishedAt: new Date('2026-12-19T17:59:17Z'),
  };
  const make = (found: unknown, foundJob: unknown = job) => {
    const signedUrl = jest.fn().mockResolvedValue('https://signe.example/image');
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ id: 'a0-plus-ancienne' })
      .mockResolvedValueOnce({ id: 'a2-plus-recente' });
    const count = jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(5);
    const findMany = jest.fn().mockResolvedValue([
      { id: 'a0', storageKey: 'studio-images/ws-1/projet-1/job-1/image-1.png', tags: ['project:projet-1', 'job:job-1'] },
      { id: 'a1', storageKey: 'studio-images/ws-1/projet-1/job-1/image-2.png', tags: ['project:projet-1', 'job:job-1', 'favorite'] },
    ]);
    const service = new JobsService(
      {
        asset: { findUnique: jest.fn().mockResolvedValue(found), findFirst, findMany, count },
        generationJob: { findUnique: jest.fn().mockResolvedValue(foundJob) },
      } as never,
      {} as never, {} as never, {} as never,
      { signedUrl } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    return { service, signedUrl, findFirst, findMany, count };
  };

  it('renvoie URL fraîche et métadonnées du lot, rien d’autre de l’input', async () => {
    const { service, signedUrl, findFirst, findMany } = make(asset);
    const out = await service.imageDetail('projet-1', 'a1', { canDownload: true });
    expect(out).toMatchObject({
      id: 'a1',
      url: 'https://signe.example/image',
      prompt: 'Affiche concert à Conakry',
      style: 'wax',
      aspect: 'portrait',
      palette: ['#0f6b5c', '#f2b705'],
      provider: 'cloudflare-flux',
      favorite: true,
      title: 'Affiche finale',
      width: 1024,
      height: 1536,
      sizeBytes: 245_760,
      mimeType: 'image/png',
      olderAssetId: 'a0-plus-ancienne',
      newerAssetId: 'a2-plus-recente',
      position: 3,
      total: 5,
      costCredits: 0,
      durationMs: 12_000,
      batch: [
        { id: 'a0', url: 'https://signe.example/image', favorite: false },
        { id: 'a1', url: 'https://signe.example/image', favorite: true },
      ],
    });
    // Les sœurs du lot sont cherchées dans le même projet et le même lot.
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tags: { hasEvery: ['project:projet-1', 'job:job-1'] },
        }),
        take: 8,
      }),
    );
    // Les voisines sont cherchées dans le même projet seulement.
    for (const call of findFirst.mock.calls) {
      expect(call[0].where.tags).toEqual({ has: 'project:projet-1' });
      expect(call[0].where.storageKey.contains).toBe('/projet-1/');
    }
    expect(JSON.stringify(out)).not.toContain('ne doit pas sortir');
    expect(signedUrl).toHaveBeenCalledTimes(4); // image + téléchargement + 2 miniatures du lot
  });

  it('lot d’un autre projet ou valeurs inconnues : replis sûrs, aucune fuite', async () => {
    const other = make(asset, { ...job, projectId: 'autre-projet' });
    const out = await other.service.imageDetail('projet-1', 'a1', { canDownload: true });
    expect(out.prompt).toBe('');
    expect(out.style).toBe('auto');
    expect(out.aspect).toBe('square');
    expect(out.provider).toBeNull();
    expect(out.width).toBeNull();
    expect(out.batch).toEqual([]);
    expect(out.costCredits).toBeNull();
    expect(out.durationMs).toBeNull();
    const weird = make(
      { ...asset, sizeBytes: -5, mimeType: 'text/html' },
      { ...job, input: { prompt: 42, style: 'inconnu', aspect: 'rond', palette: ['#fff'] }, provider: 'autre', costCredits: -3, startedAt: new Date('2026-12-19T18:00:00Z'), finishedAt: new Date('2026-12-19T17:00:00Z'), result: { images: [{ assetId: 'a1', width: 99999, height: 0 }] } },
    );
    const out2 = await weird.service.imageDetail('projet-1', 'a1', { canDownload: true });
    expect(out2).toMatchObject({ prompt: '', style: 'auto', aspect: 'square', palette: [], provider: null, width: null, height: null, sizeBytes: null, mimeType: null, costCredits: null, durationMs: null });
  });

  it('refuse sans droit de téléchargement et 404 hors projet, sans signer d’URL', async () => {
    const denied = make(asset);
    await expect(denied.service.imageDetail('projet-1', 'a1', { canDownload: false })).rejects.toThrow();
    expect(denied.signedUrl).not.toHaveBeenCalled();
    const other = make(asset);
    await expect(other.service.imageDetail('autre-projet', 'a1', { canDownload: true })).rejects.toThrow('Image introuvable');
    expect(other.signedUrl).not.toHaveBeenCalled();
  });
});

describe('JobsService.imageStats — compteurs réels du projet', () => {
  it('compte générations réussies, images présentes et favoris, bornés au projet', async () => {
    const jobCount = jest
      .fn()
      .mockResolvedValueOnce(7)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(1)
      // Semaine précédente, pour la tendance d'activité.
      .mockResolvedValueOnce(4)
      // Activité des 7 derniers jours, du plus ancien à aujourd'hui.
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(3);
    const lastAt = new Date('2026-12-19T22:00:00.000Z');
    const jobAggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { costCredits: 8 } })
      .mockResolvedValueOnce({
        _max: { createdAt: lastAt },
        _min: { createdAt: new Date('2026-12-01T09:30:00.000Z') },
      });
    const assetCount = jest.fn().mockResolvedValueOnce(26).mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    const assetAggregate = jest.fn().mockResolvedValue({ _sum: { sizeBytes: 6_291_456 } });
    const jobFindMany = jest
      .fn()
      .mockResolvedValueOnce([
        { startedAt: new Date('2026-12-19T22:00:00.000Z'), finishedAt: new Date('2026-12-19T22:00:10.000Z') },
        { startedAt: new Date('2026-12-19T21:00:00.000Z'), finishedAt: new Date('2026-12-19T21:00:20.000Z') },
        // Durée incohérente (fin avant début) : exclue de la moyenne.
        { startedAt: new Date('2026-12-19T20:00:10.000Z'), finishedAt: new Date('2026-12-19T20:00:00.000Z') },
      ])
      .mockResolvedValueOnce([
        { input: { style: 'wax', aspect: 'portrait', palette: ['#0F6B5C', '#F2B705'] } },
        { input: { style: 'auto', aspect: 'portrait', palette: ['#e4572e', '#f2a541'] } },
        { input: { style: 'bogolan', aspect: 'landscape', palette: ['#ffffff'] } },
        { input: { style: 'wax', aspect: 'portrait', palette: ['#0f6b5c', '#f2b705', 'rouge'] } },
        { input: { style: 'inconnu', aspect: 'inconnu', palette: 'pas-une-palette' } },
        { input: null },
      ]);
    const service = new JobsService(
      { generationJob: { count: jobCount, aggregate: jobAggregate, findMany: jobFindMany }, asset: { count: assetCount, aggregate: assetAggregate } } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
      { get: () => true } as never, {} as never, {} as never,
    );
    await expect(service.imageStats('projet-1')).resolves.toEqual({
      generations: 7,
      freeGenerations: 5,
      paidGenerations: 2,
      creditsSpent: 8,
      generationsToday: 3,
      aiGenerations: 4,
      demoGenerations: 3,
      failedGenerations: 1,
      successRatePercent: 88,
      lastGenerationAt: '2026-12-19T22:00:00.000Z',
      firstGenerationAt: '2026-12-01T09:30:00.000Z',
      images: 26,
      favorites: 3,
      // 3 favoris sur 26 images présentes : 12 % arrondi.
      favoriteRatePercent: 12,
      titled: 2,
      storageBytes: 6_291_456,
      averageDurationMs: 15_000,
      topStyle: { style: 'wax', count: 2 },
      topAspect: { aspect: 'portrait', count: 3 },
      topPalette: { colors: ['#0f6b5c', '#f2b705'], count: 2 },
      // 7 générations sur 7 jours contre 4 la semaine précédente : +75 %.
      activityTrend: { last7Days: 7, previous7Days: 4, changePercent: 75 },
      // 4 jours actifs sur 7 ; meilleur jour = aujourd'hui (3 générations) ;
      // série en cours = hier + aujourd'hui (2 jours d'affilée).
      activitySummary: {
        activeDays: 4,
        bestDay: { date: new Date().toISOString().slice(0, 10), count: 3 },
        currentStreak: 2,
      },
      activityLast7Days: Array.from({ length: 7 }, (_, i) => {
        const day = new Date();
        day.setUTCHours(0, 0, 0, 0);
        day.setUTCDate(day.getUTCDate() - (6 - i));
        return { date: day.toISOString().slice(0, 10), count: [0, 1, 0, 2, 0, 1, 3][i] };
      }),
    });
    // Chaque jour est compté dans ses bornes UTC, borné au projet.
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    expect(jobCount).toHaveBeenNthCalledWith(15, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        createdAt: { gte: todayStart, lt: new Date(todayStart.getTime() + 86_400_000) },
      },
    });
    // La semaine précédente est bornée juste avant la fenêtre des 7 jours.
    const weekStart = new Date(todayStart);
    weekStart.setUTCDate(weekStart.getUTCDate() - 6);
    expect(jobCount).toHaveBeenNthCalledWith(8, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        createdAt: { gte: new Date(weekStart.getTime() - 7 * 86_400_000), lt: weekStart },
      },
    });
    expect(jobFindMany).toHaveBeenNthCalledWith(1, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        startedAt: { not: null },
        finishedAt: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { startedAt: true, finishedAt: true },
    });
    expect(jobFindMany).toHaveBeenNthCalledWith(2, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.SUCCEEDED },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { input: true },
    });
    expect(jobCount).toHaveBeenNthCalledWith(1, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.SUCCEEDED },
    });
    expect(jobCount).toHaveBeenNthCalledWith(2, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.SUCCEEDED, costCredits: 0 },
    });
    expect(jobCount).toHaveBeenNthCalledWith(3, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        costCredits: { gt: 0 },
      },
    });
    expect(jobCount).toHaveBeenNthCalledWith(4, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        createdAt: { gte: expect.any(Date) },
      },
    });
    expect(jobCount).toHaveBeenNthCalledWith(5, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        provider: 'cloudflare-flux',
      },
    });
    expect(jobCount).toHaveBeenNthCalledWith(6, {
      where: {
        projectId: 'projet-1',
        kind: 'STUDIO_IMAGES',
        status: JobStatus.SUCCEEDED,
        provider: 'mock',
      },
    });
    expect(jobCount).toHaveBeenNthCalledWith(7, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.FAILED },
    });
    expect(jobAggregate).toHaveBeenNthCalledWith(1, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.SUCCEEDED },
      _sum: { costCredits: true },
    });
    expect(jobAggregate).toHaveBeenNthCalledWith(2, {
      where: { projectId: 'projet-1', kind: 'STUDIO_IMAGES', status: JobStatus.SUCCEEDED },
      _max: { createdAt: true },
      _min: { createdAt: true },
    });
    expect(assetCount).toHaveBeenNthCalledWith(1, {
      where: { kind: 'GENERATED', tags: { has: 'project:projet-1' } },
    });
    expect(assetCount).toHaveBeenNthCalledWith(2, {
      where: { kind: 'GENERATED', tags: { hasEvery: ['favorite', 'project:projet-1'] } },
    });
    expect(assetCount).toHaveBeenNthCalledWith(3, {
      where: { kind: 'GENERATED', tags: { hasEvery: ['titled', 'project:projet-1'] } },
    });
    expect(assetAggregate).toHaveBeenCalledWith({
      where: { kind: 'GENERATED', tags: { has: 'project:projet-1' } },
      _sum: { sizeBytes: true },
    });
  });
});

describe('JobsController — historique jamais mis en cache', () => {
  it('recent-images et recent-prompts portent Cache-Control private, no-store', () => {
    for (const handler of [JobsController.prototype.recentImages, JobsController.prototype.recentPrompts]) {
      const headers = Reflect.getMetadata('__headers__', handler) as { name: string; value: string }[];
      expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
    }
  });
});

describe('JobsService.exportImagesCsv — export borné et assaini', () => {
  it('une ligne par image présente, formule neutralisée, hors projet exclu', async () => {
    const jobFindMany = jest.fn().mockResolvedValue([
      {
        input: { prompt: '=SUM(A1:A2) "affiche"', style: 'wax', aspect: 'portrait' },
        result: { images: [{ assetId: 'a1' }, { assetId: 'a-hors-projet' }] },
        provider: 'cloudflare-flux',
        costCredits: 2,
        createdAt: new Date('2026-12-20T01:00:00.000Z'),
      },
    ]);
    const assetFindMany = jest.fn().mockResolvedValue([
      {
        id: 'a1',
        tags: ['project:projet-1', 'favorite', `title:${encodeURIComponent('Affiche finale')}`],
        mimeType: 'image/png',
        sizeBytes: 12345,
      },
    ]);
    const service = new JobsService(
      { generationJob: { findMany: jobFindMany }, asset: { findMany: assetFindMany } } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
      { get: () => true } as never, {} as never, {} as never,
    );
    const csv = await service.exportImagesCsv('projet-1');
    expect(csv.startsWith('\uFEFF"date";"idee"')).toBe(true);
    expect(csv).toContain(`"'=SUM(A1:A2) ""affiche"""`);
    expect(csv).toContain('"Affiche finale";"wax";"portrait";"cloudflare-flux";"2";"oui";"image/png";"12345"');
    expect(csv.trim().split('\r\n')).toHaveLength(2);
    expect(jobFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ projectId: 'projet-1' }), take: 200 }),
    );
    expect(assetFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tags: { hasEvery: ['project:projet-1'] } }),
      }),
    );
  });
});

describe('JobsService.get — résultat relu validé', () => {
  it('saute les entrées hors forme sans masquer les images valides', async () => {
    const service = new JobsService(
      {
        generationJob: {
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'job-1',
            result: {
              images: [
                null,
                { assetId: 42, storageKey: 'studio-images/a.png' },
                { assetId: 'a1', storageKey: 'studio-images/a.png', width: 99999, height: 1024 },
              ],
            },
          }),
        },
        asset: {
          findUnique: jest.fn().mockResolvedValue({
            name: 'image-1.png',
            tags: [],
            sizeBytes: 123,
            mimeType: 'image/png',
          }),
        },
      } as never,
      {} as never, {} as never, {} as never,
      { signedUrl: jest.fn().mockResolvedValue('https://exemple.test/a.png') } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );
    const job = await service.get('job-1');
    const result = job.result as { images: { assetId: string; width: number; height: number }[]; expired: boolean };
    expect(result.images).toHaveLength(1);
    expect(result.images[0]).toMatchObject({ assetId: 'a1', width: 0, height: 1024 });
    expect(result.expired).toBe(true);
  });
});
