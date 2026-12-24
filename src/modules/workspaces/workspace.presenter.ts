import { WorkspaceKind, WorkspaceRole, type Prisma } from '@prisma/client';
import { activePlanCode, isSubscriptionActive } from '../billing/plan-features';

/** Champs d'un espace vu par un membre (type Workspace du front). */
export const workspaceSelect = (userId: string) =>
  ({
    id: true,
    name: true,
    slug: true,
    kind: true,
    creditBalance: true,
    viewerDownloads: true,
    members: { where: { userId }, select: { role: true } },
    subscription: { select: { status: true, currentPeriodEnd: true, plan: { select: { code: true, maxMembers: true } } } },
    _count: { select: { members: true } },
  }) satisfies Prisma.WorkspaceSelect;

type WorkspaceRow = Prisma.WorkspaceGetPayload<{ select: ReturnType<typeof workspaceSelect> }>;

/**
 * Espace, membre et invitation relus pour l'affichage : mêmes bornes que
 * l'écriture (nom 80, élargi à 120 pour l'espace personnel), rôle inconnu
 * ramené au moindre privilège (VIEWER, ou null pour le rôle courant),
 * offre inconnue ramenée à FREE. Une valeur corrompue en base ne doit ni
 * casser la barre latérale ni afficher un droit qui n'existe pas.
 */
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : '';
const nullableText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : null;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
const httpsUrl = (value: unknown) =>
  typeof value === 'string' && value.length <= 2048 && value.startsWith('https://')
    ? value
    : null;

const PLAN_CODES = ['FREE', 'PACK', 'ASSOCIATION', 'PRO', 'AGENCY'] as const;

const boundedCount = (value: unknown, max: number) =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : 0;

/**
 * Places de l'espace : membres réels comptés en base et plafond de l'offre en
 * vigueur. Sans abonnement actif, le plafond vient de l'offre gratuite lue par
 * le service (freeMaxMembers), jamais d'une valeur devinée ici : inconnu = null.
 */
export function toWorkspaceDto(
  row: WorkspaceRow,
  role?: WorkspaceRole | null,
  freeMaxMembers?: number | null,
) {
  const ws = row as unknown as Record<string, unknown>;
  const members = Array.isArray(row.members) ? row.members : [];
  const rawRole = role ?? members[0]?.role ?? null;
  return {
    id: text(ws.id, 80),
    name: typeof ws.name === 'string' ? ws.name.slice(0, 120) : '',
    slug: text(ws.slug, 120),
    kind: oneOf(ws.kind, Object.values(WorkspaceKind), WorkspaceKind.PERSONAL),
    creditBalance: Number.isSafeInteger(ws.creditBalance) ? (ws.creditBalance as number) : 0,
    viewerDownloads: ws.viewerDownloads === true,
    role:
      typeof rawRole === 'string' &&
      (Object.values(WorkspaceRole) as string[]).includes(rawRole)
        ? (rawRole as WorkspaceRole)
        : null,
    planCode: oneOf(activePlanCode(row.subscription), PLAN_CODES, 'FREE'),
    memberCount: boundedCount(
      (ws._count as Record<string, unknown> | undefined)?.members,
      100_000,
    ),
    maxMembers: isSubscriptionActive(row.subscription)
      ? boundedCount(row.subscription.plan?.maxMembers, 10_000) || null
      : boundedCount(freeMaxMembers, 10_000) || null,
    renewsAt: row.subscription?.currentPeriodEnd ?? null,
  };
}

/** Membre d'un espace (type Member du front, avatar en plus). */
export function toMemberDto(row: {
  role: WorkspaceRole;
  createdAt: Date;
  user: { id: string; fullName: string; email: string | null; avatarUrl: string | null };
}) {
  const user = (row.user ?? {}) as unknown as Record<string, unknown>;
  return {
    userId: text(user.id, 80),
    fullName: typeof user.fullName === 'string' ? user.fullName.slice(0, 120) : '',
    email: nullableText(user.email, 254),
    avatarUrl: httpsUrl(user.avatarUrl),
    role: oneOf(row.role, Object.values(WorkspaceRole), WorkspaceRole.VIEWER),
    joinedAt: row.createdAt,
  };
}

/** Invitation en attente ; une invitation par lien n'a pas d'adresse cible. */
export function toInvitationDto(
  invitation: { id: string; email: string; role: WorkspaceRole; expiresAt: Date },
  token?: string,
) {
  const isLink = invitation.email === LINK_INVITATION_EMAIL;
  const safeToken =
    typeof token === 'string' && token.length > 0 && token.length <= 200 ? token : undefined;
  return {
    id: text(invitation.id, 80),
    email: isLink ? '' : text(invitation.email, 254),
    role: oneOf(invitation.role, Object.values(WorkspaceRole), WorkspaceRole.VIEWER),
    expiresAt: invitation.expiresAt,
    isLink,
    // Le jeton n'est connu qu'à la création : le lien n'est donné qu'à ce moment-là.
    ...(safeToken && { link: `/invitation/${safeToken}`, token: safeToken }),
  };
}

/** Invitation par lien : pas d'adresse cible, réutilisable jusqu'à expiration. */
export const LINK_INVITATION_EMAIL = '*';
