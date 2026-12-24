import { NameStyle, type Prisma } from '@prisma/client';
import { presentSpec } from '../logos/logo-source';
import { NAME_INCLUDE, toNameDto } from '../names/name.presenter';

/** Relations nécessaires à la présentation d'un projet (type Project du front). */
export const PROJECT_INCLUDE = {
  brief: true,
  chosenName: { include: NAME_INCLUDE },
  // Logo d'aperçu : le favori, sinon le plus récent.
  logos: {
    orderBy: [{ isFavorite: 'desc' }, { createdAt: 'desc' }],
    take: 1,
    select: { versions: { orderBy: { number: 'desc' }, take: 1, select: { spec: true } } },
  },
  website: { select: { published: true } },
  _count: {
    select: {
      logos: true,
      signatures: true,
      brandKits: true,
      slogans: { where: { isChosen: true } },
    },
  },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof PROJECT_INCLUDE }>;

/**
 * Brief relu pour l'affichage : mêmes bornes que le DTO d'écriture. Un champ
 * corrompu en base (liste démesurée, langue/style inconnu, longueur absurde)
 * est écarté ou ramené à un repli vide au lieu de casser l'éditeur du projet
 * (values.map, languages.includes…). L'écriture reste validée par BriefDto.
 */
export function toBriefDto(brief: NonNullable<ProjectRow['brief']>) {
  const fields = brief as unknown as Record<string, unknown>;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.length <= max ? value : '';
  const tags = (value: unknown, maxItems: number) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && !!item.trim() && item.length <= 40).slice(0, maxItems)
      : [];
  const languages = Array.isArray(fields.languages)
    ? [...new Set(fields.languages.filter((item): item is string => item === 'fr' || item === 'en'))]
    : [];
  const styles = Object.values(NameStyle) as string[];
  const nameStyles = Array.isArray(fields.nameStyles)
    ? [...new Set(fields.nameStyles.filter((item): item is NameStyle => typeof item === 'string' && styles.includes(item)))]
    : [];
  return {
    sector: text(fields.sector, 120),
    mission: text(fields.mission, 500),
    values: tags(fields.values, 10),
    audience: text(fields.audience, 300),
    languages: languages.length ? languages : ['fr'],
    nameStyles,
    maxLength:
      Number.isInteger(fields.maxLength) && (fields.maxLength as number) >= 3 && (fields.maxLength as number) <= 30
        ? (fields.maxLength as number)
        : null,
    mustInclude: tags(fields.mustInclude, 10),
    mustAvoid: tags(fields.mustAvoid, 20),
    tone: text(fields.tone, 40),
  };
}

/** Projet avec l'avancement du parcours (§2.1) et l'aperçu de son logo. */
export function toProjectDto(project: ProjectRow, userId: string) {
  const { brief, chosenName, logos, website, _count, ...rest } = project;
  return {
    ...rest,
    brief: brief && toBriefDto(brief),
    chosenName: chosenName && toNameDto(chosenName, userId),
    progress: {
      brief: !!brief,
      name: !!chosenName,
      logo: _count.logos > 0,
      signatures: _count.signatures > 0 || _count.slogans > 0,
      kit: _count.brandKits > 0,
      site: !!website?.published,
    },
    // Même règle que la liste des logos : spec corrompue = spec par défaut,
    // jamais la valeur brute relue en base dans l'aperçu du projet.
    previewSpec: logos[0]?.versions[0] ? presentSpec(logos[0].versions[0].spec) : null,
  };
}

/**
 * Entrée d'historique du projet relue pour l'affichage : acteur, libellé et
 * code bornés (le libellé peut contenir un nom saisi par l'utilisateur),
 * code inconnu jamais exposé tel quel, date en ISO. Aucun autre champ du
 * journal (avant/après, IP, identifiants internes) ne sort.
 */
export function toActivityDto(entry: {
  id: unknown;
  actor: unknown;
  action: unknown;
  code: unknown;
  createdAt: unknown;
}) {
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.length <= max ? value : '';
  const createdAt =
    entry.createdAt instanceof Date && !Number.isNaN(entry.createdAt.getTime())
      ? entry.createdAt.toISOString()
      : text(entry.createdAt, 40) && !Number.isNaN(Date.parse(entry.createdAt as string))
        ? (entry.createdAt as string)
        : '';
  return {
    id: text(entry.id, 80),
    actor: text(entry.actor, 120) || 'Système',
    action: text(entry.action, 300),
    code:
      typeof entry.code === 'string' && /^[a-z]+\.[a-z]+$/.test(entry.code) && entry.code.length <= 40
        ? entry.code
        : '',
    createdAt,
  };
}
