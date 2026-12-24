import { AdminService } from './admin.service';

/** Liste des utilisateurs du back-office : filtres réels, comptes supprimés exclus. */
describe('AdminService.listUsers', () => {
  function serviceWith(rows: unknown[]) {
    const findMany = jest.fn().mockResolvedValue(rows);
    const service = new AdminService(
      { user: { findMany } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { service, findMany };
  }

  const row = {
    id: 'u1',
    email: 'a@exemple.gn',
    phone: null,
    fullName: 'Awa Diallo',
    role: 'USER',
    country: 'GN',
    emailVerifiedAt: null,
    suspendedAt: null,
    deletedAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    totpSecret: 'secret',
    _count: { memberships: 2 },
  };

  it('exclut les comptes supprimés et applique rôle, statut et recherche', async () => {
    const { service, findMany } = serviceWith([row]);
    const page = await service.listUsers({
      q: 'awa',
      role: 'USER',
      suspended: false,
      limit: 20,
    } as never);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          role: 'USER',
          suspendedAt: null,
          OR: expect.arrayContaining([
            { fullName: { contains: 'awa', mode: 'insensitive' } },
          ]),
        }),
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ totpEnabled: true, workspaces: 2 });
    expect(JSON.stringify(page.items[0])).not.toContain('secret');
  });

  it('sans filtre, seuls les comptes non supprimés sortent', async () => {
    const { service, findMany } = serviceWith([]);
    await service.listUsers({ limit: 20 } as never);
    expect(findMany.mock.calls[0][0].where).toEqual({ deletedAt: null });
  });
});
