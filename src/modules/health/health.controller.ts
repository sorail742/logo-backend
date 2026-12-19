import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService, HealthIndicatorService } from '@nestjs/terminus';
import Redis from 'ioredis';
import { Public } from '../../common/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REDIS } from '../../common/redis/redis.module';

/** Délai maximal d'une sonde de disponibilité. */
const PROBE_TIMEOUT_MS = 3_000;

/** Sondes pour l'hébergeur (§11.3). */
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicator: HealthIndicatorService,
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Vivacité : le processus répond. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Disponibilité : base de données et Redis joignables. */
  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.probe('database', () => this.prisma.$queryRaw`SELECT 1`),
      () => this.probe('redis', () => this.redis.ping()),
    ]);
  }

  private async probe(key: string, fn: () => Promise<unknown>) {
    const check = this.indicator.check(key);
    // Borne chaque sonde : une dépendance injoignable ne doit pas faire
    // pendre /ready (observé : 60 s quand Redis était injoignable).
    // Le détail de l'erreur reste interne : la sonde est publique, elle
    // ne doit exposer ni hôte ni message d'infrastructure.
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('probe timeout')), PROBE_TIMEOUT_MS);
        }),
      ]);
      return check.up();
    } catch {
      return check.down({ message: 'unreachable' });
    } finally {
      clearTimeout(timer);
    }
  }
}
