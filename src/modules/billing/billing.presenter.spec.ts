import { parsePlanFeatures, toLedgerDto, toPlanDto, toSubscriptionDto } from './billing.presenter';

describe('billing presenter', () => {
  it('borne une offre relue et écarte les droits hors forme', () => {
    const dto = toPlanDto({
      id: 'plan-1',
      code: 'PRO',
      name: 'Pro',
      priceGnf: 50000n,
      interval: 'month',
      monthlyCredits: 500,
      maxMembers: 5,
      features: { watermark: false, oneTimeCredits: 'beaucoup', projects: 'unlimited', admin: true },
      isActive: true,
    } as never);
    expect(dto.priceGnf).toBe('50000');
    expect(dto.features).toEqual({ watermark: false, projects: 'unlimited' });

    const corrupt = toPlanDto({
      id: 'plan-2', code: 'X', name: 42, priceGnf: -5n, interval: 'week',
      monthlyCredits: Number.NaN, maxMembers: -1, features: null, isActive: 'oui',
    } as never);
    expect(corrupt).toMatchObject({ name: '', priceGnf: '0', interval: null, monthlyCredits: 0, maxMembers: 0, features: {}, isActive: false });
  });

  it('ne laisse sortir ni identifiants internes du grand livre ni note démesurée', () => {
    const dto = toLedgerDto({
      id: 'entry-1', workspaceId: 'ws-1', delta: -3, reason: 'GENERATION',
      jobId: 'job-1', paymentId: 'pay-1', actorId: 'user-1',
      note: 'x'.repeat(501), createdAt: new Date('2026-12-24T00:00:00Z'),
    } as never);
    expect(dto).toEqual({
      id: 'entry-1', delta: -3, reason: 'GENERATION', note: null,
      createdAt: new Date('2026-12-24T00:00:00Z'),
    });
    expect(toLedgerDto({ id: 'e', delta: 1.5, reason: 'AUTRE', note: 'ok', createdAt: new Date() } as never))
      .toMatchObject({ delta: 0, reason: 'ADMIN_ADJUSTMENT', note: 'ok' });
  });

  it('ramène un abonnement hors forme au moindre droit affiché', () => {
    expect(toSubscriptionDto(null)).toBeNull();
    expect(toSubscriptionDto({
      status: 'ACTIVE', currentPeriodEnd: new Date('2027-01-24T00:00:00Z'),
      cancelAtPeriodEnd: false, plan: { code: 'PRO', name: 'Pro' },
    } as never)).toMatchObject({ status: 'ACTIVE', plan: { code: 'PRO', name: 'Pro' } });
    expect(toSubscriptionDto({
      status: 'INCONNU', currentPeriodEnd: new Date('invalide'),
      cancelAtPeriodEnd: 'non', plan: null,
    } as never)).toEqual({
      status: 'EXPIRED', currentPeriodEnd: null, cancelAtPeriodEnd: false,
      plan: { code: '', name: '' },
    });
  });

  it('parse les droits sans accorder une clé inconnue ou un type faux', () => {
    expect(parsePlanFeatures({ watermark: 'non', maxPngSize: 512, batchSignatures: true, inconnu: true }))
      .toEqual({ maxPngSize: 512, batchSignatures: true });
    expect(parsePlanFeatures('corrompu')).toEqual({});
  });
});
