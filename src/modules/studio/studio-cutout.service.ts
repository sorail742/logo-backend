import {
  BadRequestException,
  BadGatewayException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LedgerReason } from '@prisma/client';
import type Redis from 'ioredis';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REDIS } from '../../common/redis/redis.module';
import { normalizeIdempotencyKey } from '../../common/utils/idempotency.util';
import {
  parseLimitedJsonText,
  readLimitedTextPrefix,
} from '../../common/utils/limited-body.util';
import type { Env } from '../../config/env';
import { MAX_IMAGE_BYTES } from '../../render/design-doc';
import { CREDIT_COSTS } from '../../shared/credit-costs';
import { CreditsService } from '../credits/credits.service';

interface Ctx {
  projectId: string;
  workspaceId: string;
  actorId: string;
}

export interface CutoutResult {
  /** Masque PNG en niveaux de gris (blanc = sujet), en data URL. */
  mask: string;
  costCredits: number;
}

const IMAGE_DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
const REMOVE_BG_URL = 'https://api.remove.bg/v1.0/removebg';
/** Un même appel répété (clé d'idempotence) renvoie le même masque sans nouveau débit. */
const IDEMPOTENCY_TTL_S = 15 * 60;
/** Masque en data URL dans le cache : base64 du plafond image, plus l'enveloppe JSON. */
const MAX_CACHED_RESULT_CHARS = Math.ceil(MAX_IMAGE_BYTES * 1.4) + 1024;
const CACHED_MASK = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/** Résultat en cache seulement s'il a exactement la forme écrite, bornes comprises. */
function cachedResult(value: unknown): CutoutResult | null {
  if (!value || typeof value !== 'object') return null;
  const { mask, costCredits } = value as Partial<CutoutResult>;
  if (typeof mask !== 'string' || mask.length > MAX_CACHED_RESULT_CHARS) return null;
  if (!CACHED_MASK.test(mask)) return null;
  if (!Number.isInteger(costCredits) || costCredits! < 0 || costCredits! > 100) return null;
  return { mask, costCredits: costCredits! };
}

/**
 * Détourage d'une photo du Studio par IA (remove.bg) : 1 crédit, remboursé si le fournisseur
 * échoue. Le masque obtenu est enregistré dans l'élément image comme un détourage manuel.
 */
@Injectable()
export class StudioCutoutService {
  private readonly logger = new Logger(StudioCutoutService.name);
  private readonly apiKey: string | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly credits: CreditsService,
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.apiKey = config.get('REMOVE_BG_API_KEY', { infer: true });
  }

  get enabled() {
    return Boolean(this.apiKey);
  }

  async cutout(ctx: Ctx, image: string, idempotencyKey: string | undefined): Promise<CutoutResult> {
    if (!this.apiKey) {
      throw new HttpException(
        { message: 'Détourage par IA non activé sur cette plateforme', code: 'NOT_AVAILABLE' },
        HttpStatus.NOT_IMPLEMENTED,
      );
    }
    // Même validation que les jobs : clé trimée, 8 à 128 caractères sûrs.
    const key = normalizeIdempotencyKey(idempotencyKey);
    const match = IMAGE_DATA_URL.exec(image);
    const data = match ? Buffer.from(match[2], 'base64') : null;
    if (!data?.length || data.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Image PNG ou JPEG de 4 Mo au plus attendue');
    }

    const cacheKey = `studio-cutout:${ctx.workspaceId}:${key}`;
    // Cache corrompu, démesuré ou hors forme : ignoré plutôt que parsé tel
    // quel (un JSON.parse sans garde plantait l'appel en 500).
    const cached = cachedResult(
      parseLimitedJsonText(await this.redis.get(cacheKey), MAX_CACHED_RESULT_CHARS),
    );
    if (cached) return cached;

    const cost = CREDIT_COSTS.STUDIO_CUTOUT;
    await this.prisma.$transaction((tx) =>
      this.credits.debit(tx, {
        workspaceId: ctx.workspaceId,
        amount: cost,
        reason: LedgerReason.GENERATION,
        actorId: ctx.actorId,
        note: 'Détourage IA (Studio)',
      }),
    );
    let mask: Buffer;
    try {
      mask = await this.removeBackground(data);
    } catch (err) {
      await this.prisma.$transaction((tx) =>
        this.credits.credit(tx, {
          workspaceId: ctx.workspaceId,
          delta: cost,
          reason: LedgerReason.REFUND,
          actorId: ctx.actorId,
          note: 'Détourage IA en échec : crédit rendu',
        }),
      );
      this.logger.warn(`Détourage IA en échec : ${(err as Error).message}`);
      throw new BadGatewayException({
        message: 'Le service de détourage n’a pas répondu ; votre crédit a été rendu',
        code: 'PROVIDER_ERROR',
      });
    }
    const result: CutoutResult = {
      mask: `data:image/png;base64,${mask.toString('base64')}`,
      costCredits: cost,
    };
    await this.redis.set(cacheKey, JSON.stringify(result), 'EX', IDEMPOTENCY_TTL_S);
    return result;
  }

  /** Masque alpha du sujet (PNG en niveaux de gris) renvoyé par remove.bg. */
  private async removeBackground(image: Buffer): Promise<Buffer> {
    const body = new FormData();
    body.set('image_file_b64', image.toString('base64'));
    body.set('size', 'auto');
    body.set('format', 'png');
    body.set('channels', 'alpha');
    const response = await fetch(REMOVE_BG_URL, {
      method: 'POST',
      headers: { 'X-Api-Key': this.apiKey!, Accept: 'image/png' },
      body,
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      // Détail d'erreur borné : ne pas charger tout le corps du fournisseur
      // pour n'en garder que 200 caractères dans le journal.
      const detail = (await readLimitedTextPrefix(response, 8192)).slice(0, 200);
      throw new Error(`remove.bg ${response.status} ${detail}`);
    }
    // Lecture bornée : le masque finit en data URL dans le document, dont
    // la limite image est MAX_IMAGE_BYTES. Un masque plus lourd serait
    // refusé à l'enregistrement — autant échouer ici, crédit rendu,
    // sans charger une réponse arbitrairement grosse en mémoire.
    const png = await readLimited(response, MAX_IMAGE_BYTES);
    if (png.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error('Réponse non PNG');
    return png;
  }
}

async function readLimited(response: Response, max: number): Promise<Buffer> {
  if (Number(response.headers.get('content-length') ?? 0) > max)
    throw new Error('Masque de détourage trop lourd');
  if (!response.body) throw new Error('Réponse de détourage vide');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw new Error('Masque de détourage trop lourd');
      chunks.push(value);
    }
  } finally {
    // Annule le flux restant si on sort sur dépassement.
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks);
}
