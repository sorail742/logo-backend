import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import opentype from 'opentype.js';

// Bibliothèque interne de polices (§5.5), licence OFL. Le manifeste vit dans assets/fonts ;
// les fichiers WOFF viennent des paquets npm @fontsource déclarés en dépendances (résolus
// depuis node_modules, aucun binaire à versionner), avec repli sur assets/fonts pour les
// familles historiques déjà présentes dans le dépôt. Le texte des logos est converti en
// tracés à partir de ces fichiers : l'export s'affiche sans la police installée.

export type FontCategory = 'sans' | 'serif' | 'display' | 'condensed' | 'script' | 'mono';

export interface LibraryFont {
  id: string;
  name: string;
  category: FontCategory;
  license: 'OFL';
  /** Paquet source, ex. @fontsource/montserrat@5.3.0. */
  source: string;
  weights: number[];
  /** Hauteurs au-dessus et au-dessous de la ligne de base, en em (lignes de texte du Studio). */
  ascent: number;
  descent: number;
  /** Fichiers par graisse : sous-ensemble latin puis latin étendu. */
  files: Record<string, string[]>;
}

export const FONTS_DIR = join(__dirname, '..', '..', 'assets', 'fonts');

/** Police de repli pour les caractères absents, et police des slogans sous le logo. */
export const FALLBACK_FONT = 'montserrat';

export const FONTS: LibraryFont[] = JSON.parse(
  readFileSync(join(FONTS_DIR, 'manifest.json'), 'utf8'),
) as LibraryFont[];

const byId = new Map(FONTS.map((f) => [f.id, f]));

/** Paquet @fontsource propriétaire de chaque fichier du manifeste. */
const packageByFile = new Map<string, string>();
for (const font of FONTS) {
  const pkg = /^@fontsource\/([a-z0-9-]+)@/.exec(font.source)?.[1];
  if (!pkg) continue;
  for (const files of Object.values(font.files)) {
    for (const file of files) packageByFile.set(file, pkg);
  }
}

/**
 * Chemin réel d'un fichier du manifeste : d'abord le paquet @fontsource installé
 * (node_modules, présent en production car dépendance directe), sinon assets/fonts.
 */
export function fontFilePath(file: string): string {
  const pkg = packageByFile.get(file);
  if (pkg) {
    const installed = join(__dirname, '..', '..', 'node_modules', '@fontsource', pkg, 'files', file);
    if (existsSync(installed)) return installed;
  }
  return join(FONTS_DIR, file);
}
const loaded = new Map<string, opentype.Font>();

export function getFont(id: string): LibraryFont {
  return byId.get(id) ?? byId.get(FALLBACK_FONT)!;
}

export function isLibraryFont(id: string) {
  return byId.has(id);
}

/** Police personnalisée importée par l'utilisateur, référencée « custom:<id> ». */
export const CUSTOM_FONT_PREFIX = 'custom:';
export type CustomFontFormat = 'ttf' | 'otf' | 'woff';

export function isCustomFontId(id: string) {
  return /^custom:[\w-]{1,40}$/.test(id);
}

/** Métriques de ligne communes front/serveur pour une police importée. */
export const CUSTOM_FONT_ASCENT = 0.95;
export const CUSTOM_FONT_DESCENT = 0.25;

const customCache = new Map<string, opentype.Font | null>();

/** Format réel d'après les octets de tête, jamais d'après l'extension annoncée. */
export function customFontFormat(bytes: Buffer): CustomFontFormat | null {
  if (bytes.length < 4) return null;
  const magic = bytes.subarray(0, 4).toString('latin1');
  if (magic === 'wOFF') return 'woff';
  if (magic === 'OTTO') return 'otf';
  if (magic === 'true' || magic === 'typ1' || bytes.readUInt32BE(0) === 0x00010000) return 'ttf';
  return null;
}

/**
 * Analyse une police importée (data URL bornée par design-doc) : signature
 * vérifiée, fichier réellement parsé par opentype.js, glyphes présents.
 * Retourne null si le fichier est illisible ou n'est pas une police TTF,
 * OTF ou WOFF. Résultat mis en cache borné par empreinte du contenu.
 */
