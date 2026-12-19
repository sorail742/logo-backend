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
        input: { prompt: 'Affiche concert', style: 'wax' },
        result: { images: [{ assetId: 'a', storageKey: 'k', width: 1, height: 1 }] },
        provider: 'mock',
        createdAt: new Date('2026-12-19T16:00:00Z'),
      },
      { id: 'job-2', input: { style: 'inconnu' }, result: null, provider: null, createdAt: new Date() },
    ]);
    const service = new JobsService(
      { generationJob: { findMany } } as never,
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
    expect(lots[0]).toMatchObject({ id: 'job-1', prompt: 'Affiche concert', style: 'wax', images: [] });
    expect(lots[1].prompt).toBe('');
    expect(lots[1].style).toBe('auto');
    // « Voir plus » : la limite demandée est respectée mais bornée à 24 lots.
    await service.recentImages('projet-1', { canDownload: false, limit: 16 });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 16 }));
    await service.recentImages('projet-1', { canDownload: false, limit: 999 });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ take: 24 }));
  });
});

describe('JobsService.get — téléchargement des images générées', () => {
  it('signe une URL d’affichage et une URL de téléchargement par image existante', async () => {
    const signedUrl = jest.fn(async (key: string, options?: { inline?: boolean; fileName?: string }) =>
      options?.inline ? `inline:${key}` : `attachment:${key}:${options?.fileName}`,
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
            .mockResolvedValueOnce({ name: 'image-1.png', tags: ['favorite'] })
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
      { assetId: 'a1', url: 'inline:k/image-1.png', downloadUrl: 'attachment:k/image-1.png:marka-image-1.png', width: 10, height: 10, favorite: true },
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
  const make = (found: unknown, get = jest.fn().mockResolvedValue(Buffer.from('png-bytes'))) =>
    new JobsService(
      { asset: { findUnique: jest.fn().mockResolvedValue(found) } } as never,
      {} as never, {} as never, {} as never,
      { get } as never,
      {} as never, { get: () => true } as never, {} as never, {} as never,
    );

  it('sert les octets de l’image du projet, sans URL cliente', async () => {
    const get = jest.fn().mockResolvedValue(Buffer.from('png-bytes'));
    const out = await make(asset, get).imageContent('projet-1', 'a1', { canDownload: true });
    expect(out.data.toString()).toBe('png-bytes');
    expect(out.contentType).toBe('image/png');
    expect(get).toHaveBeenCalledWith(asset.storageKey);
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
