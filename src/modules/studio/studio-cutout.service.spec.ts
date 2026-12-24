import type { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type { PrismaService } from '../../common/prisma/prisma.service';
import type { CreditsService } from '../credits/credits.service';
import { Logger } from '@nestjs/common';
import { StudioCutoutService } from './studio-cutout.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const IMAGE = `data:image/jpeg;base64,${Buffer.from('jpeg').toString('base64')}`;
const ctx = { projectId: 'p', workspaceId: 'w', actorId: 'u' };

function setup(apiKey: string | undefined) {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK');
    }),
  } as unknown as Redis;
  const credits = { debit: jest.fn(), credit: jest.fn() } as unknown as CreditsService;
  const prisma = {
    $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn({})),
  } as unknown as PrismaService;
  const config = { get: () => apiKey } as unknown as ConfigService<never, true>;
  const service = new StudioCutoutService(prisma, credits, redis, config);
  return { service, credits, store };
}

describe('détourage IA du Studio', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sans clé : non disponible (501)', async () => {
    const { service } = setup(undefined);
    expect(service.enabled).toBe(false);
    await expect(service.cutout(ctx, IMAGE, 'k')).rejects.toMatchObject({ status: 501 });
  });

  it('débite 1 crédit, renvoie le masque PNG et le garde pour la même clé', async () => {
    const { service, credits } = setup('cle');
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }),
      );
    const first = await service.cutout(ctx, IMAGE, 'cle-detourage-1');
    expect(first.costCredits).toBe(1);
    expect(first.mask).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    const again = await service.cutout(ctx, IMAGE, 'cle-detourage-1');
    expect(again).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(credits.debit).toHaveBeenCalledTimes(1);
    const body = fetchMock.mock.calls[0][1]!.body as FormData;
    expect(body.get('channels')).toBe('alpha');
  });

  it('fournisseur en échec : crédit rendu, 502', async () => {
    const { service, credits } = setup('cle');
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('quota', { status: 402 }));
    await expect(service.cutout(ctx, IMAGE, 'cle-detourage-2')).rejects.toMatchObject({ status: 502 });
    expect(credits.debit).toHaveBeenCalledTimes(1);
    expect(credits.credit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ delta: 1, reason: 'REFUND' }),
    );
  });

  it('erreur fournisseur démesurée : détail tronqué, crédit rendu, 502', async () => {
    const { service, credits } = setup('cle');
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('x'.repeat(1_000_000), { status: 500 }));
    await expect(service.cutout(ctx, IMAGE, 'cle-detourage-err')).rejects.toMatchObject({
      status: 502,
    });
    expect(credits.credit).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('x'.repeat(200));
    expect(logged).not.toContain('x'.repeat(201));
  });

  it('masque plus lourd que la limite image du document : 502, crédit rendu', async () => {
    const { service, credits } = setup('cle');
    const huge = Buffer.alloc(4_000_001);
    PNG.copy(huge);
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(huge, { status: 200, headers: { 'content-type': 'image/png' } }));
    await expect(service.cutout(ctx, IMAGE, 'cle-detourage-3')).rejects.toMatchObject({
      status: 502,
    });
    expect(credits.credit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ delta: 1, reason: 'REFUND' }),
    );
  });

  it('cache corrompu ou hors forme : ignoré, détourage refait sans planter', async () => {
    const { service, credits, store } = setup('cle');
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockImplementation(() =>
        Promise.resolve(
          new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } }),
        ),
      );
    for (const [key, value] of [
      ['cle-cache-illisible', 'pas du json'],
      ['cle-cache-forme', JSON.stringify({ mask: 'https://evil.example/x.png', costCredits: 1 })],
      ['cle-cache-demesure', `{"mask":"${'x'.repeat(6_000_000)}","costCredits":1}`],
    ] as const) {
      store.set(`studio-cutout:w:${key}`, value);
      const result = await service.cutout(ctx, IMAGE, key);
      expect(result.mask).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(credits.debit).toHaveBeenCalledTimes(3);
  });

  it('image invalide ou clé d’idempotence absente : 400 sans débit', async () => {
    const { service, credits } = setup('cle');
    await expect(service.cutout(ctx, 'data:image/gif;base64,AAAA', 'k')).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.cutout(ctx, IMAGE, undefined)).rejects.toMatchObject({ status: 400 });
    await expect(service.cutout(ctx, IMAGE, '        ')).rejects.toMatchObject({ status: 400 });
    await expect(service.cutout(ctx, IMAGE, 'a'.repeat(129))).rejects.toMatchObject({ status: 400 });
    expect(credits.debit).not.toHaveBeenCalled();
  });
});