export function parseCustomFont(src: string): { font: opentype.Font; format: CustomFontFormat } | null {
  const match = /^data:font\/(ttf|otf|woff);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (!match) return null;
  const key = createHash('sha256').update(src).digest('hex');
  const cached = customCache.get(key);
  if (cached !== undefined) {
    return cached ? { font: cached, format: match[1] as CustomFontFormat } : null;
  }
  let parsed: opentype.Font | null = null;
  let format: CustomFontFormat | null = null;
  try {
    const bytes = Buffer.from(match[2], 'base64');
    format = customFontFormat(bytes);
    if (format && format === match[1]) {
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const font = opentype.parse(buffer);
      if (font.unitsPerEm > 0 && font.glyphs.length > 1) parsed = font;
    }
  } catch {
    parsed = null;
  }
  if (customCache.size >= 16) customCache.clear();
  customCache.set(key, parsed);
  return parsed && format ? { font: parsed, format } : null;
}

/** Plus proche graisse disponible. */
export function closestWeight(id: string, weight: number) {
  if (isCustomFontId(id)) return 400;
  const { weights } = getFont(id);
  return weights.reduce(
    (best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best),
    weights[0],
  );
}

function load(file: string) {
  let font = loaded.get(file);
  if (!font) {
    font = opentype.loadSync(fontFilePath(file));
    loaded.set(file, font);
  }
  return font;
}

/** Vrai si le fichier de police contient le caractère (choix du sous-ensemble dans un PDF). */
export function fileHasGlyph(file: string, char: string) {
  return load(file).charToGlyphIndex(char) > 0;
}

/** Fichiers à essayer pour chaque caractère : la police demandée, puis la police de repli. */
function fontChain(id: string, weight: number): opentype.Font[] {
  const font = getFont(id);
  const files = [...font.files[String(closestWeight(font.id, weight))]];
  if (font.id !== FALLBACK_FONT) {
    files.push(...getFont(FALLBACK_FONT).files[String(closestWeight(FALLBACK_FONT, weight))]);
  }
  return files.map(load);
}

export interface TextStyle {
  fontId: string;
  /** Police importée déjà parsée (fontId « custom:<id> ») ; repli bibliothèque ensuite. */
  customFont?: opentype.Font;
  weight: number;
  size: number;
  /** Espacement ajouté entre deux caractères, en px. */
  letterSpacing?: number;
}

export interface ShapedText {
  width: number;
  /** Hauteur des capitales au-dessus de la ligne de base, en px. */
  capHeight: number;
  /** Tracé SVG du texte, ligne de base en `baseline`, ancré à gauche, au centre ou à droite. */
  toPath(x: number, baseline: number, anchor?: 'start' | 'middle' | 'end'): string;
  /**
   * Glyphes un à un, chacun centré sur l'origine et posé sur la ligne de base : `x` est le
   * centre du glyphe dans la ligne (texte le long d'un arc, cachets).
   */
  glyphs(): { x: number; d: string }[];
}

/** Met en forme une ligne de texte (crénage, repli par caractère) et la convertit en tracés. */
export function shapeText(text: string, style: TextStyle): ShapedText {
  const chain = style.customFont
    ? [style.customFont, ...fontChain(FALLBACK_FONT, style.weight)]
    : fontChain(style.fontId, style.weight);
  const primary = chain[0];
  const spacing = style.letterSpacing ?? 0;
  const glyphs: { font: opentype.Font; glyph: opentype.Glyph; x: number; advance: number }[] = [];

  let x = 0;
  let previous: { font: opentype.Font; glyph: opentype.Glyph } | null = null;
  for (const char of Array.from(text)) {
    const font = chain.find((f) => f.charToGlyphIndex(char) > 0) ?? primary;
    const glyph = font.charToGlyph(char);
    const scale = style.size / font.unitsPerEm;
    if (previous) {
      x += spacing;
      if (previous.font === font) x += font.getKerningValue(previous.glyph, glyph) * scale;
    }
    glyphs.push({ font, glyph, x, advance: (glyph.advanceWidth ?? 0) * scale });
    x += (glyph.advanceWidth ?? 0) * scale;
    previous = { font, glyph };
  }

  const os2 = (primary.tables as { os2?: { sCapHeight?: number } }).os2;
  const capHeight =
    ((os2?.sCapHeight || primary.unitsPerEm * 0.7) / primary.unitsPerEm) * style.size;
  const width = x;

  return {
    width,
    capHeight,
    toPath(originX, baseline, anchor = 'start') {
      const offset = { start: 0, middle: width / 2, end: width }[anchor];
      const start = originX - offset;
      return glyphs
        .map(({ glyph, x: gx }) => glyph.getPath(start + gx, baseline, style.size).toPathData(2))
        .filter(Boolean)
        .join('');
    },
    glyphs() {
      return glyphs.map(({ glyph, x: gx, advance }) => ({
        x: gx + advance / 2,
        d: glyph.getPath(-advance / 2, 0, style.size).toPathData(2),
      }));
    },
  };
}
