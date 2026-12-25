import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { CreateScheduledPostDto, UpdateScheduledPostDto } from './planner.dto';

interface Ctx {
  projectId: string;
  workspaceId: string;
  actorId: string;
}

/** Publications planifiées conservées par projet (les plus anciennes sortent de la liste). */
export const MAX_SCHEDULED_POSTS = 200;
/** Horizon de planification : un an, pas plus. */
export const MAX_PLANNER_HORIZON_MS = 366 * 24 * 60 * 60 * 1000;

/**
 * Forme de la ligne ScheduledPost (prisma/schema.prisma). Déclarée ici plutôt
 * qu'importée du client généré : le client se régénère au postinstall, et le
 * typecheck local doit rester vert même avec un client d'avant la migration.
 */
interface Row {
  id: string;
  projectId: string;
  designId: string;
  channel: string;
  caption: string;
  scheduledAt: Date;
  status: string;
  publishedAt: Date | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  design: { id: string; name: string; format: string; thumbnail: string | null };
}

interface ScheduledPostDelegate {
  findMany(args: unknown): Promise<Row[]>;
  count(args: unknown): Promise<number>;
  create(args: unknown): Promise<Row>;
  findFirst(args: unknown): Promise<Row | null>;
  update(args: unknown): Promise<Row>;
  delete(args: unknown): Promise<Row>;
}

export function toScheduledPost(row: Row) {
  return {
    id: row.id,
    projectId: row.projectId,
    designId: row.designId,
    designName: row.design.name,
    designFormat: row.design.format,
    thumbnail: row.design.thumbnail,
    channel: row.channel,
    caption: row.caption,
    scheduledAt: row.scheduledAt.toISOString(),
    status: row.status,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const INCLUDE = {
  design: { select: { id: true, name: true, format: true, thumbnail: true } },
} as const;

/**
 * Planificateur de publications : une création du Studio, un réseau, une date,
 * une légende prête à coller. Marka ne publie pas à la place de l'utilisateur
 * (aucun compte réseau connecté) : à l'heure dite, la publication passe en
 * « à publier » côté interface, puis l'utilisateur la marque publiée.
 */
@Injectable()
export class PlannerService {
  constructor(private readonly prisma: PrismaService) {}

  private get posts(): ScheduledPostDelegate {
    return (this.prisma as unknown as { scheduledPost: ScheduledPostDelegate }).scheduledPost;
  }

  private async assertProject(projectId: string, workspaceId: string) {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, workspaceId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw new NotFoundException('Projet introuvable');
  }

  private parseWhen(value: string, now = new Date()): Date {
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) {
      throw new BadRequestException('Date de publication illisible');
    }
    if (when.getTime() <= now.getTime()) {
      throw new BadRequestException('Choisissez une date et une heure à venir');
    }
    if (when.getTime() - now.getTime() > MAX_PLANNER_HORIZON_MS) {
      throw new BadRequestException('Planifiez au plus un an à l’avance');
    }
    return when;
  }

  async list(projectId: string, workspaceId: string) {
    await this.assertProject(projectId, workspaceId);
    const rows = await this.posts.findMany({
      where: { projectId },
      include: INCLUDE,
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
      take: MAX_SCHEDULED_POSTS,
    });
    return rows.map(toScheduledPost);
  }

  async create(ctx: Ctx, dto: CreateScheduledPostDto) {
    await this.assertProject(ctx.projectId, ctx.workspaceId);
    const design = await this.prisma.studioDesign.findFirst({
      where: { id: dto.designId, projectId: ctx.projectId, deletedAt: null },
      select: { id: true },
    });
    if (!design) {
      throw new BadRequestException('Cette création n’existe pas dans le projet');
    }
    const planned = await this.posts.count({
      where: { projectId: ctx.projectId, status: 'PLANNED' },
    });
    if (planned >= MAX_SCHEDULED_POSTS) {
      throw new BadRequestException(
        `Limite de ${MAX_SCHEDULED_POSTS} publications planifiées atteinte`,
      );
    }
    const row = await this.posts.create({
      data: {
        projectId: ctx.projectId,
        designId: dto.designId,
        channel: dto.channel,
        caption: dto.caption ?? '',
        scheduledAt: this.parseWhen(dto.scheduledAt),
        createdById: ctx.actorId,
      },
      include: INCLUDE,
    });
    return toScheduledPost(row);
  }

  async update(id: string, workspaceId: string, dto: UpdateScheduledPostDto) {
    const existing = await this.posts.findFirst({
      where: { id, project: { workspaceId, deletedAt: null } },
    });
    if (!existing) throw new NotFoundException('Publication planifiée introuvable');
    const status = dto.status ?? existing.status;
    const row = await this.posts.update({
      where: { id },
      data: {
        ...(dto.channel !== undefined && { channel: dto.channel }),
        ...(dto.caption !== undefined && { caption: dto.caption }),
        ...(dto.scheduledAt !== undefined && {
          scheduledAt:
            status === 'PLANNED' ? this.parseWhen(dto.scheduledAt) : new Date(dto.scheduledAt),
        }),
        ...(dto.status !== undefined && {
          status: dto.status,
          publishedAt: dto.status === 'PUBLISHED' ? new Date() : null,
        }),
      },
      include: INCLUDE,
    });
    return toScheduledPost(row);
  }

  async remove(id: string, workspaceId: string) {
    const existing = await this.posts.findFirst({
      where: { id, project: { workspaceId, deletedAt: null } },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Publication planifiée introuvable');
    await this.posts.delete({ where: { id } });
  }
}
