/**
 * Site relu pour l'affichage : le contenu était validé, mais l'enveloppe
 * (adresse, vues, médias), les messages reçus et l'identité partaient
 * bruts de la base — textes démesurés, compteurs négatifs, type d'image
 * inconnu, SVG sans borne. Seuls les champs du contrat front sortent,
 * bornés aux mêmes limites que l'écriture (websites.dto.ts) ; jamais la
 * page publiée (`html`) ni la clé de stockage d'un média.
 */
type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const nullable = (value: unknown, max: number) => {
  const text = sliced(value, max);
  return text ? text : null;
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
const count = (value: unknown, max: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : 0;
const isoOrNull = (value: unknown) => {
  const date =
    value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};
/** Lien calculé par le serveur : http(s) borné, sinon vide (jamais un schéma quelconque). */
const link = (value: unknown) => {
  const text = sliced(value, 2048);
  return /^https?:\/\//.test(text) ? text : '';
};
const hexOr = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : fallback;

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
/** Taille maximale d'une image de site (MAX_MEDIA_BYTES du service). */
const MAX_MEDIA_BYTES = 4 * 1024 * 1024;

/** Image du site (type WebsiteMedia du front) : ni clé de stockage, ni identifiant de ligne parent. */
export function toWebsiteMediaDto(raw: unknown, url: string) {
  const media = asRow(raw);
  return {
    id: sliced(media.id, 80),
    url: link(url),
    alt: sliced(media.alt, 160),
    mimeType: oneOf(media.mimeType, MEDIA_TYPES, 'image/png'),
    sizeBytes: count(media.sizeBytes, MAX_MEDIA_BYTES),
  };
}

/** Message du formulaire de contact, borné comme à la réception (SiteMessageDto). */
export function toWebsiteMessageDto(raw: unknown) {
  const message = asRow(raw);
  return {
    id: sliced(message.id, 80),
    websiteId: sliced(message.websiteId, 80),
    name: sliced(message.name, 120),
    email: nullable(message.email, 200),
    phone: nullable(message.phone, 40),
    message: sliced(message.message, 4000),
    readAt: isoOrNull(message.readAt),
    createdAt: isoOrNull(message.createdAt) ?? '',
  };
}

const asset = (raw: unknown) => {
  const value = asRow(raw);
  const dimension = (entry: unknown) =>
    typeof entry === 'number' && Number.isFinite(entry) && entry >= 0 && entry <= 10_000
      ? entry
      : 0;
  return {
    svg: sliced(value.svg, 5_000_000),
    width: dimension(value.width),
    height: dimension(value.height),
  };
};
const assetSet = (raw: unknown) => {
  const set = asRow(raw);
  return { color: asset(set.color), white: asset(set.white), black: asset(set.black) };
};

/** Identité du site pour l'aperçu : logo et symbole bornés, couleurs hexadécimales. */
export function toWebsiteBrandDto(raw: unknown) {
  const brand = asRow(raw);
  const assets = asRow(brand.assets);
  const colors = asRow(assets.colors);
  return {
    name: sliced(brand.name, 200),
    logoId: sliced(brand.logoId, 80),
    assets: {
      logo: assetSet(assets.logo),
      mark: assetSet(assets.mark),
      colors: {
        primary: hexOr(colors.primary, '#111827'),
        secondary: hexOr(colors.secondary, '#f59e0b'),
        background: hexOr(colors.background, '#ffffff'),
      },
      name: sliced(assets.name, 200),
    },
  };
}

/**
 * Enveloppe du site (hors contenu, validé par le schéma partagé) : adresse
 * à sa forme canonique, booléens stricts, compteurs jamais négatifs,
 * liens calculés bornés, dates ISO. `computed` porte ce que le service
 * seul connaît (liens, non-lus, logo affiché, offre).
 */
export function presentWebsiteEnvelope(
  raw: unknown,
  computed: {
    url: string;
    formUrl: string;
    assetsUrl: string;
    unreadMessages: unknown;
    displayedLogoId: unknown;
    free: unknown;
    dirty: unknown;
  },
) {
  const site = asRow(raw);
  const slug = sliced(site.slug, 48);
  return {
    id: sliced(site.id, 80),
    projectId: sliced(site.projectId, 80),
    slug: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : '',
    logoId: nullable(site.logoId, 80),
    published: site.published === true,
    publishedAt: isoOrNull(site.publishedAt),
    dirty: computed.dirty === true,
    views: count(site.views, Number.MAX_SAFE_INTEGER),
    url: link(computed.url),
    formUrl: link(computed.formUrl),
    assetsUrl: link(computed.assetsUrl),
    unreadMessages: count(computed.unreadMessages, Number.MAX_SAFE_INTEGER),
    displayedLogoId: nullable(computed.displayedLogoId, 80),
    free: computed.free !== false,
    createdAt: isoOrNull(site.createdAt) ?? '',
    updatedAt: isoOrNull(site.updatedAt) ?? '',
  };
}
