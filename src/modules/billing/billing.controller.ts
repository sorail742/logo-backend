import { Controller, Get, Header, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { cursorArgs, CursorPaginationDto, toPage } from '../../common/dto/pagination.dto';
import { Public, WorkspaceAccess } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JobKind, JobStatus } from '@prisma/client';
import { FREE_DAILY_QUOTAS } from '../../shared/credit-costs';
import { activePlanCode } from './plan-features';

/**
 * Offres et crédits (§8, §13.8). Le paiement (checkout, webhooks, factures) arrive en phase 6,
 * une fois l'agrégateur mobile money choisi.
 */
@ApiTags('billing')
@Controller()
export class BillingController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('plans')
  async plans() {
    const plans = await this.prisma.plan.findMany({
      where: { isActive: true },
      orderBy: { priceGnf: 'asc' },
    });
    // BigInt n'est pas sérialisable en JSON : montants en chaîne.
    return plans.map((p) => ({ ...p, priceGnf: p.priceGnf.toString() }));
  }

  @ApiBearerAuth()
  /** Solde et offre : visibles par tout membre (un éditeur consomme des crédits) ; le grand livre reste au propriétaire. */
  @Get('workspaces/:wid/credits')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  async credits(@Param('wid', ParseUUIDPipe) wid: string) {
    const ws = await this.prisma.workspace.findUniqueOrThrow({
      where: { id: wid },
      select: {
        creditBalance: true,
        subscription: { include: { plan: { select: { code: true, name: true } } } },
      },
    });
    // Générations gratuites du jour, comptées comme dans JobsService.resolveCost
    // (tâches à 0 crédit non échouées depuis minuit UTC) pour afficher le reste
    // avant de générer, plutôt que de découvrir le quota sur une erreur.
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const kinds = Object.keys(FREE_DAILY_QUOTAS) as JobKind[];
    const used = await this.prisma.generationJob.groupBy({
      by: ['kind'],
      where: {
        kind: { in: kinds },
        costCredits: 0,
        createdAt: { gte: startOfDay },
        status: { not: JobStatus.FAILED },
        project: { workspaceId: wid },
      },
      _count: { _all: true },
    });
    const usedByKind = new Map(used.map((r) => [r.kind, r._count._all]));
    const freeToday = Object.fromEntries(
      kinds.map((kind) => {
        const quota = FREE_DAILY_QUOTAS[kind] ?? 0;
        const count = usedByKind.get(kind) ?? 0;
        return [kind, { quota, used: count, remaining: Math.max(0, quota - count) }];
      }),
    );
    return {
      balance: ws.creditBalance,
      planCode: activePlanCode(ws.subscription),
      renewsAt: ws.subscription?.currentPeriodEnd ?? null,
      subscription: ws.subscription,
      freeToday,
    };
  }

  @ApiBearerAuth()
  @Get('workspaces/:wid/ledger')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('OWNER', { staff: 'SUPPORT' })
  async ledger(@Param('wid', ParseUUIDPipe) wid: string, @Query() q: CursorPaginationDto) {
    const rows = await this.prisma.creditLedgerEntry.findMany({
      where: { workspaceId: wid },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...cursorArgs(q),
    });
    return toPage(rows, q.limit);
  }
}
