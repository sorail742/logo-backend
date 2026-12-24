import type { BrandKit, LogoEngine, Prisma } from '@prisma/client';
import {
  paletteColor,
  type KitContent,
  type KitFont,
  type KitPaletteColor,
  type PaletteRole,
} from '../../render/brand-kit';

/** Version de logo d'un kit : spec pour le rendu, SVG d'origine pour un logo importé. */
export interface KitLogo {
  spec: Prisma.JsonValue;
  svg: string | null;
}

/** Liens de téléchargement en cours de validité (URL signées), null sans fichier ou sans droit. */
export interface KitFiles {
  guidePdfUrl: string | null;
  zipUrl: string | null;
}

const ENTITY_TYPES = ['ASSOCIATION', 'APPLICATION', 'PLATFORM', 'COMPANY', 'EVENT', 'OTHER'];

/**
 * Contenu figé d'un kit relu en base ; un kit antérieur à l'instantané a un
 * contenu vide. Un champ hors forme (type inattendu, texte démesuré, type
 * d'entité inconnu) est écarté : les replis existants reprennent alors le
 * projet au lieu de casser la page du kit, la charte ou le slug d'archive.
 * Bornes larges au-dessus des limites d'écriture (titre 120, nom 40).
 */
export function parseKitContent(raw: Prisma.JsonValue): Partial<KitContent> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const stored = raw as Record<string, unknown>;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim() && value.length <= max ? value : undefined;
  const nullable = (value: unknown, max: number) =>
    value === null ? null : text(value, max);
  const content: Partial<KitContent> = {};
  const name = text(stored.name, 200);
  if (name !== undefined) content.name = name;
  const acronym = nullable(stored.acronym, 60);
  if (acronym !== undefined) content.acronym = acronym;
  const meaning = nullable(stored.meaning, 500);
  if (meaning !== undefined) content.meaning = meaning;
  if (typeof stored.entityType === 'string' && ENTITY_TYPES.includes(stored.entityType)) {
    content.entityType = stored.entityType;
  }
  const slogan = nullable(stored.slogan, 500);
  if (slogan !== undefined) content.slogan = slogan;
  const devise = nullable(stored.devise, 500);
  if (devise !== undefined) content.devise = devise;
  const mission = nullable(stored.mission, 500);
  if (mission !== undefined) content.mission = mission;
  return content;
}

const PALETTE_ROLES: PaletteRole[] = ['primary', 'secondary', 'text', 'background'];

/**
 * Palette relue en base : une entrée hors forme (hex invalide, rôle inconnu)
 * est écartée au lieu de casser la page du kit ou la charte ; rgb/cmyk sont
 * recalculés depuis le hex pour rester cohérents. Borne large (4 rôles en réel).
 */
export function parseKitPalette(raw: Prisma.JsonValue): KitPaletteColor[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 16).flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const color = entry as Record<string, unknown>;
    if (typeof color.hex !== 'string' || !/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color.hex.trim())) return [];
    if (!PALETTE_ROLES.includes(color.role as PaletteRole)) return [];
    return [paletteColor(color.hex, color.role as PaletteRole)];
  });
}

/** Polices relues en base : entrées hors forme écartées, longueurs bornées (2 en réel). */
export function parseKitFonts(raw: Prisma.JsonValue): KitFont[] {
  if (!Array.isArray(raw)) return [];
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.trim() && value.length <= max ? value : null;
  return raw.slice(0, 8).flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const font = entry as Record<string, unknown>;
    const id = text(font.id, 80);
    const name = text(font.name, 120);
    const license = text(font.license, 200);
    return id && name && license ? [{ id, name, license }] : [];
  });
}

/** Kit de marque (type BrandKit du front) ; le hachage du mot de passe n'est jamais exposé. */
export function toBrandKitDto(
  kit: BrandKit,
  logo: KitLogo | null,
  files: KitFiles,
  extra: { guideCost: number },
) {
  const content = parseKitContent(kit.content);
  return {
    id: kit.id,
    projectId: kit.projectId,
    version: kit.version,
    name: content.name ?? null,
    acronym: content.acronym ?? null,
    meaning: content.meaning ?? null,
    devise: content.devise ?? null,
    mission: content.mission ?? null,
    palette: parseKitPalette(kit.palette),
    fonts: parseKitFonts(kit.fonts),
    logoSpec: logo?.spec ?? null,
    logoSvg: logo?.svg ?? null,
    slogan: content.slogan ?? null,
    shareToken: kit.shareToken,
    shareExpiresAt: kit.shareExpiresAt,
    hasPassword: !!kit.sharePasswordHash,
    guidePdfUrl: files.guidePdfUrl,
    zipUrl: files.zipUrl,
    guideCost: extra.guideCost,
    restoredFrom: kit.restoredFrom,
    createdAt: kit.createdAt,
  };
}

/** Logo importé non retravaillé : son SVG d'origine fait foi (même règle que logoSource). */
export function kitLogo(version: {
  number: number;
  spec: Prisma.JsonValue;
  svg: string;
  logo: { engine: LogoEngine };
}): KitLogo {
  const original = version.logo.engine === 'UPLOAD' && version.number === 1;
  return { spec: version.spec, svg: original ? version.svg : null };
}
