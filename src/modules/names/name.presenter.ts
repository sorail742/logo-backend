import { CheckKind, CheckStatus, NameStyle, type Prisma } from '@prisma/client';

/** Relations nécessaires à la présentation d'un nom (type NameSuggestion du front). */
export const NAME_INCLUDE = {
  checks: { orderBy: { kind: 'asc' } },
  votes: { select: { userId: true, value: true } },
} satisfies Prisma.NameSuggestionInclude;

type NameRow = Prisma.NameSuggestionGetPayload<{ include: typeof NAME_INCLUDE }>;
type CheckRow = NameRow['checks'][number];

/**
 * Nom et vérifications relus pour l'affichage : mêmes bornes que la
 * génération (valeur 40, signification 400 + forme développée 160, sigle 12,
 * prononciation 80) et que le nettoyage du front. Une valeur corrompue en
 * base (texte démesuré, score hors 0–100, vote autre que ±1, énumération
 * inconnue) est bornée ou ramenée à un repli sûr au lieu de partir telle
 * quelle dans l'écran des noms. L'écriture reste validée par les DTO.
 */
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : '';
const nullableText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : null;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

/** Vérification de disponibilité : lien de vérification manuelle quand il existe. */
export function toCheckDto({ kind, target, status, details, checkedAt }: CheckRow) {
  // Détail relu en base : seul un lien https borné sort, jamais une valeur
  // brute (javascript:, texte démesuré) dans le lien de vérification.
  const extra = (details && typeof details === 'object' ? details : {}) as Record<string, unknown>;
  const link = [extra.url, extra.manualCheck].find(
    (value): value is string => typeof value === 'string' && value.length <= 500 && value.startsWith('https://'),
  );
  return {
    kind: oneOf(kind, Object.values(CheckKind), CheckKind.DOMAIN),
    target: text(target, 200),
    status: oneOf(status, Object.values(CheckStatus), CheckStatus.UNKNOWN),
    url: link,
    checkedAt,
  };
}

/** Nom avec total des votes et vote de l'utilisateur courant (NOM-31). */
export function toNameDto(name: NameRow, userId: string) {
  const fields = name as unknown as Record<string, unknown>;
  const votes = Array.isArray(name.votes) ? name.votes : [];
  const validVotes = votes.filter((v) => v.value === 1 || v.value === -1);
  const myVote = validVotes.find((v) => v.userId === userId)?.value ?? 0;
  return {
    id: text(fields.id, 80),
    projectId: text(fields.projectId, 80),
    // Valeur essentielle à l'écran : bornée par troncature, jamais démesurée.
    value: typeof fields.value === 'string' ? fields.value.slice(0, 120) : '',
    acronym: nullableText(fields.acronym, 40),
    meaning: text(fields.meaning, 600),
    style: oneOf(fields.style, Object.values(NameStyle), NameStyle.DESCRIPTIVE),
    pronunciation: nullableText(fields.pronunciation, 120),
    score:
      Number.isInteger(fields.score) && (fields.score as number) >= 0 && (fields.score as number) <= 100
        ? (fields.score as number)
        : null,
    isFavorite: fields.isFavorite === true,
    isRejected: fields.isRejected === true,
    votes: validVotes.reduce((sum, v) => sum + v.value, 0),
    myVote,
    checks: (Array.isArray(name.checks) ? name.checks.slice(0, 20) : []).map(toCheckDto),
    createdAt: name.createdAt,
  };
}
