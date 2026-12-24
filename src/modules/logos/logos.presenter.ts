/** Variantes connues d'un logo (LOGO-20), dans l'ordre d'affichage. */
const VARIANT_IDS = ['color', 'black', 'white', 'icon', 'horizontal', 'vertical'] as const;

/**
 * Variantes d'un logo relues avant envoi : identifiant connu seulement,
 * doublons écartés, nom de fichier en slug borné, SVG borné comme celui
 * d'une version (5 Mo) et commençant bien par <svg — une variante hors
 * forme est écartée plutôt qu'envoyée telle quelle à l'éditeur.
 */
export function toLogoVariantsDto(raw: { versionId: unknown; variants: unknown }) {
  const seen = new Set<string>();
  const variants = (Array.isArray(raw.variants) ? raw.variants.slice(0, 12) : []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const variant = entry as Record<string, unknown>;
    if (
      typeof variant.id !== 'string' ||
      !(VARIANT_IDS as readonly string[]).includes(variant.id) ||
      seen.has(variant.id) ||
      typeof variant.svg !== 'string' ||
      variant.svg.length > 5_000_000 ||
      !variant.svg.trimStart().startsWith('<svg')
    ) {
      return [];
    }
    seen.add(variant.id);
    return [
      {
        id: variant.id,
        file:
          typeof variant.file === 'string' && /^[a-z0-9-]{1,40}$/.test(variant.file)
            ? variant.file
            : variant.id,
        dark: variant.dark === true,
        svg: variant.svg,
      },
    ];
  });
  return {
    versionId:
      typeof raw.versionId === 'string' && raw.versionId.length <= 80 ? raw.versionId : '',
    variants,
  };
}
