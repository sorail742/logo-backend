import { Controller, Get, Header, Headers, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { cursorArgs, CursorPaginationDto, toPage } from '../../common/dto/pagination.dto';
import { Public, WorkspaceAccess } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JobKind, JobStatus } from '@prisma/client';
import { FREE_DAILY_QUOTAS } from '../../shared/credit-costs';
import { activePlanCode } from './plan-features';
import { toLedgerDto, toPlanDto, toSubscriptionDto } from './billing.presenter';

/**
 * Offres et crédits (§8, §13.8). Le paiement (checkout, webhooks, factures) arrive en phase 6,
 * une fois l'agrégateur mobile money choisi.
 */
@ApiTags('billing')
@Controller()
export class BillingController {
  /** Cache mémoire court des offres publiques : l'accueil et Tarifs lisent vite. */
  private plansCache: { at: number; etag: string; body: ReturnType<typeof toPlanDto>[] } | null = null;
  /** Rechargement en cours partagé : une rafale de visites Tarifs ne lit la base qu'une fois. */
  private plansLoading: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('plans')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  // Offres publiques identiques pour tous : cache court partagé, la page
  // Tarifs et les moteurs lisent vite sans marteler la base.
  @Header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
  async plans(
    @Headers('if-none-match') ifNoneMatch?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const now = Date.now();
    if (!this.plansCache || now - this.plansCache.at > 60_000) {
      // Cache expiré et visites simultanées : un seul rechargement partagé,
      // les autres attendent le même résultat au lieu de marteler la base.
      this.plansLoading ??= (async () => {
        const plans = await this.prisma.plan.findMany({
          where: { isActive: true },
          orderBy: { priceGnf: 'asc' },
        });
        // Montants en chaîne et droits bornés : rien d'autre ne sort (presenter).
        const body = plans.map(toPlanDto);
        const etag = `W/"${createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24)}"`;
        this.plansCache = { at: Date.now(), etag, body };
      })().finally(() => {
        // Échec compris : la prochaine visite retentera proprement.
        this.plansLoading = null;
      });
      await this.plansLoading;
    }
    const cache = this.plansCache!;
    res?.setHeader('ETag', cache.etag);
    // Comparaison faible RFC 9110 : liste, étoile et préfixe W/ acceptés,
    // comme les CDN et navigateurs renvoient réellement l'en-tête.
    const matches = (ifNoneMatch ?? '')
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''))
      .some((tag) => tag === '*' || tag === cache.etag.replace(/^W\//, ''));
    if (matches) {
      // Rien n'a changé : 304 sans corps, le navigateur garde sa copie.
      res?.status(304);
      return undefined;
    }
    return cache.body;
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
    // Recharge du quota gratuit : prochain minuit UTC, heure de Conakry.
    // Le front l'affiche telle quelle, jamais une heure devinée côté client.
    const freeResetsAt = new Date(startOfDay.getTime() + 86_400_000).toISOString();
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
    const subscription = toSubscriptionDto(ws.subscription);
    return {
      balance: Number.isSafeInteger(ws.creditBalance) ? ws.creditBalance : 0,
      planCode: activePlanCode(ws.subscription),
      renewsAt: subscription?.currentPeriodEnd ?? null,
      subscription,
      freeToday,
      freeResetsAt,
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
    return toPage(rows.map(toLedgerDto), q.limit);
  }
}
