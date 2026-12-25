import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PlannerService } from './planner.service';

const PID = '11111111-1111-4111-8111-111111111111';
const DID = '22222222-2222-4222-8222-222222222222';
const WID = '33333333-3333-4333-8333-333333333333';

function row(over: Record<string, unknown> = {}) {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    projectId: PID,
    designId: DID,
    channel: 'FACEBOOK',
    caption: 'Nouvelle collection',
    scheduledAt: new Date(Date.now() + 86_400_000),
    status: 'PLANNED',
    publishedAt: null,
    createdById: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    design: { id: DID, name: 'Affiche', format: 'post-square', thumbnail: null },
    ...over,
  };
}

function service() {
  const prisma = {
    project: { findFirst: jest.fn().mockResolvedValue({ id: PID }) },
    studioDesign: { findFirst: jest.fn().mockResolvedValue({ id: DID }) },
    scheduledPost: {
      findMany: jest.fn().mockResolvedValue([row()]),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve(row(data))),
      findFirst: jest.fn().mockResolvedValue(row()),
      update: jest.fn().mockImplementation(({ data }) => Promise.resolve(row(data))),
      delete: jest.fn().mockResolvedValue(row()),
    },
  };
  return { svc: new PlannerService(prisma as never), prisma };
}

const ctx = { projectId: PID, workspaceId: WID, actorId: 'u1' };
const future = () => new Date(Date.now() + 86_400_000).toISOString();

describe('PlannerService', () => {
  it('crée une publication planifiée bornée et présentée avec sa création', async () => {
    const { svc, prisma } = service();
    const out = await svc.create(ctx, {
      designId: DID,
      channel: 'FACEBOOK',
      caption: 'Nouvelle collection',
      scheduledAt: future(),
    });
    expect(out.designName).toBe('Affiche');
    expect(out.status).toBe('PLANNED');
    expect(prisma.scheduledPost.create).toHaveBeenCalledTimes(1);
  });

  it('refuse une date passée ou trop lointaine', async () => {
    const { svc } = service();
    await expect(
      svc.create(ctx, {
        designId: DID,
        channel: 'X',
        scheduledAt: new Date(Date.now() - 1000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.create(ctx, {
        designId: DID,
        channel: 'X',
        scheduledAt: new Date(Date.now() + 400 * 86_400_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuse une création hors du projet et un projet hors espace', async () => {
    const { svc, prisma } = service();
    prisma.studioDesign.findFirst.mockResolvedValue(null);
    await expect(
      svc.create(ctx, { designId: DID, channel: 'X', scheduledAt: future() }),
    ).rejects.toBeInstanceOf(BadRequestException);
    prisma.project.findFirst.mockResolvedValue(null);
    await expect(svc.list(PID, WID)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('marquer publiée pose publishedAt, replanifier le retire', async () => {
    const { svc, prisma } = service();
    await svc.update(row().id, WID, { status: 'PUBLISHED' });
    expect(prisma.scheduledPost.update.mock.calls[0][0].data.publishedAt).toBeInstanceOf(Date);
    await svc.update(row().id, WID, { status: 'PLANNED' });
    expect(prisma.scheduledPost.update.mock.calls[1][0].data.publishedAt).toBeNull();
  });
});
