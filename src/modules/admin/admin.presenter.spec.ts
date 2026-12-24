import {
  toAdminStatsDto,
  toAdminUserDetailDto,
  toAdminUserDto,
  toAuditEntryDto,
  toBlockedTermDto,
  toCreditRequestDto,
  toModerationItemDto,
} from './admin.presenter';

describe('admin.presenter', () => {
  it('borne un utilisateur et retombe au moindre privilège', () => {
    const dto = toAdminUserDto({
      id: 'u1',
      email: 'a@b.gn',
      phone: '+224 624 00 00 00',
      fullName: 'Sory',
      role: 'ROOT',
      country: 'guinee',
      suspendedAt: 'hier',
      createdAt: new Date('2026-12-01T00:00:00Z'),
      totpEnabled: 'oui',
      totpSecret: 'ne-doit-pas-sortir',
      workspaces: -3,
    });
    expect(dto.role).toBe('USER');
    expect(dto.country).toBeNull();
    expect(dto.suspendedAt).toBeNull();
    expect(dto.totpEnabled).toBe(false);
    expect(dto.workspaces).toBe(0);
    expect(dto).not.toHaveProperty('totpSecret');
  });

  it('borne les appartenances du détail', () => {
    const dto = toAdminUserDetailDto({
      id: 'u1',
      memberships: [
        { role: 'SUPER', workspace: { id: 'w1', name: 'Projekta', creditBalance: 12.5 } },
        null,
      ],
    });
    expect(dto.memberships[0]).toEqual({
      role: 'VIEWER',
      workspace: { id: 'w1', name: 'Projekta', creditBalance: 0 },
    });
    expect(dto.memberships[1].workspace.id).toBe('');
  });

  it('rend un statut de demande inconnu non actionnable', () => {
    const dto = toCreditRequestDto({
      id: 'r1',
      workspaceId: 'w1',
      workspaceName: 'Projekta',
      delta: 50,
      reason: 'Motif',
      status: 'EN_COURS',
      requestedById: 'interne',
    });
    expect(dto.status).toBe('REJECTED');
    expect(dto).not.toHaveProperty('requestedById');
  });

  it("n'expose ni avant/après ni acteur d'audit", () => {
    const dto = toAuditEntryDto({
      id: 'a1',
      actorName: '',
      action: 'credits.adjust',
      entityType: 'Workspace',
      entityId: 'w1',
      ip: '127.0.0.1',
      actorId: 'u1',
      actor: { email: 'admin@marka.gn' },
      before: { creditBalance: 0 },
      after: { creditBalance: 50 },
    });
    expect(dto.actorName).toBe('Système');
    expect(dto).not.toHaveProperty('before');
    expect(dto).not.toHaveProperty('after');
    expect(dto).not.toHaveProperty('actorId');
    expect(dto).not.toHaveProperty('actor');
  });

  it('borne terme bloqué, modération et statistiques', () => {
    expect(toBlockedTermDto({ id: 't1', term: 'x'.repeat(200), language: 'fr', scope: 'TOUT' })).toEqual({
      id: 't1',
      term: 'x'.repeat(80),
      language: 'fr',
      scope: 'NAME',
    });
    const item = toModerationItemDto({
      id: 'm1',
      kind: 'AUTRE',
      title: 'Cachet',
      reason: 'Termes officiels',
      workspaceName: 'Projekta',
      previewSvg: 'x'.repeat(1_000_001),
    });
    expect(item.kind).toBe('STAMP');
    expect(item).not.toHaveProperty('previewSvg');

    const stats = toAdminStatsDto({
      signups: -1,
      activeUsers: 12,
      generations: { NAMES: 3, INCONNU: 99, LOGOS: 'beaucoup' },
      conversionRate: 1.4,
      revenueGnf: Number.NaN,
      aiCostUsd: 2.5,
      daily: [
        { date: '2026-12-24', revenueGnf: 1000, aiCostUsd: 0.1, generations: 4 },
        { date: 'pas-une-date', revenueGnf: 5 },
      ],
    });
    expect(stats.signups).toBe(0);
    expect(stats.generations.NAMES).toBe(3);
    expect(stats.generations.LOGOS).toBe(0);
    expect(stats.generations).not.toHaveProperty('INCONNU');
    expect(stats.conversionRate).toBe(0);
    expect(stats.revenueGnf).toBe(0);
    expect(stats.daily).toHaveLength(1);
  });
});
