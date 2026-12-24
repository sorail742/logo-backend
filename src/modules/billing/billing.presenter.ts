import type { CreditLedgerEntry, Plan, Subscription } from '@prisma/client';
import type { PlanFeatures } from './plan-features';

/**
 * Offres, abonnement et grand livre relus pour l'affichage : `Plan.features`
 * est du JSON en base et les lignes du grand livre portent des identifiants
 * internes (acteur, paiement, tâche) qui ne sont pas au contrat front.
 * Seuls les champs du contrat sortent, bornés ; un droit hors forme est
 * écarté plutôt qu'accordé, un prix ou un solde illisible retombe à 0.
 */
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const boundedInt = (value: unknown, max: number) =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : 0;

const BOOLEAN_FEATURES = [
  'watermark',
  'brandGuidePdf',
  'stamp',
  'batchSignatures',
  'emailSignatureBranding',
  'requiresProof',
  'apparel',
  'productionPack',
  'printShopProfiles',
  'batchExports',
] as const;
const COUNT_FEATURES = [
  'oneTimeCredits',
  'dailyNameBatches',
  'dailyLogoBatches',
  'maxPngSize',
  'apparelDesigns',
  'maxRosterPlayers',
] as const;

/** Droits d'offre relus : clés connues seulement, types stricts. */
export function parsePlanFeatures(raw: unknown): PlanFeatures & Record<string, unknown> {
  const features =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const parsed: Record<string, unknown> = {};
  for (const key of BOOLEAN_FEATURES) {
    if (typeof features[key] === 'boolean') parsed[key] = features[key];
  }
  for (const key of COUNT_FEATURES) {
    if (Number.isSafeInteger(features[key]) && (features[key] as number) >= 0) {
      parsed[key] = Math.min(features[key] as number, 1_000_000);
    }
  }
  for (const key of ['projects', 'clientWorkspaces'] as const) {
    const value = features[key];
    if (value === 'unlimited') parsed[key] = value;
    else if (Number.isSafeInteger(value) && (value as number) >= 0) {
      parsed[key] = Math.min(value as number, 1_000_000);
    }
  }
  return parsed;
}

/** Offre publique (montant en chaîne, BigInt non sérialisable en JSON). */
export function toPlanDto(plan: Plan) {
  return {
    id: sliced(plan.id, 80),
    code: sliced(plan.code, 40),
    name: sliced(plan.name, 120),
    priceGnf:
      typeof plan.priceGnf === 'bigint' && plan.priceGnf >= 0n
        ? plan.priceGnf.toString()
        : '0',
    interval: plan.interval === 'month' || plan.interval === 'year' ? plan.interval : null,
    monthlyCredits: boundedInt(plan.monthlyCredits, 1_000_000),
    maxMembers: boundedInt(plan.maxMembers, 10_000),
    features: parsePlanFeatures(plan.features),
    isActive: plan.isActive === true,
  };
}

const SUBSCRIPTION_STATUSES = ['ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED'] as const;

/** Abonnement relu : statut et échéance seulement, identifiants internes jamais exposés. */
export function toSubscriptionDto(
  subscription:
    | (Pick<Subscription, 'status' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'> & {
        plan: { code: string; name: string };
      })
    | null
    | undefined,
) {
  if (!subscription) return null;
  const end = subscription.currentPeriodEnd;
  return {
    status: (SUBSCRIPTION_STATUSES as readonly string[]).includes(subscription.status)
      ? subscription.status
      : 'EXPIRED',
    currentPeriodEnd:
      end instanceof Date && Number.isFinite(end.getTime()) ? end : null,
    cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
    plan: {
      code: sliced(subscription.plan?.code, 40),
      name: sliced(subscription.plan?.name, 120),
    },
  };
}

const LEDGER_REASONS = [
  'PURCHASE',
  'SUBSCRIPTION_GRANT',
  'GENERATION',
  'REFUND',
  'ADMIN_ADJUSTMENT',
  'PROMO',
] as const;

/** Ligne du grand livre (type LedgerEntry du front) : acteur/paiement/tâche jamais exposés. */
export function toLedgerDto(entry: CreditLedgerEntry) {
  return {
    id: sliced(entry.id, 80),
    delta: Number.isSafeInteger(entry.delta) ? entry.delta : 0,
    reason: (LEDGER_REASONS as readonly string[]).includes(entry.reason)
      ? entry.reason
      : 'ADMIN_ADJUSTMENT',
    note:
      typeof entry.note === 'string' && entry.note.length <= 500 ? entry.note : null,
    createdAt: entry.createdAt,
  };
}
