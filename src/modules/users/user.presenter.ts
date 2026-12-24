import { PlatformRole, type Prisma } from '@prisma/client';

/** Champs du profil exposés (type User du front) ; le secret TOTP n'est lu que pour son existence. */
export const USER_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  avatarUrl: true,
  locale: true,
  country: true,
  role: true,
  emailVerifiedAt: true,
  totpSecret: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

/**
 * Profil relu pour l'affichage : mêmes bornes que l'écriture (nom 120,
 * avatar https 2048, locale fr/en, pays ISO) et rôle inconnu ramené à USER —
 * une valeur corrompue en base ne doit ni casser l'écran ni élever un
 * privilège. Seuls les champs du contrat sortent, jamais le secret TOTP.
 */
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : '';
const nullableText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : null;

const HEALTH_CHECKS = ['name', 'contact', 'verified', 'totp', 'avatar'] as const;

/**
 * Santé du compte calculée côté serveur depuis les champs relus : le front
 * affiche l'anneau et la liste sans jamais inventer un score. Chaque contrôle
 * vaut une part égale ; `missing` ne contient que les clés connues.
 */
export function accountHealth(dto: {
  fullName: string;
  email: string | null;
  phone: string | null;
  emailVerifiedAt: unknown;
  totpEnabled: boolean;
  avatarUrl: string | null;
}) {
  const done: Record<(typeof HEALTH_CHECKS)[number], boolean> = {
    name: dto.fullName.trim().length >= 2,
    contact: Boolean(dto.email || dto.phone),
    verified: dto.emailVerifiedAt instanceof Date || typeof dto.emailVerifiedAt === 'string',
    totp: dto.totpEnabled,
    avatar: Boolean(dto.avatarUrl),
  };
  const missing = HEALTH_CHECKS.filter((key) => !done[key]);
  return {
    score: Math.round(((HEALTH_CHECKS.length - missing.length) / HEALTH_CHECKS.length) * 100),
    missing,
  };
}

export function toUserDto(row: Prisma.UserGetPayload<{ select: typeof USER_SELECT }>) {
  const user = row as unknown as Record<string, unknown>;
  const dto = {
    id: text(user.id, 80),
    email: nullableText(user.email, 254),
    phone: nullableText(user.phone, 30),
    fullName: typeof user.fullName === 'string' ? user.fullName.slice(0, 120) : '',
    avatarUrl:
      typeof user.avatarUrl === 'string' &&
      user.avatarUrl.length <= 2048 &&
      user.avatarUrl.startsWith('https://')
        ? user.avatarUrl
        : null,
    locale: user.locale === 'en' ? 'en' : 'fr',
    country:
      typeof user.country === 'string' && /^[A-Z]{2}$/.test(user.country) ? user.country : 'GN',
    role:
      typeof user.role === 'string' &&
      (Object.values(PlatformRole) as string[]).includes(user.role)
        ? (user.role as PlatformRole)
        : PlatformRole.USER,
    emailVerifiedAt: user.emailVerifiedAt instanceof Date ? user.emailVerifiedAt : null,
    totpEnabled: !!user.totpSecret,
    createdAt:
      row.createdAt instanceof Date && !Number.isNaN(row.createdAt.getTime())
        ? row.createdAt
        : null,
  };
  return { ...dto, accountHealth: accountHealth(dto) };
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const isoDate = (value: unknown) =>
  value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : null;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

/** Espace du profil relu : rôle/type inconnus ramenés au moindre privilège. */
export function toProfileWorkspaceDto(row: unknown) {
  const membership = record(row);
  const workspace = record(membership.workspace);
  return {
    role: oneOf(membership.role, ['OWNER', 'EDITOR', 'VIEWER'] as const, 'VIEWER'),
    workspace: {
      id: text(workspace.id, 80),
      name: typeof workspace.name === 'string' ? workspace.name.slice(0, 120) : '',
      slug: text(workspace.slug, 120),
      kind: oneOf(workspace.kind, ['PERSONAL', 'ORGANIZATION'] as const, 'PERSONAL'),
    },
  };
}

const COMMENT_TARGETS = ['PROJECT', 'NAME', 'LOGO', 'SIGNATURE', 'SLOGAN', 'KIT', 'DESIGN'] as const;
const NOTIFICATION_TYPES = [
  'INVITATION',
  'COMMENT',
  'EXPORT_READY',
  'LOW_CREDITS',
  'PAYMENT',
  'SITE_MESSAGE',
] as const;

/**
 * Export personnel relu champ par champ : mêmes bornes que l'affichage,
 * aucun identifiant interne d'appartenance, aucune charge utile brute de
 * notification, jamais le secret TOTP ni les codes de secours (même hachés).
 * L'export reste complet (toutes les lignes), chaque entrée est bornée.
 */
export function toExportDto(row: unknown, exportedAt: string) {
  const user = record(row);
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    exportedAt,
    user: {
      ...toUserDto(user as never),
      memberships: list(user.memberships).map((raw) => {
        const membership = record(raw);
        const workspace = record(membership.workspace);
        return {
          role: oneOf(membership.role, ['OWNER', 'EDITOR', 'VIEWER'] as const, 'VIEWER'),
          createdAt: isoDate(membership.createdAt),
          workspace: {
            id: text(workspace.id, 80),
            name: typeof workspace.name === 'string' ? workspace.name.slice(0, 120) : '',
          },
        };
      }),
      comments: list(user.comments).map((raw) => {
        const comment = record(raw);
        const anchor = record(comment.anchor);
        const proportion = (value: unknown) =>
          typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
            ? value
            : null;
        const pageId = typeof anchor.pageId === 'string' ? anchor.pageId.trim() : '';
        const x = proportion(anchor.x);
        const y = proportion(anchor.y);
        return {
          id: text(comment.id, 80),
          projectId: text(comment.projectId, 80),
          targetType: oneOf(comment.targetType, COMMENT_TARGETS, 'PROJECT'),
          targetId: text(comment.targetId, 80),
          body: typeof comment.body === 'string' ? comment.body.slice(0, 2000) : '',
          anchor:
            pageId && pageId.length <= 40 && x !== null && y !== null ? { pageId, x, y } : null,
          parentId: nullableText(comment.parentId, 80),
          resolvedAt: isoDate(comment.resolvedAt),
          createdAt: isoDate(comment.createdAt),
        };
      }),
      notifications: list(user.notifications).map((raw) => {
        const notification = record(raw);
        const payload = record(notification.payload);
        const href =
          typeof payload.href === 'string' &&
          payload.href.length <= 500 &&
          payload.href.startsWith('/') &&
          !payload.href.startsWith('//') &&
          !payload.href.includes('\\')
            ? payload.href
            : null;
        return {
          id: text(notification.id, 80),
          type: oneOf(notification.type, NOTIFICATION_TYPES, 'COMMENT'),
          title: typeof payload.title === 'string' ? payload.title.slice(0, 300) : '',
          body: typeof payload.body === 'string' ? payload.body.slice(0, 1000) : '',
          href,
          readAt: isoDate(notification.readAt),
          createdAt: isoDate(notification.createdAt),
        };
      }),
      oauthAccounts: list(user.oauthAccounts)
        .map((raw) => ({ provider: text(record(raw).provider, 40) }))
        .filter((account) => account.provider),
    },
  };
}
