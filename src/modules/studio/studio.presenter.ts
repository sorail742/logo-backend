import type { StudioDesign } from '@prisma/client';

/** Création sans son document (listes). */
export function toStudioSummary({ doc: _doc, createdById: _by, ...design }: StudioDesign) {
  return design;
}

/** Création complète (type StudioDesign du front). */
export function toStudioDesign({ createdById: _by, ...design }: StudioDesign) {
  return design;
}

/**
 * Résultats des aides IA du Studio relus avant envoi : mêmes bornes que les
 * services (traduction 80 textes de 1 000, écriture 2 000, masque PNG en
 * data URL borné comme l'image de 4 Mo, coût entier). Le badge est honnête :
 * « groq » seulement avec un vrai `demo: false`, sinon repli local étiqueté.
 * Un texte traduit manquant ou illisible garde le texte d'origine (jamais un
 * vide qui effacerait l'élément à l'application), aucun champ de plus.
 */
const MAX_MASK_CHARS = Math.ceil(4_000_000 * 1.4) + 64;
const MASK_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function aiBadge(raw: Record<string, unknown>): { provider: 'groq' | 'local'; demo: boolean } {
  const real = raw.provider === 'groq' && raw.demo === false;
  return real ? { provider: 'groq', demo: false } : { provider: 'local', demo: true };
}

export function toStudioTranslateDto(raw: unknown, originals: string[]) {
  const result = asRecord(raw);
  const texts = Array.isArray(result.texts) ? result.texts : [];
  return {
    texts: originals.slice(0, 80).map((original, i) => {
      const text = texts[i];
      return typeof text === 'string' && text.trim() ? text.slice(0, 1000) : original.slice(0, 1000);
    }),
    ...aiBadge(result),
  };
}

export function toStudioWritingDto(raw: unknown, original: string) {
  const result = asRecord(raw);
  const text = typeof result.text === 'string' && result.text.trim() ? result.text : original;
  return { text: text.slice(0, 2000), ...aiBadge(result) };
}

export function toStudioCutoutDto(raw: unknown) {
  const result = asRecord(raw);
  const mask =
    typeof result.mask === 'string' && result.mask.length <= MAX_MASK_CHARS && MASK_DATA_URL.test(result.mask)
      ? result.mask
      : '';
  const cost = result.costCredits;
  return {
    mask,
    costCredits: Number.isInteger(cost) && (cost as number) >= 0 && (cost as number) <= 100 ? (cost as number) : 0,
  };
}
