import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import opentype from 'opentype.js';
import fontkit from 'fontkit';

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
export type CustomFontFormat = 'ttf' | 'otf' | 'woff' | 'woff2';

export function isCustomFontId(id: string) {
  return /^custom:[\w-]{1,40}$/.test(id);
}

/** Métriques de ligne communes front/serveur pour une police importée. */
export const CUSTOM_FONT_ASCENT = 0.95;
export const CUSTOM_FONT_DESCENT = 0.25;

/** Police prête à mettre en forme : bibliothèque, importée TTF/OTF/WOFF ou WOFF2. */
export interface GlyphFont {
  unitsPerEm: number;
  capHeightUnits: number;
  hasChar(char: string): boolean;
  glyph(char: string): { advanceWidth: number; path(x: number, baseline: number, size: number): string };
  kerning(previous: string, char: string): number;
}

function opentypeGlyphFont(font: opentype.Font): GlyphFont {
  const os2 = (font.tables as { os2?: { sCapHeight?: number } }).os2;
  return {
    unitsPerEm: font.unitsPerEm,
    capHeightUnits: os2?.sCapHeight || font.unitsPerEm * 0.7,
    hasChar: (char) => font.charToGlyphIndex(char) > 0,
    glyph: (char) => {
      const glyph = font.charToGlyph(char);
      return {
        advanceWidth: glyph.advanceWidth ?? 0,
        path: (x, baseline, size) => glyph.getPath(x, baseline, size).toPathData(2),
      };
    },
    kerning: (previous, char) => font.getKerningValue(font.charToGlyph(previous), font.charToGlyph(char)),
  };
}

/** WOFF2 (brotli, tables transformées) : fontkit décompresse et donne les tracés réels. */
function woff2GlyphFont(bytes: Buffer): GlyphFont | null {
  try {
    const font = fontkit.create(bytes);
    if (!font || typeof font.glyphForCodePoint !== 'function') return null;
    if (!(font.unitsPerEm > 0) || !(font.numGlyphs > 1)) return null;
    const num = (v: number) => Math.round(v * 100) / 100;
    return {
      unitsPerEm: font.unitsPerEm,
      capHeightUnits: font.capHeight || font.unitsPerEm * 0.7,
      hasChar: (char) => font.hasGlyphForCodePoint(char.codePointAt(0) ?? 0),
      glyph: (char) => {
        const glyph = font.glyphForCodePoint(char.codePointAt(0) ?? 0);
        return {
          advanceWidth: glyph.advanceWidth ?? 0,
          path: (x, baseline, size) => {
            const scale = size / font.unitsPerEm;
            const px = (v: number) => num(x + v * scale);
            const py = (v: number) => num(baseline - v * scale);
            let d = '';
            for (const cmd of glyph.path.commands) {
              const a = cmd.args;
              if (cmd.command === 'moveTo') d += `M${px(a[0])} ${py(a[1])}`;
              else if (cmd.command === 'lineTo') d += `L${px(a[0])} ${py(a[1])}`;
              else if (cmd.command === 'quadraticCurveTo') d += `Q${px(a[0])} ${py(a[1])} ${px(a[2])} ${py(a[3])}`;
              else if (cmd.command === 'bezierCurveTo') d += `C${px(a[0])} ${py(a[1])} ${px(a[2])} ${py(a[3])} ${px(a[4])} ${py(a[5])}`;
              else if (cmd.command === 'closePath') d += 'Z';
            }
            return d;
          },
        };
      },
      kerning: () => 0,
    };
  } catch {
    return null;
  }
}

const customCache = new Map<string, GlyphFont | null>();

/** Format réel d'après les octets de tête, jamais d'après l'extension annoncée. */
export function customFontFormat(bytes: Buffer): CustomFontFormat | null {
  if (bytes.length < 4) return null;
  const magic = bytes.subarray(0, 4).toString('latin1');
  if (magic === 'wOFF') return 'woff';
  if (magic === 'wOF2') return 'woff2';
  if (magic === 'OTTO') return 'otf';
  if (magic === 'true' || magic === 'typ1' || bytes.readUInt32BE(0) === 0x00010000) return 'ttf';
  return null;
}

/**
 * Analyse une police importée (data URL bornée par design-doc) : signature
 * vérifiée, fichier réellement parsé par opentype.js, glyphes présents.
 * Retourne null si le fichier est illisible ou n'est pas une police TTF,
 * OTF, WOFF ou WOFF2. Résultat mis en cache borné par empreinte du contenu.
 */
export function parseCustomFont(src: string): { font: GlyphFont; format: CustomFontFormat } | null {
  const match = /^data:font\/(ttf|otf|woff2?);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (!match) return null;
  const key = createHash('sha256').update(src).digest('hex');
  const cached = customCache.get(key);
  if (cached !== undefined) {
    return cached ? { font: cached, format: match[1] as CustomFontFormat } : null;
  }
  let parsed: GlyphFont | null = null;
  let format: CustomFontFormat | null = null;
  try {
    const bytes = Buffer.from(match[2], 'base64');
    format = customFontFormat(bytes);
    if (format && format === match[1]) {
      if (format === 'woff2') {
        parsed = woff2GlyphFont(bytes);
      } else {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const font = opentype.parse(buffer);
        if (font.unitsPerEm > 0 && font.glyphs.length > 1) parsed = opentypeGlyphFont(font);
      }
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
  customFont?: GlyphFont;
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
  const chain: GlyphFont[] = style.customFont
    ? [style.customFont, ...fontChain(FALLBACK_FONT, style.weight).map(opentypeGlyphFont)]
    : fontChain(style.fontId, style.weight).map(opentypeGlyphFont);
  const primary = chain[0];
  const spacing = style.letterSpacing ?? 0;
  const glyphs: { glyph: ReturnType<GlyphFont['glyph']>; x: number; advance: number }[] = [];

  let x = 0;
  let previous: { font: GlyphFont; char: string } | null = null;
  for (const char of Array.from(text)) {
    const font = chain.find((f) => f.hasChar(char)) ?? primary;
    const glyph = font.glyph(char);
    const scale = style.size / font.unitsPerEm;
    if (previous) {
      x += spacing;
      if (previous.font === font) x += font.kerning(previous.char, char) * scale;
    }
    glyphs.push({ glyph, x, advance: glyph.advanceWidth * scale });
    x += glyph.advanceWidth * scale;
    previous = { font, char };
  }

  const capHeight = (primary.capHeightUnits / primary.unitsPerEm) * style.size;
  const width = x;

  return {
    width,
    capHeight,
    toPath(originX, baseline, anchor = 'start') {
      const offset = { start: 0, middle: width / 2, end: width }[anchor];
      const start = originX - offset;
      return glyphs
        .map(({ glyph, x: gx }) => glyph.path(start + gx, baseline, style.size))
        .filter(Boolean)
        .join('');
    },
    glyphs() {
      return glyphs.map(({ glyph, x: gx, advance }) => ({
        x: gx + advance / 2,
        d: glyph.path(-advance / 2, 0, style.size),
      }));
    },
  };
}
