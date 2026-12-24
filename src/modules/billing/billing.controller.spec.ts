import { JobKind, JobStatus } from '@prisma/client';
import { BillingController } from './billing.controller';

/**
 * Le solde expose aussi les générations gratuites restantes du jour,
 * comptées comme le débit (0 crédit, non échouées, depuis minuit UTC),
 * pour que le front les affiche avant la génération.
 */
describe('BillingController.credits', () => {
  it('renvoie le reste gratuit du jour par type de génération', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { kind: JobKind.STUDIO_IMAGES, _count: { _all: 1 } },
      { kind: JobKind.NAMES, _count: { _all: 5 } },
    ]);
    const controller = new BillingController({
      workspace: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ creditBalance: 7, subscription: null }),
      },
      generationJob: { groupBy },
    } as never);

    const result = await controller.credits('ws-1');

    expect(result.balance).toBe(7);
    expect(result.freeToday.STUDIO_IMAGES).toEqual({ quota: 10, used: 1, remaining: 9 });
    // Jamais de reste négatif, même si le comptage dépasse le quota.
    expect(result.freeToday.NAMES).toEqual({ quota: 3, used: 5, remaining: 0 });
    expect(result.freeToday.LOGOS).toEqual({ quota: 1, used: 0, remaining: 1 });
    // Recharge au prochain minuit UTC : toujours dans les 24 prochaines heures.
    const resetsIn = Date.parse(result.freeResetsAt) - Date.now();
    expect(resetsIn).toBeGreaterThan(0);
    expect(resetsIn).toBeLessThanOrEqual(86_400_000);
    expect(result.freeResetsAt.endsWith('T00:00:00.000Z')).toBe(true);
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          costCredits: 0,
          status: { not: JobStatus.FAILED },
          project: { workspaceId: 'ws-1' },
        }),
      }),
    );
  });
});

describe('BillingController.plans', () => {
  it('ne sert que les offres actives, triées par prix, montants en chaîne', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'p1', code: 'FREE', name: 'Gratuit', priceGnf: 0n, interval: null,
        monthlyCredits: 0, maxMembers: 1, features: [], isActive: true,
      },
    ]);
    const controller = new BillingController({ plan: { findMany } } as never);
    const result = await controller.plans();
    expect(findMany).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { priceGnf: 'asc' },
    });
    expect(result).toEqual([
      expect.objectContaining({ code: 'FREE', priceGnf: '0', isActive: true }),
    ]);
  });

  it('cache 60 s en mémoire et répond 304 si l ETag correspond', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'p1', code: 'FREE', name: 'Gratuit', priceGnf: 0n, interval: null,
        monthlyCredits: 0, maxMembers: 1, features: [], isActive: true,
      },
    ]);
    const controller = new BillingController({ plan: { findMany } } as never);
    const headers: Record<string, string> = {};
    const res = {
      setHeader: (k: string, v: string) => { headers[k] = v; },
      status: jest.fn(),
    };
    await controller.plans(undefined, res as never);
    expect(headers.ETag).toMatch(/^W\/"[0-9a-f]{24}"$/);
    const second = await controller.plans(headers.ETag, res as never);
    expect(second).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(304);
    // Une seule lecture base pour les deux appels rapprochés.
    expect(findMany).toHaveBeenCalledTimes(1);
    // Formes réelles des CDN : liste et étoile donnent aussi 304.
    expect(await controller.plans(`"autre", ${headers.ETag}`, res as never)).toBeUndefined();
    expect(await controller.plans('*', res as never)).toBeUndefined();
  });
});

describe('BillingController.plans rafale', () => {
  it('visites simultanées sur cache expiré : une seule lecture base', async () => {
    let release!: (rows: unknown[]) => void;
    const findMany = jest.fn().mockReturnValue(
      new Promise((resolve) => { release = resolve; }),
    );
    const controller = new BillingController({ plan: { findMany } } as never);
    const pending = [controller.plans(), controller.plans(), controller.plans()];
    release([
      {
        id: 'p1', code: 'FREE', name: 'Gratuit', priceGnf: 0n, interval: null,
        monthlyCredits: 0, maxMembers: 1, features: [], isActive: true,
      },
    ]);
    const results = await Promise.all(pending);
    expect(findMany).toHaveBeenCalledTimes(1);
    for (const result of results) {
      expect(result).toEqual([expect.objectContaining({ code: 'FREE' })]);
    }
  });

  it('échec de rechargement : la visite suivante retente', async () => {
    const findMany = jest.fn()
      .mockRejectedValueOnce(new Error('base injoignable'))
      .mockResolvedValue([
        {
          id: 'p1', code: 'FREE', name: 'Gratuit', priceGnf: 0n, interval: null,
          monthlyCredits: 0, maxMembers: 1, features: [], isActive: true,
        },
      ]);
    const controller = new BillingController({ plan: { findMany } } as never);
    await expect(controller.plans()).rejects.toThrow('base injoignable');
    await expect(controller.plans()).resolves.toEqual([
      expect.objectContaining({ code: 'FREE' }),
    ]);
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});
