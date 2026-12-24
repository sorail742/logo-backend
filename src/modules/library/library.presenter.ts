/**
 * Bibliothèque relue pour l'affichage : les modèles viennent de la base
 * (contenu JSON libre, champs hors contrat), le manifeste des polices d'un
 * fichier et les capacités de la configuration. Seuls les champs du
 * contrat sortent, bornés ; une catégorie ou un type inconnu retombe sur
 * un repli sûr, un contenu illisible ou démesuré devient un objet vide —
 * jamais un champ interne ni une valeur inventée.
 */
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};

const FONT_CATEGORIES = ['sans', 'serif', 'display', 'condensed', 'script', 'mono'] as const;
const TEMPLATE_KINDS = ['EMAIL_SIGNATURE', 'STAMP', 'BRAND_GUIDE'] as const;
/** Un modèle réel tient en quelques réglages (layout, shape) : très loin de 10 Ko. */
const MAX_TEMPLATE_CONTENT_BYTES = 10_000;

/** Police de la bibliothèque (type LibraryFont du front + graisses bornées). */
export function toFontDto(raw: unknown) {
  const font = asRow(raw);
  const weights = Array.isArray(font.weights)
    ? font.weights
        .filter(
          (w): w is number =>
            Number.isInteger(w) && (w as number) >= 100 && (w as number) <= 1000,
        )
        .slice(0, 12)
    : [];
  return {
    id: sliced(font.id, 60),
    name: sliced(font.name, 120),
    category: oneOf(font.category, FONT_CATEGORIES, 'sans'),
    license: 'OFL' as const,
    weights,
    isActive: true,
  };
}

/** Ressources activées : booléens stricts, fournisseur borné, rien d'autre. */
export function toCapabilitiesDto(raw: unknown) {
  const caps = asRow(raw);
  const ai = asRow(caps.aiImages);
  return {
    aiImages: {
      provider: sliced(ai.provider, 60),
      // Repli restrictif : sans preuve du contraire, c'est de la démonstration.
      demo: ai.demo !== false,
    },
    photos: caps.photos === true,
    cutout: caps.cutout === true,
  };
}

/** Icône de la bibliothèque : tracés bornés, attributs textuels seulement. */
export function toIconDto(raw: unknown) {
  const icon = asRow(raw);
  const node = Array.isArray(icon.node)
    ? icon.node.slice(0, 32).flatMap((entry) => {
        if (!Array.isArray(entry) || entry.length !== 2) return [];
        const [tag, attrs] = entry as [unknown, unknown];
        // Formes SVG seulement : jamais un élément actif (script, image, lien).
        if (
          typeof tag !== 'string' ||
          !['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse'].includes(tag)
        )
          return [];
        const cleanAttrs: Record<string, string> = {};
        for (const [key, value] of Object.entries(asRow(attrs)).slice(0, 12)) {
          if (
            ['d', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'rx', 'ry', 'width', 'height', 'points'].includes(key) &&
            typeof value === 'string' &&
            value.length <= 2000
          )
            cleanAttrs[key] = value;
        }
        return [[tag, cleanAttrs] as [string, Record<string, string>]];
      })
    : [];
  return {
    id: sliced(icon.id, 60),
    tags: Array.isArray(icon.tags)
      ? icon.tags
          .filter((t): t is string => typeof t === 'string' && t.length <= 60)
          .slice(0, 12)
      : [],
    license: 'ISC' as const,
    node,
  };
}

/** Modèle de la bibliothèque : contenu JSON borné, aucun champ interne. */
export function toTemplateDto(raw: unknown) {
  const template = asRow(raw);
  let content: Row = {};
  const rawContent = asRow(template.content);
  try {
    if (JSON.stringify(rawContent).length <= MAX_TEMPLATE_CONTENT_BYTES) content = rawContent;
  } catch {
    content = {};
  }
  return {
    id: sliced(template.id, 80),
    key:
      typeof template.key === 'string' && template.key.length <= 60 ? template.key : null,
    kind: oneOf(template.kind, TEMPLATE_KINDS, 'EMAIL_SIGNATURE'),
    name: sliced(template.name, 120),
    content,
    isActive: template.isActive === true,
  };
}
