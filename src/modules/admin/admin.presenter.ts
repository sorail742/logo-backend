/**
 * Back-office relu pour l'affichage : les lignes admin portent des champs
 * hors contrat front (secret TOTP déjà retiré, avant/après d'audit, acteur,
 * téléphone…) et des JSON libres. Seuls les champs du contrat sortent,
 * bornés ; un rôle ou un statut inconnu retombe au moindre privilège,
 * un compteur illisible à 0 — jamais un droit ni un chiffre inventé.
 */
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const nullable = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : null;
const boundedInt = (value: unknown, max = 1_000_000_000) =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : 0;
const boundedAmount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(value, 1e15)
    : 0;
const validDate = (value: unknown) =>
  value instanceof Date && Number.isFinite(value.getTime()) ? value : null;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

const PLATFORM_ROLES = ['USER', 'SUPPORT', 'ADMIN', 'SUPER_ADMIN'] as const;
const WORKSPACE_ROLES = ['OWNER', 'EDITOR', 'VIEWER'] as const;
const JOB_KINDS = [
  'NAMES',
  'LOGOS',
  'LOGO_EXPORT',
  'SLOGANS',
  'SIGNATURE',
  'BRAND_GUIDE',
  'EXPORT_ZIP',
  'APPAREL_PROPOSALS',
  'APPAREL_MOCKUP',
  'PRODUCTION_PACK',
  'NUMBER_FONT',
  'DESIGN_EXPORT',
  'STUDIO_IMAGES',
] as const;

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};

/** Utilisateur du back-office (type AdminUser du front + contact borné). */
export function toAdminUserDto(raw: unknown) {
  const user = asRow(raw);
  return {
    id: sliced(user.id, 80),
    email: nullable(user.email, 254),
    phone: nullable(user.phone, 30),
    fullName: sliced(user.fullName, 120),
    role: oneOf(user.role, PLATFORM_ROLES, 'USER'),
    country:
      typeof user.country === 'string' && /^[A-Z]{2}$/.test(user.country)
        ? user.country
        : null,
    emailVerifiedAt: validDate(user.emailVerifiedAt),
    suspendedAt: validDate(user.suspendedAt),
    deletedAt: validDate(user.deletedAt),
    createdAt: validDate(user.createdAt),
    totpEnabled: user.totpEnabled === true,
    workspaces: boundedInt(user.workspaces, 100_000),
  };
}

/** Détail d'un utilisateur : appartenances bornées, solde entier sûr. */
export function toAdminUserDetailDto(raw: unknown) {
  const user = asRow(raw);
  const memberships = Array.isArray(user.memberships) ? user.memberships.slice(0, 100) : [];
  return {
    ...toAdminUserDto(user),
    memberships: memberships.map((entry) => {
      const membership = asRow(entry);
      const workspace = asRow(membership.workspace);
      return {
        role: oneOf(membership.role, WORKSPACE_ROLES, 'VIEWER'),
        workspace: {
          id: sliced(workspace.id, 80),
          name: sliced(workspace.name, 120),
          creditBalance: Number.isSafeInteger(workspace.creditBalance)
            ? (workspace.creditBalance as number)
            : 0,
        },
      };
    }),
  };
}

/** Demande d'ajustement (type CreditRequest du front) : statut inconnu = non actionnable. */
export function toCreditRequestDto(raw: unknown) {
  const request = asRow(raw);
  return {
    id: sliced(request.id, 80),
    workspaceId: sliced(request.workspaceId, 80),
    workspaceName: sliced(request.workspaceName, 120),
    delta: Number.isSafeInteger(request.delta) ? (request.delta as number) : 0,
    reason: sliced(request.reason, 500),
    status: oneOf(request.status, ['PENDING', 'APPROVED', 'REJECTED'] as const, 'REJECTED'),
    requestedBy: nullable(request.requestedBy, 120),
    decidedBy: nullable(request.decidedBy, 120),
    decisionNote: nullable(request.decisionNote, 500),
    decidedAt: validDate(request.decidedAt),
    createdAt: validDate(request.createdAt),
  };
}

/** Entrée d'audit (type AuditEntry du front) : avant/après et acteur jamais exposés. */
export function toAuditEntryDto(raw: unknown) {
  const entry = asRow(raw);
  return {
    id: sliced(entry.id, 80),
    actorName: sliced(entry.actorName, 120) || 'Système',
    action: sliced(entry.action, 80),
    entityType: sliced(entry.entityType, 80),
    entityId: sliced(entry.entityId, 80),
    ip: nullable(entry.ip, 45),
    createdAt: validDate(entry.createdAt),
  };
}

/** Terme bloqué relu : portée dans l'énumération, textes aux bornes d'écriture. */
export function toBlockedTermDto(raw: unknown) {
  const term = asRow(raw);
  return {
    id: sliced(term.id, 80),
    term: sliced(term.term, 80),
    language: sliced(term.language, 10),
    scope: oneOf(term.scope, ['NAME', 'SLOGAN', 'STAMP'] as const, 'NAME'),
  };
}

/** Élément de modération (type ModerationItem du front), aperçu SVG borné. */
export function toModerationItemDto(raw: unknown) {
  const item = asRow(raw);
  const previewSvg =
    typeof item.previewSvg === 'string' && item.previewSvg.length <= 1_000_000
      ? item.previewSvg
      : undefined;
  return {
    id: sliced(item.id, 80),
    kind: oneOf(item.kind, ['STAMP', 'REPORT', 'ASSOCIATION_PROOF'] as const, 'STAMP'),
    title: sliced(item.title, 300),
    reason: sliced(item.reason, 500),
    workspaceName: sliced(item.workspaceName, 120),
    createdAt: validDate(item.createdAt),
    ...(previewSvg ? { previewSvg } : {}),
  };
}

/** Indicateurs du tableau de bord (type AdminStats du front) : chiffres réels bornés. */
export function toAdminStatsDto(raw: unknown) {
  const stats = asRow(raw);
  const period = asRow(stats.period);
  const generationsRaw = asRow(stats.generations);
  const generations = Object.fromEntries(
    JOB_KINDS.map((kind) => [kind, boundedInt(generationsRaw[kind])]),
  );
  const dailyRaw = Array.isArray(stats.daily) ? stats.daily.slice(0, 31) : [];
  return {
    period: { from: validDate(period.from), to: validDate(period.to) },
    users: boundedInt(stats.users),
    projects: boundedInt(stats.projects),
    signups: boundedInt(stats.signups),
    activeUsers: boundedInt(stats.activeUsers),
    generations,
    conversionRate:
      typeof stats.conversionRate === 'number' &&
      Number.isFinite(stats.conversionRate) &&
      stats.conversionRate >= 0 &&
      stats.conversionRate <= 1
        ? stats.conversionRate
        : 0,
    revenueGnf: boundedAmount(stats.revenueGnf),
    aiCostUsd: boundedAmount(stats.aiCostUsd),
    daily: dailyRaw.flatMap((entry) => {
      const day = asRow(entry);
      if (typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) return [];
      return [
        {
          date: day.date,
          revenueGnf: boundedAmount(day.revenueGnf),
          aiCostUsd: boundedAmount(day.aiCostUsd),
          generations: boundedInt(day.generations),
        },
      ];
    }),
  };
}
