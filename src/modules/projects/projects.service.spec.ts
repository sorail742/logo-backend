import { ProjectsService, TRASH_RETENTION_DAYS } from './projects.service';

describe('corbeille des projets', () => {
  it('ne montre que les projets encore restaurables, le plus urgent d’abord', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new ProjectsService({ project: { findMany } } as never, {} as never);
    const before = Date.now();
    await service.list('w1', 'u1', { trash: true } as never);
    const args = findMany.mock.calls[0][0];
    const limit = args.where.deletedAt.gte as Date;
    expect(limit.getTime()).toBeGreaterThanOrEqual(before - TRASH_RETENTION_DAYS * 86_400_000);
    expect(limit.getTime()).toBeLessThanOrEqual(Date.now() - TRASH_RETENTION_DAYS * 86_400_000 + 1000);
    expect(args.orderBy).toEqual([{ deletedAt: 'asc' }, { id: 'asc' }]);
  });

  it('la liste normale exclut toujours les projets supprimés', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new ProjectsService({ project: { findMany } } as never, {} as never);
    await service.list('w1', 'u1', {} as never);
    const args = findMany.mock.calls[0][0];
    expect(args.where.deletedAt).toBeNull();
    expect(args.orderBy).toEqual([{ updatedAt: 'desc' }, { id: 'desc' }]);
  });
});

describe('activité du projet', () => {
  it('borne la lecture aux 12 derniers événements du projet', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new ProjectsService({ auditLog: { findMany } } as never, {} as never);
    await service.activity('p1');
    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({ entityType: 'Project', entityId: 'p1' });
    expect(args.orderBy).toEqual({ createdAt: 'desc' });
    expect(args.take).toBe(12);
  });
});
