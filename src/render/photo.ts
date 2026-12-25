// Retouche photo non destructive : réglages (exposition, tons, couleur, courbes, netteté,
// vignette, grain), recadrage, redressement et détourage d'une image du Studio. Chaque réglage
// est traduit en primitives de filtre SVG : l'éditeur (navigateur) et l'export (resvg, PDF tramé)
// produisent la même image. Même module côté front (src/lib/render/photo.ts).

export interface CurvePoint {
  /** Entrée et sortie, de 0 à 1. */
  x: number;
  y: number;
}

export interface PhotoCurves {
  rgb?: CurvePoint[];
  r?: CurvePoint[];
  g?: CurvePoint[];
  b?: CurvePoint[];
}

export type PhotoTone = 'color' | 'mono' | 'sepia' | 'duotone';

/** Réglages d'une photo ; une valeur absente est neutre. Échelles de -100 à 100 sauf mention. */
export interface PhotoAdjust {
  /** Exposition, en IL (-3 à 3). */
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  whites?: number;
  blacks?: number;
  /** Tons moyens (gamma). */
  brightness?: number;
  temperature?: number;
  tint?: number;
  /** Rotation de teinte, en degrés (-180 à 180). */
  hue?: number;
  saturation?: number;
  vibrance?: number;
  /** Voile mat (0 à 100). */
  fade?: number;
  /** Contraste local. */
  clarity?: number;
  /** Netteté (0 à 100). */
  sharpen?: number;
  /** Flou, en px du document (0 à 100). */
  blur?: number;
  /** Flou focal (tilt-shift) : bande nette, haut et bas flous (0 à 100). */
  tiltShift?: number;
  /** Centre de la bande nette, en % de la hauteur (défaut 50). */
  tiltPosition?: number;
  /** Hauteur de la bande nette, en % de la hauteur (5 à 90, défaut 30). */
  tiltWidth?: number;
  /** Glitch : canaux rouge et bleu décalés, tranches déplacées (0 à 100). */
  glitch?: number;
  /** Postérisation : niveaux de couleur réduits, rendu affiche (0 à 100). */
  posterize?: number;
  /** Pixellisation : grands carrés de couleur, rendu mosaïque (0 à 100). */
  pixelate?: number;
  /** Croquis : contours dessinés sur papier blanc (0 à 100). */
  sketch?: number;
  /** Relief : photo gravée en gris, ombres et lumières sur les contours (0 à 100). */
  emboss?: number;
  /** Solarisation : les tons clairs s'inversent, rendu argentique (0 à 100). */
  solarize?: number;
  /** Seuil : la photo passe en noir pur et blanc pur selon sa luminance (0 à 100). */
  threshold?: number;
  /** Tranches décalées : bandes verticales glissées en alternance (0 à 100). */
  splice?: number;
  /** Lignes télé : bandes horizontales sombres façon vieil écran (0 à 100). */
  scanlines?: number;
  /** Trame de points : photo en points noirs façon journal imprimé (0 à 100). */
  halftone?: number;
  /** Ondulation : la photo ondule comme une surface liquide (0 à 100). */
  warp?: number;
  /** Peinture à l'huile : contours en coups de pinceau, tons en aplats (0 à 100). */
  oilPaint?: number;
  /** Aquarelle : bords qui bavent, couleurs translucides sur papier (0 à 100). */
  watercolor?: number;
  /** Flou de mouvement : traînée horizontale façon vitesse (0 à 100). */
  motionBlur?: number;
  /** Halo lumineux : les tons clairs rayonnent comme un néon (0 à 100). */
  glow?: number;
  /** Thermique : la luminance devient une palette vert profond, vert, ambre, crème (0 à 100). */
  thermal?: number;
  /** Infrarouge : fausses couleurs, le feuillage vire au rouge ambre (0 à 100). */
  infrared?: number;
  /** Nuit américaine : le jour devient une nuit bleutée (0 à 100). */
  night?: number;
  /** Dessin animé : aplats saturés cernés d'encre sombre (0 à 100). */
  cartoon?: number;
  /** Gravure : hachures diagonales croisées selon l'ombre (0 à 100). */
  engraving?: number;
  /** Vitrail : carreaux de verre colorés sertis de plomb sombre (0 à 100). */
  stainedGlass?: number;
  /** Pastel : craies mates sur papier grainé, contours tremblés à la main (0 à 100). */
  pastel?: number;
  /** Pointillisme : points de couleur posés sur papier crème (0 à 100). */
  pointillism?: number;
  /** Broderie : croix de fil coloré cousues sur toile crème (0 à 100). */
  crossStitch?: number;
  /** Risographie : deux encres décalées sur papier crème (0 à 100). */
  risograph?: number;
  /** Cyanotype : tirage bleu profond, lumières en papier crème (0 à 100). */
  cyanotype?: number;
  /** Bogolan : aplats de terre par paliers francs, du brun noir au crème (0 à 100). */
  bogolan?: number;
  /** Linogravure : encre verte taillée à la gouge sur papier crème (0 à 100). */
  linocut?: number;
  /** Batik : aplats de teinture et veines de cire craquelée crème (0 à 100). */
  batik?: number;
  /** Craie sur ardoise : ardoise verte profonde, trait de craie crème poudreux (0 à 100). */
  chalkboard?: number;
  /** Anaglyphe 3D : œil gauche rouge et œil droit cyan décalés, lunettes 3D (0 à 100). */
  anaglyph?: number;
  /** Paillettes dorées : points d'or épars posés sur la photo (0 à 100). */
  glitter?: number;
  /** Pluie : traits d'eau pâles verticaux posés sur la photo (0 à 100). */
  rain?: number;
  /** Neige : flocons blancs doux posés sur la photo (0 à 100). */
  snow?: number;
  /** Confettis : morceaux de papier vert, ambre et crème posés sur la photo (0 à 100). */
  confetti?: number;
  /** Vignette : négative, sombre ; positive, claire. */
  vignette?: number;
  /** Grain argentique (0 à 100). */
  grain?: number;
  tone?: PhotoTone;
  /** Bichromie : couleur des ombres puis des hautes lumières. */
  duotone?: [string, string];
  invert?: boolean;
  curves?: PhotoCurves;
}

export const ADJUST_RANGES = {
  exposure: [-3, 3],
  contrast: [-100, 100],
  highlights: [-100, 100],
  shadows: [-100, 100],
  whites: [-100, 100],
  blacks: [-100, 100],
  brightness: [-100, 100],
  temperature: [-100, 100],
  tint: [-100, 100],
  hue: [-180, 180],
  saturation: [-100, 100],
  vibrance: [-100, 100],
  fade: [0, 100],
  clarity: [-100, 100],
  sharpen: [0, 100],
  blur: [0, 100],
  tiltShift: [0, 100],
  glitch: [0, 100],
  posterize: [0, 100],
  pixelate: [0, 100],
  sketch: [0, 100],
  emboss: [0, 100],
  solarize: [0, 100],
  threshold: [0, 100],
  splice: [0, 100],
  scanlines: [0, 100],
  halftone: [0, 100],
  warp: [0, 100],
  oilPaint: [0, 100],
  watercolor: [0, 100],
  motionBlur: [0, 100],
  glow: [0, 100],
  thermal: [0, 100],
  infrared: [0, 100],
  night: [0, 100],
  cartoon: [0, 100],
  engraving: [0, 100],
  stainedGlass: [0, 100],
  pastel: [0, 100],
  pointillism: [0, 100],
  crossStitch: [0, 100],
  risograph: [0, 100],
  cyanotype: [0, 100],
  bogolan: [0, 100],
  linocut: [0, 100],
  batik: [0, 100],
  chalkboard: [0, 100],
  anaglyph: [0, 100],
  glitter: [0, 100],
  rain: [0, 100],
  snow: [0, 100],
  confetti: [0, 100],
  vignette: [-100, 100],
  grain: [0, 100],
} as const;

export type AdjustKey = keyof typeof ADJUST_RANGES;
export const ADJUST_KEYS = Object.keys(ADJUST_RANGES) as AdjustKey[];

/** Recadrage dans l'image d'origine, en proportions (0 à 1). */
export interface PhotoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ce que le rendu d'une photo lit de l'élément (même forme que l'élément image du Studio). */
export interface PhotoFrame {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  fit: 'cover' | 'contain';
  focusX?: number;
  focusY?: number;
  crop?: PhotoCrop | null;
  /** Redressement, en degrés (-45 à 45). */
  straighten?: number;
}

const r4 = (value: number) => Number(value.toFixed(4));
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ─── Courbes ───

function cleanPoints(points: CurvePoint[] | undefined): CurvePoint[] {
  const sorted = (points ?? [])
    .map((p) => ({ x: clamp(p.x), y: clamp(p.y) }))
    .sort((a, b) => a.x - b.x)
    .filter((p, i, list) => i === 0 || p.x - list[i - 1].x > 1e-4);
  return sorted;
}

/** Spline cubique monotone (Fritsch–Carlson) : la courbe ne dépasse jamais ses points. */
export function curveFunction(points: CurvePoint[] | undefined): (x: number) => number {
  const pts = cleanPoints(points);
  if (pts.length === 0) return (x) => x;
  if (pts.length === 1) return () => pts[0].y;
  const count = pts.length;
  const secants: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    secants.push((pts[i + 1].y - pts[i].y) / (pts[i + 1].x - pts[i].x));
  }
  const tangents = pts.map((_, i) => {
    if (i === 0) return secants[0];
    if (i === count - 1) return secants[count - 2];
    const [a, b] = [secants[i - 1], secants[i]];
    return a * b <= 0 ? 0 : (a + b) / 2;
  });
  for (let i = 0; i < count - 1; i++) {
    const m = secants[i];
    if (m === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const a = tangents[i] / m;
    const b = tangents[i + 1] / m;
    const norm = a * a + b * b;
    if (norm > 9) {
      const tau = 3 / Math.sqrt(norm);
      tangents[i] = tau * a * m;
      tangents[i + 1] = tau * b * m;
    }
  }
  return (x) => {
    if (x <= pts[0].x) return pts[0].y;
    if (x >= pts[count - 1].x) return pts[count - 1].y;
    let i = 0;
    while (x > pts[i + 1].x) i++;
    const h = pts[i + 1].x - pts[i].x;
    const t = (x - pts[i].x) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * pts[i].y +
      (t3 - 2 * t2 + t) * h * tangents[i] +
      (-2 * t3 + 3 * t2) * pts[i + 1].y +
      (t3 - t2) * h * tangents[i + 1]
    );
  };
}

// ─── Tons ───

/** Nombre de points des tables de tons (interpolation linéaire entre eux). */
export const LUT_SIZE = 65;

const value = (adjust: PhotoAdjust, key: AdjustKey) => adjust[key] ?? 0;

/** Courbe de tons commune aux trois canaux (exposition, niveaux, gamma, contraste, voile). */
function toneFunction(adjust: PhotoAdjust): (x: number) => number {
  const exposure = 2 ** value(adjust, 'exposure');
  const black = (-value(adjust, 'blacks') / 100) * 0.12;
  const white = 1 - (value(adjust, 'whites') / 100) * 0.12;
  const gamma = 2 ** (-value(adjust, 'brightness') / 100);
  const contrast = value(adjust, 'contrast') / 100;
  const fade = value(adjust, 'fade') / 100;
  const master = curveFunction(adjust.curves?.rgb);
  return (input) => {
    let x = input * exposure;
    x = (x - black) / (white - black);
    x = clamp(x) ** gamma;
    if (contrast > 0) {
      const s = x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
      x += contrast * (s - x);
    } else if (contrast < 0) {
      x = 0.5 + (x - 0.5) * (1 + contrast * 0.7);
    }
    x = fade * 0.25 + clamp(x) * (1 - fade * 0.3);
    return master(clamp(x));
  };
}

/**
 * Hautes lumières et ombres, sur la luminance : l'écart est ajouté aux trois canaux, la teinte
 * reste celle d'origine. Table de la luminance corrigée ; null si les deux réglages sont nuls.
 */
export function lightTable(adjust: PhotoAdjust): number[] | null {
  const highlights = (value(adjust, 'highlights') / 100) * 0.35;
  const shadows = (value(adjust, 'shadows') / 100) * 0.35;
  if (!highlights && !shadows) return null;
  let previous = 0;
  return Array.from({ length: LUT_SIZE }, (_, i) => {
    const x = i / (LUT_SIZE - 1);
    const bell = 4 * x * (1 - x);
    const y =
      x +
      highlights * bell * smoothstep(0.35, 0.75, x) +
      shadows * bell * (1 - smoothstep(0.25, 0.65, x));
    previous = Math.max(previous, clamp(y));
    return r4(previous);
  });
}

/** Tables de tons par canal ; null si elles sont neutres. */
export function toneTables(adjust: PhotoAdjust): { r: number[]; g: number[]; b: number[] } | null {
  const tone = toneFunction(adjust);
  const channel = (points: CurvePoint[] | undefined) => {
    const curve = curveFunction(points);
    let previous = 0;
    return Array.from({ length: LUT_SIZE }, (_, i) => {
      // Courbe croissante : un léger dépassement numérique ne doit pas inverser les tons.
      const y = Math.max(previous, clamp(curve(tone(i / (LUT_SIZE - 1)))));
      previous = y;
      return r4(y);
    });
  };
  const tables = {
    r: channel(adjust.curves?.r),
    g: channel(adjust.curves?.g),
    b: channel(adjust.curves?.b),
  };
  const identity = (table: number[]) =>
    table.every((y, i) => Math.abs(y - i / (LUT_SIZE - 1)) < 5e-4);
  return identity(tables.r) && identity(tables.g) && identity(tables.b) ? null : tables;
}

// ─── Couleur ───

type Matrix = number[]; // 4 × 5, lignes R, G, B, A

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
const LUMA = [0.2126, 0.7152, 0.0722];

/** Produit de deux matrices de couleur : `a` appliquée après `b`. */
function multiply(a: Matrix, b: Matrix): Matrix {
  const out: number[] = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 5; col++) {
      let sum = col === 4 ? a[row * 5 + 4] : 0;
      for (let k = 0; k < 4; k++) sum += a[row * 5 + k] * b[k * 5 + col];
      out.push(sum);
    }
  }
  return out;
}

function saturationMatrix(s: number): Matrix {
  const [lr, lg, lb] = LUMA;
  return [
    lr + (1 - lr) * s,
    lg - lg * s,
    lb - lb * s,
    0,
    0,
    lr - lr * s,
    lg + (1 - lg) * s,
    lb - lb * s,
    0,
    0,
    lr - lr * s,
    lg - lg * s,
    lb + (1 - lb) * s,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
  ];
}

/** Rotation de teinte (formule de feColorMatrix type="hueRotate"). */
function hueMatrix(degrees: number): Matrix {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0,
    0,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0,
    0,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
    0,
    0,
    0,
    0,
    0,
    1,
    0,
  ];
}

const MONO: Matrix = [
  LUMA[0],
  LUMA[1],
  LUMA[2],
  0,
  0,
  LUMA[0],
  LUMA[1],
  LUMA[2],
  0,
  0,
  LUMA[0],
  LUMA[1],
  LUMA[2],
  0,
  0,
  0,
  0,
  0,
  1,
  0,
];

const SEPIA: Matrix = [
  0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0,
];

/** Balance des blancs : température (bleu ↔ ambre) et teinte (vert ↔ magenta). */
function whiteBalance(adjust: PhotoAdjust): Matrix | null {
  const t = value(adjust, 'temperature') / 100;
  const m = value(adjust, 'tint') / 100;
  if (!t && !m) return null;
  const r = 1 + 0.18 * t + 0.06 * m;
  const g = 1 + 0.02 * t - 0.14 * m;
  const b = 1 - 0.2 * t + 0.06 * m;
  return [r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0];
}

/** Saturation, vibrance (saturation douce), teinte et virage (N&B, sépia, bichromie). */
function colorMatrix(adjust: PhotoAdjust): Matrix | null {
  const saturation =
    1 + value(adjust, 'saturation') / 100 + (value(adjust, 'vibrance') / 100) * 0.5;
  let matrix = IDENTITY;
  if (Math.abs(saturation - 1) > 1e-3)
    matrix = multiply(saturationMatrix(Math.max(0, saturation)), matrix);
  if (value(adjust, 'hue')) matrix = multiply(hueMatrix(value(adjust, 'hue')), matrix);
  if (adjust.tone === 'mono' || adjust.tone === 'duotone') matrix = multiply(MONO, matrix);
  if (adjust.tone === 'sepia') matrix = multiply(SEPIA, matrix);
  return matrix === IDENTITY ? null : matrix;
}

function hexChannels(hex: string): [number, number, number] {
  const value6 = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : '000000';
  return [0, 2, 4].map((i) => Number.parseInt(value6.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

const matrixValues = (matrix: Matrix) => matrix.map(r4).join(' ');
const tableValues = (table: number[]) => table.join(' ');

/** Rend la couleur opaque (couleurs « dé-prémultipliées ») : flous sans halo sur les bords. */
const OPAQUE = '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1';

/** Le réglage modifie-t-il l'image ? */
export function isNeutral(adjust: PhotoAdjust | null | undefined): boolean {
  if (!adjust) return true;
  return (
    ADJUST_KEYS.every((key) => !adjust[key]) &&
    (!adjust.tone || adjust.tone === 'color') &&
    !adjust.invert &&
    !['rgb', 'r', 'g', 'b'].some((k) => (adjust.curves?.[k as keyof PhotoCurves]?.length ?? 0) > 0)
  );
}

const LUMA_ROWS = `${LUMA.join(' ')} 0 0 ${LUMA.join(' ')} 0 0 ${LUMA.join(' ')} 0 0 0 0 0 0 1`;

/** Chaîne de primitives : chaque étape lit le résultat de la précédente. */
class FilterChain {
  readonly parts: string[] = [];
  current = 'SourceGraphic';
  /** Une étape a pu modifier l'alpha : il faut restaurer celui d'origine. */
  restoreAlpha = false;

  /** Ajoute une primitive (sans `in` ni `result`) appliquée au résultat courant. */
  step(name: string, primitive: string) {
    this.parts.push(primitive.replace(/^<(\w+)/, `<$1 in="${this.current}" result="${name}"`));
    this.current = name;
  }

  raw(markup: string) {
    this.parts.push(markup);
  }
}

const transfer = (r: number[], g = r, b = r) =>
  `<feComponentTransfer><feFuncR type="table" tableValues="${tableValues(r)}"/><feFuncG type="table" tableValues="${tableValues(g)}"/><feFuncB type="table" tableValues="${tableValues(b)}"/></feComponentTransfer>`;

function lightStep(chain: FilterChain, table: number[]) {
  const source = chain.current;
  chain.raw(
    `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="light-y"/>` +
      transfer(table).replace(
        '<feComponentTransfer>',
        '<feComponentTransfer in="light-y" result="light-f">',
      ) +
      transfer([1, 0]).replace(
        '<feComponentTransfer>',
        '<feComponentTransfer in="light-y" result="light-i">',
      ) +
      // Écart de luminance centré sur 0,5 (alpha 1), puis ajouté aux trois canaux.
      `<feComposite in="light-f" in2="light-i" operator="arithmetic" k1="0" k2="0.5" k3="0.5" k4="0" result="light-d"/>` +
      `<feComposite in="${source}" in2="light-d" operator="arithmetic" k1="0" k2="1" k3="2" k4="-1" result="light"/>`,
  );
  chain.current = 'light';
  chain.restoreAlpha = true;
}

/** Masque flou net (unsharp mask) avec flou normalisé : pas de halo sur les bords de l'image. */
function unsharp(chain: FilterChain, name: string, radius: number, amount: number) {
  const source = chain.current;
  chain.raw(
    `<feGaussianBlur in="${source}" stdDeviation="${r4(radius)}" result="${name}-b"/>` +
      `<feColorMatrix in="${name}-b" type="matrix" values="${OPAQUE}" result="${name}-n"/>` +
      `<feComposite in="${source}" in2="${name}-n" operator="arithmetic" k1="0" k2="${r4(1 + amount)}" k3="${r4(-amount)}" k4="0" result="${name}"/>`,
  );
  chain.current = name;
  chain.restoreAlpha = true;
}

/** Niveaux de couleur par canal selon la force de postérisation (0 à 100) : 14 à 2. */
export function posterizeLevels(strength: number): number {
  return Math.max(2, Math.round(14 - 13 * clamp(strength / 100)));
}

/** Renfort des contours du croquis selon la force : traits doux à 0, francs à 100. */
export function sketchGain(strength: number): number {
  return 1.5 + 3.5 * clamp(strength / 100);
}

/** Profondeur du relief selon la force : sillon doux à 0, gravure franche à 100. */
export function embossGain(strength: number): number {
  return 0.5 + 1.5 * clamp(strength / 100);
}

/** Table de solarisation selon la force : seuil qui descend de 1 à 0,5, tons au
 * dessus du seuil inversés, fondu avec l'original selon la force. */
export function solarizeTable(strength: number): number[] {
  const s = clamp(strength / 100);
  const threshold = 1 - 0.5 * s;
  return Array.from({ length: 33 }, (_, i) => {
    const x = i / 32;
    const solar = x < threshold ? x : 1 - x;
    return r4((1 - s) * x + s * solar);
  });
}

/** Table de seuil : luminance sous 0,5 envoyée au noir pur, au dessus au
 * blanc pur. La force règle le fondu avec la photo en couleur. */
export function thresholdTable(): number[] {
  return Array.from({ length: 33 }, (_, i) => (i / 32 < 0.5 ? 0 : 1));
}

/** Décalage vertical des tranches selon la force : doux à 0, franc à 100. */
export function spliceShift(size: number, strength: number): number {
  return Math.max(2, size * 0.055) * clamp(strength / 100);
}

/** Pas des lignes télé selon la taille du cadre : bandes fines mais lisibles en petit. */
export function scanlineSpacing(size: number): number {
  return Math.max(4, size * 0.012);
}

/** Gris des bandes sombres selon la force : voile léger à 0, écran franc à 100. */
export function scanlineShade(strength: number): number {
  return 1 - 0.75 * clamp(strength / 100);
}

/** Côté d'une cellule de trame selon la taille du cadre : points lisibles en petit. */
export function halftoneCell(size: number): number {
  return Math.max(6, size * 0.028);
}

/** Amplitude de l'ondulation selon la force : frémissement à 0, vague franche à 100. */
export function warpScale(size: number, strength: number): number {
  return Math.max(2, size * 0.18) * clamp(strength / 100);
}

/** Fréquence des vagues selon la taille du cadre : ondulations larges et lisibles. */
export function warpFrequency(size: number): number {
  return 2.2 / Math.max(1, size);
}

/** Niveaux de ton de la peinture à l'huile selon la force : aplats doux à 0, francs à 100. */
export function oilLevels(strength: number): number {
  return Math.max(6, Math.round(12 - 6 * clamp(strength / 100)));
}

/** Amplitude des coups de pinceau selon la force : frémissement à 0, geste franc à 100. */
export function oilBrush(size: number, strength: number): number {
  return Math.max(3, size * 0.045) * clamp(strength / 100);
}

/** Fréquence des coups de pinceau selon la taille du cadre : gestes fins et lisibles. */
export function oilFrequency(size: number): number {
  return 14 / Math.max(1, size);
}

/** Amplitude du bavage aquarelle selon la force : frémissement à 0, lavis franc à 100. */
export function watercolorBleed(size: number, strength: number): number {
  return Math.max(4, size * 0.06) * clamp(strength / 100);
}

/** Fréquence des lavis aquarelle selon la taille du cadre : grandes taches douces. */
export function watercolorFrequency(size: number): number {
  return 6 / Math.max(1, size);
}

/** Table de transparence aquarelle : les tons moyens remontent vers le papier blanc. */
export function watercolorTable(strength: number): number[] {
  const exponent = 1 - 0.35 * clamp(strength / 100);
  return Array.from({ length: 9 }, (_, i) => r4((i / 8) ** exponent));
}

/** Rayon horizontal du flou de mouvement selon la force : frémissement à 0, traînée franche à 100. */
export function motionRadius(size: number, strength: number): number {
  return Math.max(2, size * 0.07) * clamp(strength / 100);
}

/** Rayon du halo lumineux selon la force : frémissement à 0, rayonnement franc à 100. */
export function glowRadius(size: number, strength: number): number {
  return Math.max(2, size * 0.045) * clamp(strength / 100);
}

/** Part de lumière du halo reversée sur la photo selon la force (0 à 0,85). */
export function glowAmount(strength: number): number {
  return 0.85 * clamp(strength / 100);
}

/** Palette thermique Marka : luminance vers vert profond, vert, ambre puis crème. */
const THERMAL_STOPS: [number, [number, number, number]][] = [
  [0, [6 / 255, 35 / 255, 26 / 255]],
  [0.3, [14 / 255, 122 / 255, 74 / 255]],
  [0.55, [53 / 255, 181 / 255, 88 / 255]],
  [0.78, [242 / 255, 160 / 255, 7 / 255]],
  [1, [255 / 255, 246 / 255, 224 / 255]],
];

/** Table thermique d'un canal (17 points) : interpolation entre les paliers de la palette. */
export function thermalTable(channel: 0 | 1 | 2): number[] {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const upper = THERMAL_STOPS.findIndex(([stop]) => stop >= x);
    if (upper <= 0) return r4(THERMAL_STOPS[0][1][channel]);
    const [x0, c0] = THERMAL_STOPS[upper - 1];
    const [x1, c1] = THERMAL_STOPS[upper];
    return r4(c0[channel] + ((c1[channel] - c0[channel]) * (x - x0)) / (x1 - x0));
  });
}

/** Matrice infrarouge fausses couleurs, fondue avec l'identité selon la force.
 * Le vert du feuillage alimente le rouge, le bleu du ciel glisse vers le turquoise
 * et les rouges passent au bleu violet, comme une pellicule infrarouge. */
export function infraredMatrix(strength: number): Matrix {
  const mix = clamp(strength / 100);
  const target: Matrix = [
    0, 1.15, -0.15, 0, 0,
    0.15, 0.45, 0.35, 0, 0,
    0.55, 0.1, 0.45, 0, 0,
    0, 0, 0, 1, 0,
  ];
  return IDENTITY.map((v, i) => v + (target[i] - v) * mix) as Matrix;
}

/** Matrice nuit américaine, fondue avec l'identité selon la force.
 * Le jour devient une nuit bleutée : les rouges chauds chutent, le bleu
 * domine et la lumière baisse, comme un tournage de nuit en plein jour. */
export function nightMatrix(strength: number): Matrix {
  const mix = clamp(strength / 100);
  const target: Matrix = [
    0.28, 0.12, 0.05, 0, 0,
    0.1, 0.38, 0.18, 0, 0,
    0.08, 0.22, 0.65, 0, 0,
    0, 0, 0, 1, 0,
  ];
  return IDENTITY.map((v, i) => v + (target[i] - v) * mix) as Matrix;
}

/** Niveaux de ton du dessin animé selon la force : aplats doux à 0, francs à 100. */
export function cartoonLevels(strength: number): number {
  return Math.max(5, Math.round(11 - 6 * clamp(strength / 100)));
}

/** Saturation du dessin animé selon la force : fidèle à 0, éclatante à 100. */
export function cartoonSaturation(strength: number): number {
  return r4(1 + 0.55 * clamp(strength / 100));
}

/** Renfort de l'encre du dessin animé selon la force : trait léger à 0, franc à 100. */
export function cartoonInkGain(strength: number): number {
  return 1.2 + 2.6 * clamp(strength / 100);
}

/** Côté d'une cellule de hachures de gravure selon la taille du cadre : traits lisibles en petit. */
export function engravingCell(size: number): number {
  return Math.max(8, size * 0.03);
}

/** Côté d'un carreau de vitrail selon la force : fin à 0, grands carreaux à 100. */
export function stainedGlassCell(size: number, strength: number): number {
  return Math.max(10, size * (0.025 + 0.055 * clamp(strength / 100)));
}

/** Épaisseur du plomb qui sertit chaque carreau de vitrail. */
export function stainedGlassLead(cell: number): number {
  return Math.max(1, cell * 0.09);
}

/** Tremblement du trait de craie pastel selon la force : main posée à 0, geste franc à 100. */
export function pastelWobble(size: number, strength: number): number {
  return Math.max(1.5, size * 0.012) * clamp(strength / 100);
}

/** Finesse du tremblement pastel selon la taille du cadre : traits de craie lisibles en petit. */
export function pastelFrequency(size: number): number {
  return 18 / Math.max(1, size);
}

/** Tons mats du pastel : ombres relevées vers le papier, hautes lumières jamais brûlées. */
export function pastelTable(strength: number): number[] {
  const mix = clamp(strength / 100);
  const lift = 0.1 * mix;
  return Array.from({ length: 9 }, (_, i) => r4(lift + (1 - lift - 0.04 * mix) * (i / 8)));
}

/** Grain du papier sous les craies pastel selon la force. */
export function pastelGrain(strength: number): number {
  return r4(0.08 + 0.24 * clamp(strength / 100));
}

/** Côté d'une cellule de points selon la force : points fins à 0, gros points à 100. */
export function pointillismCell(size: number, strength: number): number {
  return Math.max(8, size * (0.02 + 0.045 * clamp(strength / 100)));
}

/** Papier crème visible entre deux points voisins. */
export function pointillismGap(cell: number): number {
  return r4(cell * 0.18);
}

/** Couleur franche des points selon la force, comme un pigment pur. */
export function pointillismSaturation(strength: number): number {
  return r4(1 + 0.35 * clamp(strength / 100));
}

/** Côté d'un carreau de broderie selon la force : croix fines à 0, grosses croix à 100. */
export function crossStitchCell(size: number, strength: number): number {
  return Math.max(10, size * (0.025 + 0.055 * clamp(strength / 100)));
}

/** Couleur franche du fil selon la force, comme un fil teinté. */
export function crossStitchSaturation(strength: number): number {
  return r4(1 + 0.25 * clamp(strength / 100));
}

/** Décalage de la seconde encre risographie selon la force : repérage fin à 0, franc à 100. */
export function risographOffset(size: number, strength: number): number {
  return r4(Math.max(1, size * (0.003 + 0.009 * clamp(strength / 100))));
}

/** Bavure de l'encre risographie selon la force : bords nets à 0, encre qui boit le papier à 100. */
export function risographBleed(size: number, strength: number): number {
  return r4(Math.max(0.4, size * (0.0008 + 0.0017 * clamp(strength / 100))));
}

/** Palette cyanotype : luminance vers bleu de Prusse, bleu clair puis papier crème. */
const CYANOTYPE_STOPS: [number, [number, number, number]][] = [
  [0, [10 / 255, 46 / 255, 74 / 255]],
  [0.35, [21 / 255, 94 / 255, 138 / 255]],
  [0.65, [91 / 255, 147 / 255, 184 / 255]],
  [0.85, [188 / 255, 211 / 255, 226 / 255]],
  [1, [247 / 255, 241 / 255, 227 / 255]],
];

/** Table cyanotype d'un canal (17 points) : interpolation entre les paliers de la palette. */
export function cyanotypeTable(channel: 0 | 1 | 2): number[] {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const upper = CYANOTYPE_STOPS.findIndex(([stop]) => stop >= x);
    if (upper <= 0) return r4(CYANOTYPE_STOPS[0][1][channel]);
    const [x0, c0] = CYANOTYPE_STOPS[upper - 1];
    const [x1, c1] = CYANOTYPE_STOPS[upper];
    return r4(c0[channel] + ((c1[channel] - c0[channel]) * (x - x0)) / (x1 - x0));
  });
}

/** Palette bogolan : cinq aplats de terre, paliers francs comme la boue teintée sur coton. */
const BOGOLAN_BANDS: [number, [number, number, number]][] = [
  [0.18, [38 / 255, 26 / 255, 18 / 255]],
  [0.38, [122 / 255, 62 / 255, 32 / 255]],
  [0.58, [196 / 255, 128 / 255, 52 / 255]],
  [0.78, [222 / 255, 184 / 255, 120 / 255]],
  [1.01, [246 / 255, 236 / 255, 214 / 255]],
];

/** Table bogolan d'un canal (17 points) : chaque point prend l'aplat de sa bande, sans dégradé. */
export function bogolanTable(channel: 0 | 1 | 2): number[] {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const band = BOGOLAN_BANDS.find(([limit]) => x < limit) ?? BOGOLAN_BANDS[BOGOLAN_BANDS.length - 1];
    return r4(band[1][channel]);
  });
}

/** Aplats linogravure : encre verte profonde, ton moyen sauge, papier crème. */
const LINOCUT_BANDS: [number, [number, number, number]][] = [
  [0.42, [18 / 255, 63 / 255, 53 / 255]],
  [0.68, [110 / 255, 150 / 255, 128 / 255]],
  [1.01, [247 / 255, 241 / 255, 227 / 255]],
];

/** Table linogravure d'un canal (17 points) : trois aplats francs, aucun dégradé. */
export function linocutTable(channel: 0 | 1 | 2): number[] {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const band = LINOCUT_BANDS.find(([limit]) => x < limit) ?? LINOCUT_BANDS[LINOCUT_BANDS.length - 1];
    return r4(band[1][channel]);
  });
}

/** Rugosité de la gouge selon la force : bords presque nets à 0, taille franche à 100. */
export function linocutRoughness(size: number, strength: number): number {
  return r4(Math.max(1, size * 0.012) * clamp(strength / 100));
}

/** Finesse des coups de gouge selon la taille du cadre. */
export function linocutFrequency(size: number): number {
  return r4(18 / Math.max(1, size));
}

/** Niveaux de teinture batik selon la force : sept bains légers à quatre bains francs. */
export function batikLevels(strength: number): number {
  return Math.round(7 - 3 * clamp(strength / 100));
}

/** Table batik (17 points) : chaque canal tombe dans des aplats de teinture, sans dégradé. */
export function batikTable(strength: number): number[] {
  const levels = batikLevels(strength);
  return Array.from({ length: 17 }, (_, i) => r4(Math.round((i / 16) * (levels - 1)) / (levels - 1)));
}

/** Table des craquelures de cire (17 points) : une veine claire étroite au milieu du bruit. */
export function batikCrackleTable(): number[] {
  return Array.from({ length: 17 }, (_, i) => (i === 8 ? 1 : 0));
}

/** Force des veines de cire craquelée selon le réglage, nulle à force zéro. */
export function batikCrackle(strength: number): number {
  return r4(0.5 * clamp(strength / 100));
}

/** Tremblement du trait de cire selon la force, nul à force zéro. */
export function batikWobble(size: number, strength: number): number {
  return r4(Math.max(1, size * 0.006) * clamp(strength / 100));
}

/** Finesse du trait de cire selon la taille du cadre. */
export function batikFrequency(size: number): number {
  return r4(9 / Math.max(1, size));
}

/** Palette ardoise : luminance vers ardoise verte profonde, sauge puis craie crème. */
const CHALKBOARD_STOPS: [number, [number, number, number]][] = [
  [0, [20 / 255, 52 / 255, 43 / 255]],
  [0.35, [46 / 255, 90 / 255, 76 / 255]],
  [0.65, [125 / 255, 160 / 255, 140 / 255]],
  [0.85, [232 / 255, 228 / 255, 210 / 255]],
  [1, [247 / 255, 241 / 255, 227 / 255]],
];

/** Table ardoise d'un canal (17 points) : interpolation entre les paliers de la palette. */
export function chalkboardTable(channel: 0 | 1 | 2): number[] {
  return Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    const upper = CHALKBOARD_STOPS.findIndex(([stop]) => stop >= x);
    if (upper <= 0) return r4(CHALKBOARD_STOPS[0][1][channel]);
    const [x0, c0] = CHALKBOARD_STOPS[upper - 1];
    const [x1, c1] = CHALKBOARD_STOPS[upper];
    return r4(c0[channel] + ((c1[channel] - c0[channel]) * (x - x0)) / (x1 - x0));
  });
}

/** Table de la poussière de craie (17 points) : un voile clair étroit dans le haut du bruit. */
export function chalkboardDustTable(): number[] {
  return Array.from({ length: 17 }, (_, i) => (i === 14 ? 1 : 0));
}

/** Force de la poussière de craie selon le réglage, nulle à force zéro. */
export function chalkboardDust(strength: number): number {
  return r4(0.35 * clamp(strength / 100));
}

/** Tremblement du trait de craie selon la force, nul à force zéro. */
export function chalkboardWobble(size: number, strength: number): number {
  return r4(Math.max(1, size * 0.008) * clamp(strength / 100));
}

/** Finesse du trait de craie selon la taille du cadre. */
export function chalkboardFrequency(size: number): number {
  return r4(14 / Math.max(1, size));
}

/** Écart entre les deux yeux de l'anaglyphe selon la force, nul à force zéro, plafonné. */
export function anaglyphShift(size: number, strength: number): number {
  return r4(Math.min(18, Math.max(1, size) * 0.02 * clamp(strength / 100)));
}

/** Couleur franche de l'anaglyphe selon la force, pour que le relief se lise. */
export function anaglyphSaturation(strength: number): number {
  return r4(1 + 0.15 * clamp(strength / 100));
}

/** Finesse du bruit des paillettes selon la taille de la photo. */
export function glitterFrequency(size: number): number {
  return r4(36 / Math.max(1, size));
}

/** Seuil des paillettes : haut à faible force (points rares), plus bas à pleine force. */
export function glitterThreshold(strength: number): number {
  return r4(3.45 - 0.45 * clamp(strength / 100));
}

/** Finesse horizontale des traits de pluie selon la taille de la photo. */
export function rainFrequency(size: number): number {
  return r4(58 / Math.max(1, size));
}

/** Allongement vertical des traits : fréquence verticale très basse. */
export function rainStretch(size: number): number {
  return r4(rainFrequency(size) / 14);
}

/** Seuil de la pluie : haut à faible force (traits rares), plus bas à pleine force. */
export function rainThreshold(strength: number): number {
  return r4(3.2 - 0.45 * clamp(strength / 100));
}

/** Taille des flocons de neige selon la taille de la photo : plus gros que les paillettes. */
export function snowFrequency(size: number): number {
  return r4(18 / Math.max(1, size));
}

/** Douceur des flocons : léger flou qui les rend ronds et cotonneux. */
export function snowBlur(size: number): number {
  return r4(Math.max(0.35, size * 0.0012));
}

/** Seuil de la neige : haut à faible force (flocons rares), plus bas à pleine force. */
export function snowThreshold(strength: number): number {
  return r4(3.1 - 0.5 * clamp(strength / 100));
}

/** Fréquences des confettis : morceaux allongés, plus fins que hauts, selon la taille. */
export function confettiFrequency(size: number): [number, number] {
  const base = Math.max(1, size);
  return [r4(30 / base), r4(11 / base)];
}

/** Seuil des confettis : haut à faible force (morceaux rares), plus bas à pleine force. */
export function confettiThreshold(strength: number): number {
  return r4(3.35 - 0.55 * clamp(strength / 100));
}

/** Côté d'un carré de mosaïque selon la force de pixellisation : 1,2 % à 12 % du côté de référence. */
export function pixelateCell(size: number, strength: number): number {
  return Math.max(2, size * (0.012 + 0.108 * clamp(strength / 100)));
}

/**
 * Filtre SVG des réglages (unités de l'espace de l'image, en px du document). `size` : côté de
 * référence pour le contraste local. Renvoie null si les réglages sont neutres.
 */
export function adjustFilter(id: string, adjust: PhotoAdjust, size: number): string | null {
  if (isNeutral(adjust)) return null;
  const chain = new FilterChain();
  const balance = whiteBalance(adjust);
  if (balance)
    chain.step('balance', `<feColorMatrix type="matrix" values="${matrixValues(balance)}"/>`);
  const tables = toneTables(adjust);
  if (tables) chain.step('tone', transfer(tables.r, tables.g, tables.b));
  const light = lightTable(adjust);
  if (light) lightStep(chain, light);
  const color = colorMatrix(adjust);
  if (color) chain.step('color', `<feColorMatrix type="matrix" values="${matrixValues(color)}"/>`);
  if (adjust.tone === 'duotone') {
    const [dark, bright] = (adjust.duotone ?? ['#1b1f3b', '#f6d365']).map(hexChannels);
    chain.step(
      'duotone',
      transfer(
        [r4(dark[0]), r4(bright[0])],
        [r4(dark[1]), r4(bright[1])],
        [r4(dark[2]), r4(bright[2])],
      ),
    );
  }
  if (adjust.invert) chain.step('invert', transfer([1, 0]));

  const clarity = value(adjust, 'clarity') / 100;
  if (clarity) unsharp(chain, 'clarity', Math.max(2, size * 0.02), clarity * 0.45);
  const sharpen = value(adjust, 'sharpen') / 100;
  if (sharpen) unsharp(chain, 'sharpen', 0.8, sharpen * 1.6);
  const blur = value(adjust, 'blur');
  if (blur) {
    chain.step('blur-b', `<feGaussianBlur stdDeviation="${r4(blur * 0.5)}"/>`);
    chain.step('blur', `<feColorMatrix type="matrix" values="${OPAQUE}"/>`);
    chain.restoreAlpha = true;
  }
  const tilt = value(adjust, 'tiltShift') / 100;
  if (tilt) {
    // Flou focal : copie floue plein cadre, bande nette posée par-dessus grâce à un
    // masque (rectangle blanc en % du cadre, adouci puis redressé). Les sous-régions
    // en pourcentage sont lues pareil par le navigateur et par resvg (vérifié).
    const source = chain.current;
    const center = clamp(adjust.tiltPosition ?? 50, 0, 100);
    const band = clamp(adjust.tiltWidth ?? 30, 5, 90);
    const top = clamp(center - band / 2, 0, 100);
    const height = Math.min(band, 100 - top);
    const radius = Math.max(2.5, size * 0.018) * tilt;
    const soft = Math.max(2, size * 0.025);
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(radius)}" result="tilt-b"/>` +
        `<feColorMatrix in="tilt-b" type="matrix" values="${OPAQUE}" result="tilt-blur"/>` +
        `<feFlood flood-color="#ffffff" x="0%" y="${r4(top)}%" width="100%" height="${r4(height)}%" result="tilt-band"/>` +
        `<feGaussianBlur in="tilt-band" stdDeviation="0 ${r4(soft)}" x="0%" y="0%" width="100%" height="100%" result="tilt-mask-b"/>` +
        `<feComponentTransfer in="tilt-mask-b" result="tilt-mask"><feFuncA type="table" tableValues="0 0 0.15 0.85 1 1"/></feComponentTransfer>` +
        `<feComposite in="${source}" in2="tilt-mask" operator="in" result="tilt-sharp"/>` +
        `<feMerge result="tilt"><feMergeNode in="tilt-blur"/><feMergeNode in="tilt-sharp"/></feMerge>`,
    );
    chain.current = 'tilt';
    chain.restoreAlpha = true;
  }
  const glitch = value(adjust, 'glitch') / 100;
  if (glitch) {
    // Glitch : canaux rouge et bleu décalés en sens opposé, plus deux tranches
    // horizontales déplacées, comme un signal qui décroche. Aucune couleur inventée :
    // seuls les pixels de la photo bougent. Bandes en % du cadre, lues pareil par le
    // navigateur et par resvg (même principe vérifié que le flou focal).
    const source = chain.current;
    const dx = Math.max(1.5, size * 0.02) * glitch;
    const red = '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1';
    const green = '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 1';
    const blue = '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 1';
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${red}" result="glitch-r0"/>` +
        `<feOffset in="glitch-r0" dx="${r4(dx)}" dy="0" result="glitch-r"/>` +
        `<feColorMatrix in="${source}" type="matrix" values="${green}" result="glitch-g"/>` +
        `<feColorMatrix in="${source}" type="matrix" values="${blue}" result="glitch-b0"/>` +
        `<feOffset in="glitch-b0" dx="${r4(-dx)}" dy="0" result="glitch-b"/>` +
        `<feComposite in="glitch-r" in2="glitch-g" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="glitch-rg"/>` +
        `<feComposite in="glitch-rg" in2="glitch-b" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="glitch-base"/>` +
        `<feOffset in="${source}" dx="${r4(dx * 1.8)}" dy="0" result="glitch-slice0"/>` +
        `<feFlood flood-color="#ffffff" x="0%" y="18%" width="100%" height="7%" result="glitch-band1"/>` +
        `<feFlood flood-color="#ffffff" x="0%" y="63%" width="100%" height="5%" result="glitch-band2"/>` +
        `<feMerge result="glitch-bands"><feMergeNode in="glitch-band1"/><feMergeNode in="glitch-band2"/></feMerge>` +
        `<feComposite in="glitch-slice0" in2="glitch-bands" operator="in" result="glitch-slice"/>` +
        `<feMerge result="glitch"><feMergeNode in="glitch-base"/><feMergeNode in="glitch-slice"/></feMerge>`,
    );
    chain.current = 'glitch';
    chain.restoreAlpha = true;
  }
  const posterize = value(adjust, 'posterize') / 100;
  if (posterize) {
    // Postérisation : chaque canal est ramené à quelques niveaux francs, comme une
    // affiche sérigraphiée. Table discrète lue pareil par le navigateur et resvg.
    const levels = posterizeLevels(posterize * 100);
    const table = Array.from({ length: levels }, (_, i) => r4(i / (levels - 1))).join(' ');
    chain.step(
      'posterize',
      `<feComponentTransfer><feFuncR type="discrete" tableValues="${table}"/><feFuncG type="discrete" tableValues="${table}"/><feFuncB type="discrete" tableValues="${table}"/></feComponentTransfer>`,
    );
  }
  const pixelate = value(adjust, 'pixelate');
  if (pixelate) {
    // Pixellisation : la couleur au centre de chaque carré est échantillonnée par une
    // grille tuilée, puis dilatée pour remplir le carré, comme une mosaïque. Seuls les
    // pixels de la photo servent, aucune couleur inventée. Lue pareil par le navigateur
    // et par resvg (vérifié : couverture pleine jusqu'aux bords).
    const source = chain.current;
    const cell = pixelateCell(size, pixelate);
    const half = cell / 2;
    chain.raw(
      `<feFlood x="${r4(half - 0.5)}" y="${r4(half - 0.5)}" width="1" height="1" result="pixel-dot"/>` +
        `<feComposite in="pixel-dot" width="${r4(cell)}" height="${r4(cell)}" result="pixel-cell"/>` +
        `<feTile in="pixel-cell" result="pixel-grid"/>` +
        `<feComposite in="${source}" in2="pixel-grid" operator="in" result="pixel-sample"/>` +
        `<feMorphology in="pixel-sample" operator="dilate" radius="${r4(Math.max(0.5, half - 0.5))}" result="pixelate"/>`,
    );
    chain.current = 'pixelate';
    chain.restoreAlpha = true;
  }
  const sketch = value(adjust, 'sketch');
  if (sketch) {
    // Croquis : luminance adoucie, contours par laplacien centré sur 0,5, table en V
    // qui envoie les zones plates au blanc papier et les contours au noir, puis fondu
    // avec la photo selon la force. Seuls les pixels de la photo servent, aucune
    // couleur inventée. Lu pareil par le navigateur et par resvg (vérifié).
    const source = chain.current;
    const gain = sketchGain(sketch);
    const table = Array.from({ length: 17 }, (_, i) =>
      r4(Math.max(0, 1 - Math.abs(i / 16 - 0.5) * 2 * gain)),
    ).join(' ');
    const mix = clamp(sketch / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="sketch-gray"/>` +
        `<feGaussianBlur in="sketch-gray" stdDeviation="${r4(Math.max(0.6, size * 0.0012))}" result="sketch-soft"/>` +
        `<feConvolveMatrix in="sketch-soft" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" divisor="1" bias="0.5" preserveAlpha="true" result="sketch-edge"/>` +
        transfer(table.split(' ').map(Number)).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="sketch-edge" result="sketch-lines">',
        ) +
        `<feComposite in="${source}" in2="sketch-lines" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="sketch"/>`,
    );
    chain.current = 'sketch';
    chain.restoreAlpha = true;
  }
  const emboss = value(adjust, 'emboss');
  if (emboss) {
    // Relief : luminance adoucie, noyau de gravure diagonale (somme 1, les zones
    // plates gardent leur ton gris, les contours creusent un sillon sombre et un
    // bord clair), puis fondu avec la photo selon la force. Seuls les pixels de la
    // photo servent, aucune couleur inventée. Lu pareil par le navigateur et par
    // resvg (vérifié : sillon mesuré sur frontière franche).
    const source = chain.current;
    const g = embossGain(emboss);
    const kernel = `${-g} ${-g} 0 ${-g} 1 ${g} 0 ${g} ${g}`;
    const mix = clamp(emboss / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="emboss-gray"/>` +
        `<feGaussianBlur in="emboss-gray" stdDeviation="${r4(Math.max(0.6, size * 0.0012))}" result="emboss-soft"/>` +
        `<feConvolveMatrix in="emboss-soft" order="3" kernelMatrix="${kernel}" divisor="1" bias="0" preserveAlpha="true" result="emboss-carved"/>` +
        `<feComposite in="${source}" in2="emboss-carved" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="emboss"/>`,
    );
    chain.current = 'emboss';
    chain.restoreAlpha = true;
  }
  const solarize = value(adjust, 'solarize');
  if (solarize) {
    // Solarisation : table par canal, les tons clairs passent en négatif pendant
    // que les ombres restent en place. Seuls les pixels de la photo servent,
    // aucune couleur inventée. Lu pareil par le navigateur et par resvg.
    chain.step('solarize', transfer(solarizeTable(solarize)));
  }
  const threshold = value(adjust, 'threshold');
  if (threshold) {
    // Seuil : luminance ramenée au noir pur ou au blanc pur, comme un tampon
    // ou une photocopie franche. Seuls les pixels de la photo servent, aucune
    // couleur inventée. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(threshold / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="threshold-gray"/>` +
        transfer(thresholdTable()).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="threshold-gray" result="threshold-bw">',
        ) +
        `<feComposite in="${source}" in2="threshold-bw" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="threshold"/>`,
    );
    chain.current = "threshold";
    chain.restoreAlpha = true;
  }
  const splice = value(adjust, 'splice');
  if (splice) {
    // Tranches décalées : huit bandes verticales glissent en alternance vers le
    // haut et vers le bas, posées sur la photo d'origine qui remplit les bords.
    // Seuls les pixels de la photo bougent, aucune couleur inventée. Bandes en
    // pourcentage du cadre, lues pareil par le navigateur et par resvg.
    const source = chain.current;
    const shift = spliceShift(size, splice);
    const strips = 8;
    let markup = '';
    const nodes = [`<feMergeNode in="${source}"/>`];
    for (let i = 0; i < strips; i++) {
      const dy = i % 2 === 0 ? shift : -shift;
      markup +=
        `<feOffset in="${source}" dx="0" dy="${r4(dy)}" result="splice-o${i}"/>` +
        `<feFlood flood-color="#ffffff" x="${r4((i * 100) / strips)}%" y="0%" width="${r4(100 / strips)}%" height="100%" result="splice-b${i}"/>` +
        `<feComposite in="splice-o${i}" in2="splice-b${i}" operator="in" result="splice-s${i}"/>`;
      nodes.push(`<feMergeNode in="splice-s${i}"/>`);
    }
    chain.raw(markup + `<feMerge result="splice">${nodes.join('')}</feMerge>`);
    chain.current = 'splice';
    chain.restoreAlpha = true;
  }
  const scanlines = value(adjust, 'scanlines');
  if (scanlines) {
    // Lignes télé : une cellule blanche dont la moitié haute est grise, tuilée
    // sur tout le cadre puis multipliée à la photo, comme un vieil écran.
    // Seuls les pixels de la photo sont assombris, aucune couleur inventée.
    // Lu pareil par le navigateur et par resvg (vérifié : répétition nette).
    const source = chain.current;
    const spacing = scanlineSpacing(size);
    const shade = Math.round(scanlineShade(scanlines) * 255)
      .toString(16)
      .padStart(2, '0');
    chain.raw(
      `<feFlood flood-color="#ffffff" x="0" y="0" width="${r4(size)}" height="${r4(spacing)}" result="scan-w"/>` +
        `<feFlood flood-color="#${shade}${shade}${shade}" x="0" y="0" width="${r4(size)}" height="${r4(spacing / 2)}" result="scan-d"/>` +
        `<feMerge x="0" y="0" width="${r4(size)}" height="${r4(spacing)}" result="scan-cell"><feMergeNode in="scan-w"/><feMergeNode in="scan-d"/></feMerge>` +
        `<feTile in="scan-cell" result="scan-lines"/>` +
        `<feComposite in="${source}" in2="scan-lines" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="scanlines"/>`,
    );
    chain.current = 'scanlines';
    chain.restoreAlpha = true;
  }
  const halftone = value(adjust, 'halftone');
  if (halftone) {
    // Trame de points : dix carrés concentriques de gris décroissant forment
    // une cellule tuilée ; un pixel passe au noir quand le gris de sa cellule
    // est sous l'obscurité de la photo, le point grandit donc avec l'ombre,
    // comme un journal imprimé. Seuls les pixels de la photo servent,
    // aucune couleur inventée. Lu pareil par le navigateur et par resvg
    // (vérifié : point plein dans le noir, absent dans le blanc).
    const source = chain.current;
    const mix = clamp(halftone / 100);
    const cell = halftoneCell(size);
    let floods = '';
    const nodes: string[] = [];
    for (let i = 0; i < 10; i++) {
      const side = cell * (1 - i / 10);
      const offset = (cell - side) / 2;
      const shade = Math.round(255 * 0.92 * ((9 - i) / 9))
        .toString(16)
        .padStart(2, '0');
      floods += `<feFlood flood-color="#${shade}${shade}${shade}" x="${r4(offset)}" y="${r4(offset)}" width="${r4(side)}" height="${r4(side)}" result="ht-r${i}"/>`;
      nodes.push(`<feMergeNode in="ht-r${i}"/>`);
    }
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="ht-gray"/>` +
        transfer([1, 0]).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="ht-gray" result="ht-inv">',
        ) +
        floods +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="ht-cell">${nodes.join('')}</feMerge>` +
        `<feTile in="ht-cell" result="ht-dots"/>` +
        `<feComposite in="ht-dots" in2="ht-inv" operator="arithmetic" k1="0" k2="12" k3="-12" k4="0.5" result="ht-bw"/>` +
        `<feComposite in="${source}" in2="ht-bw" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="halftone"/>`,
    );
    chain.current = 'halftone';
    chain.restoreAlpha = true;
  }
  const warp = value(adjust, 'warp');
  if (warp) {
    // Ondulation : un bruit doux déplace les pixels de la photo comme une
    // surface liquide, posée sur la photo d'origine qui remplit les bords
    // sans trou. Le bruit est recentré sur 0,5, sinon la vague pousse
    // toujours du même côté. Seuls les pixels de la photo bougent, aucune
    // couleur inventée. Lu pareil par le navigateur et par resvg (vérifié :
    // frontière qui ondule des deux côtés, coins pleins).
    const source = chain.current;
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="${r4(warpFrequency(size))}" numOctaves="3" seed="7" result="warp-noise"/>` +
        `<feComponentTransfer in="warp-noise" result="warp-centered"><feFuncR type="linear" slope="2.5" intercept="-0.5"/><feFuncG type="linear" slope="2.5" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="${source}" in2="warp-centered" scale="${r4(warpScale(size, warp))}" xChannelSelector="R" yChannelSelector="G" result="warp-moved"/>` +
        `<feMerge result="warp"><feMergeNode in="${source}"/><feMergeNode in="warp-moved"/></feMerge>`,
    );
    chain.current = 'warp';
    chain.restoreAlpha = true;
  }
  const oilPaint = value(adjust, 'oilPaint');
  if (oilPaint) {
    // Peinture à l'huile : la photo est adoucie, ses contours bougent comme
    // des coups de pinceau, puis ses tons se resserrent en aplats francs,
    // posée sur la photo d'origine qui remplit les bords sans trou. Le bruit
    // est recentré sur 0,5, sinon le pinceau pousse toujours du même côté.
    // Seuls les pixels de la photo servent, aucune couleur inventée. Lu
    // pareil par le navigateur et par resvg (vérifié : frontière qui tremble
    // en tons francs, coins pleins).
    const source = chain.current;
    const mix = clamp(oilPaint / 100);
    const levels = oilLevels(oilPaint);
    const table = Array.from({ length: levels }, (_, i) => r4(i / (levels - 1))).join(' ');
    const func = (channel: string) => `<feFunc${channel} type="discrete" tableValues="${table}"/>`;
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(Math.max(0.6, size * 0.0016) * (0.4 + 0.6 * mix))}" result="oil-soft"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(oilFrequency(size))}" numOctaves="2" seed="11" result="oil-noise"/>` +
        `<feComponentTransfer in="oil-noise" result="oil-centered"><feFuncR type="linear" slope="2.5" intercept="-0.5"/><feFuncG type="linear" slope="2.5" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="oil-soft" in2="oil-centered" scale="${r4(oilBrush(size, oilPaint))}" xChannelSelector="R" yChannelSelector="G" result="oil-moved"/>` +
        `<feMerge result="oil-filled"><feMergeNode in="${source}"/><feMergeNode in="oil-moved"/></feMerge>` +
        `<feComponentTransfer in="oil-filled" result="oil-flat">${func('R')}${func('G')}${func('B')}</feComponentTransfer>` +
        `<feComposite in="${source}" in2="oil-flat" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="oilPaint"/>`,
    );
    chain.current = 'oilPaint';
    chain.restoreAlpha = true;
  }
  const watercolor = value(adjust, 'watercolor');
  if (watercolor) {
    // Aquarelle : la photo est adoucie, ses bords bavent en grands lavis,
    // puis ses tons remontent vers le papier blanc comme une couleur
    // translucide, posée sur la photo d'origine qui remplit les bords sans
    // trou. Le bruit est recentré sur 0,5, sinon le lavis pousse toujours
    // du même côté. Seuls les pixels de la photo servent, aucune couleur
    // inventée. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(watercolor / 100);
    const table = watercolorTable(watercolor).join(' ');
    const func = (channel: string) => `<feFunc${channel} type="table" tableValues="${table}"/>`;
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(Math.max(0.8, size * 0.0025) * (0.4 + 0.6 * mix))}" result="wc-soft"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(watercolorFrequency(size))}" numOctaves="2" seed="7" result="wc-noise"/>` +
        `<feComponentTransfer in="wc-noise" result="wc-centered"><feFuncR type="linear" slope="2" intercept="-0.5"/><feFuncG type="linear" slope="2" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="wc-soft" in2="wc-centered" scale="${r4(watercolorBleed(size, watercolor))}" xChannelSelector="R" yChannelSelector="G" result="wc-moved"/>` +
        `<feMerge result="wc-filled"><feMergeNode in="${source}"/><feMergeNode in="wc-moved"/></feMerge>` +
        `<feComponentTransfer in="wc-filled" result="wc-paper">${func('R')}${func('G')}${func('B')}</feComponentTransfer>` +
        `<feComposite in="${source}" in2="wc-paper" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="watercolor"/>`,
    );
    chain.current = 'watercolor';
    chain.restoreAlpha = true;
  }
  const motionBlur = value(adjust, 'motionBlur');
  if (motionBlur) {
    // Flou de mouvement : flou gaussien horizontal seulement, la photo
    // traîne dans le sens de la lecture comme un sujet en vitesse, les
    // lignes horizontales restent franches. Normalisé sans halo sur les
    // bords. Seuls les pixels de la photo servent, aucune couleur
    // inventée. Lu pareil par le navigateur et par resvg.
    chain.step('motion-b', `<feGaussianBlur stdDeviation="${r4(motionRadius(size, motionBlur))} 0"/>`);
    chain.step('motionBlur', `<feColorMatrix type="matrix" values="${OPAQUE}"/>`);
    chain.restoreAlpha = true;
  }
  const glow = value(adjust, 'glow');
  if (glow) {
    // Halo lumineux : une copie adoucie de la photo est reversée en
    // lumière sur l'originale (fusion écran), les tons clairs rayonnent
    // comme un néon pendant que les ombres restent en place. Seuls les
    // pixels de la photo servent, aucune couleur inventée. Lu pareil
    // par le navigateur et par resvg.
    const source = chain.current;
    const amount = r4(glowAmount(glow));
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(glowRadius(size, glow))}" result="glow-soft"/>` +
        `<feColorMatrix in="glow-soft" type="matrix" values="${amount} 0 0 0 0 0 ${amount} 0 0 0 0 0 ${amount} 0 0 0 0 0 0 1" result="glow-light"/>` +
        `<feComposite in="${source}" in2="glow-light" operator="arithmetic" k1="-1" k2="1" k3="1" k4="0" result="glow"/>`,
    );
    chain.current = 'glow';
    chain.restoreAlpha = true;
  }
  const thermal = value(adjust, 'thermal');
  if (thermal) {
    // Thermique : la luminance de la photo traverse la palette Marka,
    // ombres en vert profond, tons moyens en vert, tons clairs en ambre
    // puis crème, comme une caméra de chaleur aux couleurs de la marque.
    // Seule la luminance de la photo sert, aucun détail inventé. Lu
    // pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(thermal / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="thermal-gray"/>` +
        transfer(thermalTable(0), thermalTable(1), thermalTable(2)).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="thermal-gray" result="thermal-map">',
        ) +
        `<feComposite in="${source}" in2="thermal-map" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="thermal"/>`,
    );
    chain.current = 'thermal';
    chain.restoreAlpha = true;
  }
  const infrared = value(adjust, 'infrared');
  if (infrared) {
    // Infrarouge : fausses couleurs en une matrice fondue selon la force,
    // le feuillage vire au rouge ambre, le ciel au turquoise, les rouges
    // au bleu violet. Seuls les canaux de la photo sont recomposés, aucun
    // détail inventé. Lu pareil par le navigateur et par resvg.
    chain.step('infrared', `<feColorMatrix type="matrix" values="${matrixValues(infraredMatrix(infrared))}"/>`);
  }
  const night = value(adjust, 'night');
  if (night) {
    // Nuit américaine : matrice fondue selon la force, les rouges chauds
    // chutent, le bleu domine et la lumière baisse, sans détail inventé.
    // Lu pareil par le navigateur et par resvg.
    chain.step('night', `<feColorMatrix type="matrix" values="${matrixValues(nightMatrix(night))}"/>`);
  }
  const cartoon = value(adjust, 'cartoon');
  if (cartoon) {
    // Dessin animé : la photo est adoucie, saturée puis ramenée à des
    // aplats francs, et ses contours sont cernés d'encre sombre multipliée
    // par-dessus, comme une planche dessinée. Seuls les pixels de la photo
    // servent, aucune couleur inventée. Lu pareil par le navigateur et par
    // resvg.
    const source = chain.current;
    const mix = clamp(cartoon / 100);
    const levels = cartoonLevels(cartoon);
    const table = Array.from({ length: levels }, (_, i) => r4(i / (levels - 1))).join(' ');
    const func = (channel: string) => `<feFunc${channel} type="discrete" tableValues="${table}"/>`;
    const gain = cartoonInkGain(cartoon);
    // Plateau central : les zones plates gardent leur aplat intact,
    // seule une vraie frontière reçoit l'encre.
    const ink = Array.from({ length: 17 }, (_, i) =>
      r4(Math.max(0, 1 - Math.max(0, Math.abs(i / 16 - 0.5) - 0.08) * 2 * gain)),
    );
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(Math.max(0.6, size * 0.0018) * (0.4 + 0.6 * mix))}" result="cartoon-soft"/>` +
        `<feColorMatrix in="cartoon-soft" type="saturate" values="${cartoonSaturation(cartoon)}" result="cartoon-vivid"/>` +
        `<feMerge result="cartoon-filled"><feMergeNode in="${source}"/><feMergeNode in="cartoon-vivid"/></feMerge>` +
        `<feComponentTransfer in="cartoon-filled" result="cartoon-flat">${func('R')}${func('G')}${func('B')}</feComponentTransfer>` +
        `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="cartoon-gray"/>` +
        `<feGaussianBlur in="cartoon-gray" stdDeviation="${r4(Math.max(0.6, size * 0.0012))}" result="cartoon-soft-gray"/>` +
        `<feConvolveMatrix in="cartoon-soft-gray" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" divisor="1" bias="0.5" preserveAlpha="true" result="cartoon-edge"/>` +
        transfer(ink).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="cartoon-edge" result="cartoon-ink">',
        ) +
        `<feComposite in="cartoon-flat" in2="cartoon-ink" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="cartoon-drawn"/>` +
        `<feComposite in="${source}" in2="cartoon-drawn" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="cartoon"/>`,
    );
    chain.current = 'cartoon';
    chain.restoreAlpha = true;
  }
  const engraving = value(adjust, 'engraving');
  if (engraving) {
    // Gravure : deux familles de hachures diagonales croisées, comme une
    // planche gravée. Chaque famille est une rampe de gris tuilée en
    // diagonale ; un pixel passe au noir quand le gris de sa rampe est
    // sous l'obscurité de la photo, la hachure s'épaissit donc avec
    // l'ombre, et la famille croisée ne paraît que dans les ombres
    // profondes. Seule la luminance de la photo sert, aucune couleur
    // inventée. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(engraving / 100);
    const cell = engravingCell(size);
    const steps = 6;
    const step = cell / steps;
    let floods = "";
    const nodesA: string[] = [];
    const nodesB: string[] = [];
    for (let j = 0; j < steps; j++) {
      for (let i = 0; i < steps; i++) {
        const shade = (rank: number) =>
          Math.round(255 * (0.08 + 0.84 * (rank / (steps - 1))))
            .toString(16)
            .padStart(2, "0");
        const a = shade((i + j) % steps);
        const b = shade((i - j + steps) % steps);
        floods +=
          `<feFlood flood-color="#${a}${a}${a}" x="${r4(i * step)}" y="${r4(j * step)}" width="${r4(step)}" height="${r4(step)}" result="eng-a${j * steps + i}"/>` +
          `<feFlood flood-color="#${b}${b}${b}" x="${r4(i * step)}" y="${r4(j * step)}" width="${r4(step)}" height="${r4(step)}" result="eng-b${j * steps + i}"/>`;
        nodesA.push(`<feMergeNode in="eng-a${j * steps + i}"/>`);
        nodesB.push(`<feMergeNode in="eng-b${j * steps + i}"/>`);
      }
    }
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="eng-gray"/>` +
        transfer([1, 0]).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="eng-gray" result="eng-inv">',
        ) +
        floods +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="eng-cell-a">${nodesA.join("")}</feMerge>` +
        `<feTile in="eng-cell-a" result="eng-lines-a"/>` +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="eng-cell-b">${nodesB.join("")}</feMerge>` +
        `<feTile in="eng-cell-b" result="eng-lines-b"/>` +
        `<feComponentTransfer in="eng-inv" result="eng-deep"><feFuncR type="linear" slope="1" intercept="-0.45"/><feFuncG type="linear" slope="1" intercept="-0.45"/><feFuncB type="linear" slope="1" intercept="-0.45"/></feComponentTransfer>` +
        `<feComposite in="eng-lines-a" in2="eng-inv" operator="arithmetic" k1="0" k2="12" k3="-12" k4="0.5" result="eng-bw-a"/>` +
        `<feComposite in="eng-lines-b" in2="eng-deep" operator="arithmetic" k1="0" k2="12" k3="-12" k4="0.5" result="eng-bw-b"/>` +
        `<feComposite in="eng-bw-a" in2="eng-bw-b" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="eng-lines"/>` +
        `<feComposite in="${source}" in2="eng-lines" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="engraving"/>`,
    );
    chain.current = 'engraving';
    chain.restoreAlpha = true;
  }
  const stainedGlass = value(adjust, 'stainedGlass');
  if (stainedGlass) {
    // Vitrail : la couleur au centre de chaque carreau est échantillonnée
    // comme la mosaïque, saturée puis ramenée à des aplats francs, et une
    // grille de plomb sombre sertit chaque carreau, comme un vitrail.
    // Seuls les pixels de la photo servent, aucune couleur inventée. Lu
    // pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(stainedGlass / 100);
    const cell = stainedGlassCell(size, stainedGlass);
    const half = cell / 2;
    const lead = stainedGlassLead(cell);
    const levels = 7;
    const table = Array.from({ length: levels }, (_, i) => r4(i / (levels - 1))).join(' ');
    const func = (channel: string) => `<feFunc${channel} type="discrete" tableValues="${table}"/>`;
    chain.raw(
      `<feFlood x="${r4(half - 0.5)}" y="${r4(half - 0.5)}" width="1" height="1" result="glass-dot"/>` +
        `<feComposite in="glass-dot" width="${r4(cell)}" height="${r4(cell)}" result="glass-cell"/>` +
        `<feTile in="glass-cell" result="glass-grid"/>` +
        `<feComposite in="${source}" in2="glass-grid" operator="in" result="glass-sample"/>` +
        `<feMorphology in="glass-sample" operator="dilate" radius="${r4(Math.max(0.5, half - 0.5))}" result="glass-panes"/>` +
        `<feColorMatrix in="glass-panes" type="saturate" values="${r4(1 + 0.45 * mix)}" result="glass-vivid"/>` +
        `<feComponentTransfer in="glass-vivid" result="glass-flat">${func('R')}${func('G')}${func('B')}</feComponentTransfer>` +
        `<feFlood flood-color="#232323" x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="glass-lead-dark"/>` +
        `<feFlood flood-color="#ffffff" x="${r4(lead)}" y="${r4(lead)}" width="${r4(cell - 2 * lead)}" height="${r4(cell - 2 * lead)}" result="glass-lead-open"/>` +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="glass-lead-cell"><feMergeNode in="glass-lead-dark"/><feMergeNode in="glass-lead-open"/></feMerge>` +
        `<feTile in="glass-lead-cell" result="glass-lead"/>` +
        `<feComposite in="glass-flat" in2="glass-lead" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="glass-leaded"/>` +
        `<feComposite in="${source}" in2="glass-leaded" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="stainedGlass"/>`,
    );
    chain.current = 'stainedGlass';
    chain.restoreAlpha = true;
  }
  const pastel = value(adjust, 'pastel');
  if (pastel) {
    // Pastel : la photo est adoucie, ses contours tremblent comme un trait
    // de craie, ses tons deviennent mats et relevés vers le papier, puis le
    // grain du papier traverse la couleur. Seuls les pixels de la photo
    // servent, aucune couleur inventée. Lu pareil par le navigateur et par
    // resvg.
    const source = chain.current;
    const mix = clamp(pastel / 100);
    const table = pastelTable(pastel).join(' ');
    const func = (channel: string) =>
      `<feFunc${channel} type="discrete" tableValues="${table}"/>`;
    const paper = pastelGrain(pastel);
    chain.raw(
      `<feGaussianBlur in="${source}" stdDeviation="${r4(Math.max(0.5, size * 0.0012) * (0.4 + 0.6 * mix))}" result="pastel-soft"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(pastelFrequency(size))}" numOctaves="2" seed="13" result="pastel-noise"/>` +
        `<feComponentTransfer in="pastel-noise" result="pastel-centered"><feFuncR type="linear" slope="2" intercept="-0.5"/><feFuncG type="linear" slope="2" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="pastel-soft" in2="pastel-centered" scale="${r4(pastelWobble(size, pastel))}" xChannelSelector="R" yChannelSelector="G" result="pastel-moved"/>` +
        `<feMerge result="pastel-filled"><feMergeNode in="${source}"/><feMergeNode in="pastel-moved"/></feMerge>` +
        `<feColorMatrix in="pastel-filled" type="saturate" values="${r4(1 - 0.18 * mix)}" result="pastel-matte"/>` +
        `<feComponentTransfer in="pastel-matte" result="pastel-tones">${func('R')}${func('G')}${func('B')}</feComponentTransfer>` +
        `<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="19" stitchTiles="stitch" result="pastel-paper-noise"/>` +
        `<feColorMatrix in="pastel-paper-noise" type="matrix" values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1" result="pastel-paper"/>` +
        `<feComposite in="pastel-tones" in2="pastel-paper" operator="arithmetic" k1="0" k2="1" k3="${paper}" k4="${r4(-paper / 2)}" result="pastel-chalk"/>` +
        `<feComposite in="${source}" in2="pastel-chalk" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="pastel"/>`,
    );
    chain.current = 'pastel';
    chain.restoreAlpha = true;
  }
  const pointillism = value(adjust, 'pointillism');
  if (pointillism) {
    // Pointillisme : la couleur au centre de chaque cellule devient un
    // point rond et franc, posé sur un papier crème qui reste visible
    // entre les points, comme une toile pointilliste. Seuls les pixels
    // de la photo servent, aucune couleur de point inventée. Lu pareil
    // par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(pointillism / 100);
    const cell = pointillismCell(size, pointillism);
    const half = cell / 2;
    const gap = pointillismGap(cell);
    chain.raw(
      `<feFlood x="${r4(half - 0.5)}" y="${r4(half - 0.5)}" width="1" height="1" result="point-dot"/>` +
        `<feComposite in="point-dot" width="${r4(cell)}" height="${r4(cell)}" result="point-cell"/>` +
        `<feTile in="point-cell" result="point-grid"/>` +
        `<feComposite in="${source}" in2="point-grid" operator="in" result="point-sample"/>` +
        `<feMorphology in="point-sample" operator="dilate" radius="${r4(Math.max(0.5, half - 0.5))}" result="point-flat"/>` +
        `<feColorMatrix in="point-flat" type="saturate" values="${pointillismSaturation(pointillism)}" result="point-vivid"/>` +
        `<feFlood flood-color="#000000" x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="point-mask-dark"/>` +
        `<feFlood flood-color="#ffffff" x="${gap}" y="${gap}" width="${r4(cell - 2 * gap)}" height="${r4(cell - 2 * gap)}" result="point-mask-open"/>` +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="point-mask-cell"><feMergeNode in="point-mask-dark"/><feMergeNode in="point-mask-open"/></feMerge>` +
        `<feTile in="point-mask-cell" result="point-mask-grid"/>` +
        `<feGaussianBlur in="point-mask-grid" stdDeviation="${r4(cell * 0.07)}" result="point-mask-soft"/>` +
        `<feComponentTransfer in="point-mask-soft" result="point-mask"><feFuncR type="linear" slope="3.2" intercept="-1.1"/><feFuncG type="linear" slope="3.2" intercept="-1.1"/><feFuncB type="linear" slope="3.2" intercept="-1.1"/></feComponentTransfer>` +
        `<feComponentTransfer in="point-mask" result="point-paper-mask"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>` +
        `<feComposite in="point-vivid" in2="point-mask" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="point-dots"/>` +
        `<feFlood flood-color="#f7f1e3" result="point-paper"/>` +
        `<feComposite in="point-paper" in2="point-paper-mask" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="point-gaps"/>` +
        `<feComposite in="point-dots" in2="point-gaps" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="point-canvas"/>` +
        `<feComposite in="${source}" in2="point-canvas" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="pointillism"/>`,
    );
    chain.current = 'pointillism';
    chain.restoreAlpha = true;
  }
  const crossStitch = value(adjust, "crossStitch");
  if (crossStitch) {
    // Broderie : la couleur au centre de chaque carreau devient un fil
    // cousu en croix sur une toile crème qui reste visible entre les
    // croix, comme un ouvrage au point de croix. Seuls les pixels de la
    // photo servent, aucune couleur de fil inventée. Lu pareil par le
    // navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(crossStitch / 100);
    const cell = crossStitchCell(size, crossStitch);
    const half = cell / 2;
    const steps = 8;
    const step = cell / steps;
    let floods = "";
    const nodes: string[] = [];
    for (let j = 0; j < steps; j++) {
      for (let i = 0; i < steps; i++) {
        const thread = Math.abs(i - j) <= 1 || Math.abs(i + j - (steps - 1)) <= 1;
        floods += `<feFlood flood-color="${thread ? "#ffffff" : "#000000"}" x="${r4(i * step)}" y="${r4(j * step)}" width="${r4(step)}" height="${r4(step)}" result="cross-mask-${j * steps + i}"/>`;
        nodes.push(`<feMergeNode in="cross-mask-${j * steps + i}"/>`);
      }
    }
    chain.raw(
      `<feFlood x="${r4(half - 0.5)}" y="${r4(half - 0.5)}" width="1" height="1" result="cross-dot"/>` +
        `<feComposite in="cross-dot" width="${r4(cell)}" height="${r4(cell)}" result="cross-cell"/>` +
        `<feTile in="cross-cell" result="cross-grid"/>` +
        `<feComposite in="${source}" in2="cross-grid" operator="in" result="cross-sample"/>` +
        `<feMorphology in="cross-sample" operator="dilate" radius="${r4(Math.max(0.5, half - 0.5))}" result="cross-flat"/>` +
        `<feColorMatrix in="cross-flat" type="saturate" values="${crossStitchSaturation(crossStitch)}" result="cross-vivid"/>` +
        floods +
        `<feMerge x="0" y="0" width="${r4(cell)}" height="${r4(cell)}" result="cross-mask-cell">${nodes.join("")}</feMerge>` +
        `<feTile in="cross-mask-cell" result="cross-mask-grid"/>` +
        `<feGaussianBlur in="cross-mask-grid" stdDeviation="${r4(cell * 0.03)}" result="cross-mask-soft"/>` +
        `<feComponentTransfer in="cross-mask-soft" result="cross-mask"><feFuncR type="linear" slope="3" intercept="-1"/><feFuncG type="linear" slope="3" intercept="-1"/><feFuncB type="linear" slope="3" intercept="-1"/></feComponentTransfer>` +
        `<feComponentTransfer in="cross-mask" result="cross-cloth-mask"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>` +
        `<feComposite in="cross-vivid" in2="cross-mask" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="cross-threads"/>` +
        `<feFlood flood-color="#f3ead8" result="cross-cloth"/>` +
        `<feComposite in="cross-cloth" in2="cross-cloth-mask" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="cross-gaps"/>` +
        `<feComposite in="cross-threads" in2="cross-gaps" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="cross-canvas"/>` +
        `<feComposite in="${source}" in2="cross-canvas" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="crossStitch"/>`,
    );
    chain.current = "crossStitch";
    chain.restoreAlpha = true;
  }
  const risograph = value(adjust, "risograph");
  if (risograph) {
    // Risographie : les ombres partent en encre verte profonde, les tons
    // moyens en encre corail décalée comme un repérage d'imprimerie, le
    // tout multiplié sur un papier crème. Seule la luminance de la photo
    // dose les encres, aucune forme inventée. Lu pareil par le navigateur
    // et par resvg.
    const source = chain.current;
    const mix = clamp(risograph / 100);
    const offset = risographOffset(size, risograph);
    const bleed = risographBleed(size, risograph);
    chain.raw(
      `<feColorMatrix in="${source}" type="saturate" values="0" result="riso-gray"/>` +
        `<feComponentTransfer in="riso-gray" result="riso-shadow-raw"><feFuncR type="linear" slope="-1.5385" intercept="1"/><feFuncG type="linear" slope="-1.5385" intercept="1"/><feFuncB type="linear" slope="-1.5385" intercept="1"/></feComponentTransfer>` +
        `<feGaussianBlur in="riso-shadow-raw" stdDeviation="${bleed}" result="riso-shadow-soft"/>` +
        `<feColorMatrix in="riso-shadow-soft" type="matrix" values="${OPAQUE}" result="riso-shadow"/>` +
        `<feComponentTransfer in="riso-gray" result="riso-mid-raw"><feFuncR type="table" tableValues="0 0.25 0.65 0.95 0.75 0.35 0"/><feFuncG type="table" tableValues="0 0.25 0.65 0.95 0.75 0.35 0"/><feFuncB type="table" tableValues="0 0.25 0.65 0.95 0.75 0.35 0"/></feComponentTransfer>` +
        `<feGaussianBlur in="riso-mid-raw" stdDeviation="${bleed}" result="riso-mid-soft"/>` +
        `<feOffset in="riso-mid-soft" dx="${offset}" dy="${r4(-offset * 0.6)}" result="riso-mid-shift"/>` +
        `<feColorMatrix in="riso-mid-shift" type="matrix" values="${OPAQUE}" result="riso-mid"/>` +
        `<feComponentTransfer in="riso-shadow" result="riso-shadow-inv"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>` +
        `<feComponentTransfer in="riso-mid" result="riso-mid-inv"><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer>` +
        `<feFlood flood-color="#0e6e5c" result="riso-green"/>` +
        `<feFlood flood-color="#e4572e" result="riso-coral"/>` +
        `<feFlood flood-color="#f7f1e3" result="riso-paper"/>` +
        `<feComposite in="riso-green" in2="riso-shadow" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="riso-green-ink"/>` +
        `<feComposite in="riso-paper" in2="riso-shadow-inv" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="riso-green-paper"/>` +
        `<feComposite in="riso-green-ink" in2="riso-green-paper" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="riso-green-layer"/>` +
        `<feComposite in="riso-coral" in2="riso-mid" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="riso-coral-ink"/>` +
        `<feComposite in="riso-paper" in2="riso-mid-inv" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="riso-coral-paper"/>` +
        `<feComposite in="riso-coral-ink" in2="riso-coral-paper" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="riso-coral-layer"/>` +
        `<feComposite in="riso-green-layer" in2="riso-coral-layer" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="riso-print"/>` +
        `<feComposite in="${source}" in2="riso-print" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="risograph"/>`,
    );
    chain.current = "risograph";
    chain.restoreAlpha = true;
  }
  const cyanotype = value(adjust, 'cyanotype');
  if (cyanotype) {
    // Cyanotype : la luminance de la photo traverse la palette du tirage
    // bleu, ombres en bleu de Prusse profond, tons moyens en bleu clair,
    // lumières en papier crème, comme un tirage solaire ancien. Seule la
    // luminance sert, aucun détail inventé. Lu pareil par le navigateur
    // et par resvg.
    const source = chain.current;
    const mix = clamp(cyanotype / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="cyano-gray"/>` +
        transfer(cyanotypeTable(0), cyanotypeTable(1), cyanotypeTable(2)).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="cyano-gray" result="cyano-map">',
        ) +
        `<feComposite in="${source}" in2="cyano-map" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="cyanotype"/>`,
    );
    chain.current = 'cyanotype';
    chain.restoreAlpha = true;
  }
  const bogolan = value(adjust, "bogolan");
  if (bogolan) {
    // Bogolan : la luminance de la photo tombe dans cinq aplats de terre
    // aux paliers francs, brun noir, rouille, ocre, sable puis crème,
    // comme la boue teintée des tissus bogolan. Seule la luminance sert,
    // aucun motif inventé. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(bogolan / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="bogo-gray"/>` +
        transfer(bogolanTable(0), bogolanTable(1), bogolanTable(2)).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="bogo-gray" result="bogo-map">',
        ) +
        `<feComposite in="${source}" in2="bogo-map" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="bogolan"/>`,
    );
    chain.current = "bogolan";
    chain.restoreAlpha = true;
  }
  const linocut = value(adjust, 'linocut');
  if (linocut) {
    // Linogravure : la luminance est d'abord déplacée par un bruit fin
    // comme des coups de gouge, posée sur la luminance d'origine qui
    // remplit les bords sans trou, puis tombe dans trois aplats francs,
    // encre verte profonde, ton moyen sauge, papier crème. Seule la
    // luminance sert, aucun motif inventé. Lu pareil par le navigateur
    // et par resvg.
    const source = chain.current;
    const mix = clamp(linocut / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="lino-gray"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(linocutFrequency(size))}" numOctaves="2" seed="23" result="lino-noise"/>` +
        `<feComponentTransfer in="lino-noise" result="lino-centered"><feFuncR type="linear" slope="2.5" intercept="-0.5"/><feFuncG type="linear" slope="2.5" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="lino-gray" in2="lino-centered" scale="${r4(linocutRoughness(size, linocut))}" xChannelSelector="R" yChannelSelector="G" result="lino-moved"/>` +
        `<feMerge result="lino-carved"><feMergeNode in="lino-gray"/><feMergeNode in="lino-moved"/></feMerge>` +
        transfer(linocutTable(0), linocutTable(1), linocutTable(2)).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="lino-carved" result="lino-map">',
        ) +
        `<feComposite in="${source}" in2="lino-map" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="linocut"/>`,
    );
    chain.current = 'linocut';
    chain.restoreAlpha = true;
  }
  const batik = value(adjust, 'batik');
  if (batik) {
    // Batik : le trait de cire tremble légèrement, les couleurs tombent
    // dans des aplats de teinture saturés, puis les craquelures de la
    // cire laissent des veines crème fines, comme un tissu teint à la
    // main. Les couleurs de la photo restent, aucun motif inventé. Lu
    // pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(batik / 100);
    const table = batikTable(batik);
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="${r4(batikFrequency(size))}" numOctaves="2" seed="31" result="batik-noise"/>` +
        `<feComponentTransfer in="batik-noise" result="batik-centered"><feFuncR type="linear" slope="2.5" intercept="-0.5"/><feFuncG type="linear" slope="2.5" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="${source}" in2="batik-centered" scale="${r4(batikWobble(size, batik))}" xChannelSelector="R" yChannelSelector="G" result="batik-moved"/>` +
        `<feMerge result="batik-filled"><feMergeNode in="${source}"/><feMergeNode in="batik-moved"/></feMerge>` +
        `<feColorMatrix in="batik-filled" type="saturate" values="1.18" result="batik-vivid"/>` +
        transfer(table, table, table).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="batik-vivid" result="batik-dye">',
        ) +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(batikFrequency(size) * 2.2)}" numOctaves="3" seed="41" result="batik-crackle-noise"/>` +
        `<feColorMatrix in="batik-crackle-noise" type="matrix" values="${LUMA_ROWS}" result="batik-crackle-gray"/>` +
        transfer(batikCrackleTable()).replace(
          '<feComponentTransfer>',
          '<feComponentTransfer in="batik-crackle-gray" result="batik-veins">',
        ) +
        `<feFlood flood-color="#f7f1e3" result="batik-cream"/>` +
        `<feComposite in="batik-cream" in2="batik-veins" operator="arithmetic" k1="${r4(batikCrackle(batik))}" k2="0" k3="0" k4="0" result="batik-wax"/>` +
        `<feComposite in="batik-dye" in2="batik-wax" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="batik-print"/>` +
        `<feComposite in="${source}" in2="batik-print" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="batik"/>`,
    );
    chain.current = 'batik';
    chain.restoreAlpha = true;
  }
  const chalkboard = value(adjust, "chalkboard");
  if (chalkboard) {
    // Craie sur ardoise : la luminance tremble légèrement comme un trait
    // de craie à la main, posée sur la luminance d'origine qui remplit
    // les bords sans trou, puis traverse la palette de l'ardoise verte
    // profonde vers la craie crème. Une poussière de craie fine voile
    // la surface. Seule la luminance sert, aucun dessin inventé. Lu
    // pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(chalkboard / 100);
    chain.raw(
      `<feColorMatrix in="${source}" type="matrix" values="${LUMA_ROWS}" result="chalk-gray"/>` +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(chalkboardFrequency(size))}" numOctaves="2" seed="53" result="chalk-noise"/>` +
        `<feComponentTransfer in="chalk-noise" result="chalk-centered"><feFuncR type="linear" slope="2.5" intercept="-0.5"/><feFuncG type="linear" slope="2.5" intercept="-0.5"/></feComponentTransfer>` +
        `<feDisplacementMap in="chalk-gray" in2="chalk-centered" scale="${r4(chalkboardWobble(size, chalkboard))}" xChannelSelector="R" yChannelSelector="G" result="chalk-moved"/>` +
        `<feMerge result="chalk-drawn"><feMergeNode in="chalk-gray"/><feMergeNode in="chalk-moved"/></feMerge>` +
        transfer(chalkboardTable(0), chalkboardTable(1), chalkboardTable(2)).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="chalk-drawn" result="chalk-map">',
        ) +
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(chalkboardFrequency(size) * 2.6)}" numOctaves="3" seed="67" result="chalk-dust-noise"/>` +
        `<feColorMatrix in="chalk-dust-noise" type="matrix" values="${LUMA_ROWS}" result="chalk-dust-gray"/>` +
        transfer(chalkboardDustTable()).replace(
          "<feComponentTransfer>",
          '<feComponentTransfer in="chalk-dust-gray" result="chalk-dust-mask">',
        ) +
        `<feFlood flood-color="#f7f1e3" result="chalk-cream"/>` +
        `<feComposite in="chalk-cream" in2="chalk-dust-mask" operator="arithmetic" k1="${r4(chalkboardDust(chalkboard))}" k2="0" k3="0" k4="0" result="chalk-dust"/>` +
        `<feComposite in="chalk-map" in2="chalk-dust" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="chalk-board"/>` +
        `<feComposite in="${source}" in2="chalk-board" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="chalkboard"/>`,
    );
    chain.current = "chalkboard";
    chain.restoreAlpha = true;
  }
  const anaglyph = value(adjust, 'anaglyph');
  if (anaglyph) {
    // Anaglyphe 3D : la même photo est posée deux fois, décalée en sens
    // opposé. La copie de gauche ne garde que le rouge, celle de droite
    // le vert et le bleu, puis les deux se recombinent. Avec des lunettes
    // rouge et cyan, chaque œil voit sa copie et le relief apparaît.
    // Seuls les pixels de la photo bougent. Lu pareil par le navigateur
    // et par resvg.
    const source = chain.current;
    const mix = clamp(anaglyph / 100);
    const shift = anaglyphShift(size, anaglyph);
    const redOnly = "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1";
    const cyanOnly = "0 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1";
    chain.raw(
      `<feColorMatrix in="${source}" type="saturate" values="${r4(anaglyphSaturation(anaglyph))}" result="ana-vivid"/>` +
        `<feColorMatrix in="ana-vivid" type="matrix" values="${redOnly}" result="ana-red0"/>` +
        `<feOffset in="ana-red0" dx="${r4(-shift)}" dy="0" result="ana-red"/>` +
        `<feColorMatrix in="ana-vivid" type="matrix" values="${cyanOnly}" result="ana-cyan0"/>` +
        `<feOffset in="ana-cyan0" dx="${r4(shift)}" dy="0" result="ana-cyan"/>` +
        `<feComposite in="ana-red" in2="ana-cyan" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="ana-pair"/>` +
        `<feComposite in="${source}" in2="ana-pair" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="anaglyph"/>`,
    );
    chain.current = 'anaglyph';
    chain.restoreAlpha = true;
  }
  const glitter = value(adjust, 'glitter');
  if (glitter) {
    // Paillettes dorées : un bruit fin seuillé ne garde que des points
    // épars, teintés or, posés sur la photo. Plus la force monte, plus
    // les points sont nombreux. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(glitter / 100);
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="${r4(glitterFrequency(size))}" numOctaves="2" seed="71" stitchTiles="stitch" result="glit-noise"/>` +
        `<feColorMatrix in="glit-noise" type="matrix" values="0 0 0 0 1 0 0 0 0 0.78 0 0 0 0 0.25 6 0 0 0 ${r4(-glitterThreshold(glitter))}" result="glit-raw"/>` +
        `<feComponentTransfer in="glit-raw" result="glit-dots"><feFuncA type="gamma" amplitude="1" exponent="2" offset="0"/></feComponentTransfer>` +
        `<feComposite in="glit-dots" in2="${source}" operator="over" result="glit-over"/>` +
        `<feComposite in="${source}" in2="glit-over" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="glitter"/>`,
    );
    chain.current = 'glitter';
    chain.restoreAlpha = true;
  }
  const rain = value(adjust, 'rain');
  if (rain) {
    // Pluie : un bruit très allongé verticalement, seuillé, ne garde que
    // des traits d'eau pâles posés sur la photo. Plus la force monte, plus
    // les traits sont nombreux. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(rain / 100);
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="${r4(rainFrequency(size))} ${r4(rainStretch(size))}" numOctaves="2" seed="97" stitchTiles="stitch" result="rain-noise"/>` +
        `<feColorMatrix in="rain-noise" type="matrix" values="0 0 0 0 0.82 0 0 0 0 0.9 0 0 0 0 1 5 0 0 0 ${r4(-rainThreshold(rain))}" result="rain-raw"/>` +
        `<feComponentTransfer in="rain-raw" result="rain-streaks"><feFuncA type="gamma" amplitude="1" exponent="1.6" offset="0"/></feComponentTransfer>` +
        `<feComposite in="rain-streaks" in2="${source}" operator="over" result="rain-over"/>` +
        `<feComposite in="${source}" in2="rain-over" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="rain"/>`,
    );
    chain.current = 'rain';
    chain.restoreAlpha = true;
  }
  const snow = value(adjust, 'snow');
  if (snow) {
    // Neige : un bruit basse fréquence seuillé puis adouci ne garde que des
    // flocons blancs doux posés sur la photo. Plus la force monte, plus ils
    // sont nombreux. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(snow / 100);
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="${r4(snowFrequency(size))}" numOctaves="2" seed="131" stitchTiles="stitch" result="snow-noise"/>` +
        `<feColorMatrix in="snow-noise" type="matrix" values="0 0 0 0 0.96 0 0 0 0 0.98 0 0 0 0 1 5 0 0 0 ${r4(-snowThreshold(snow))}" result="snow-raw"/>` +
        `<feComponentTransfer in="snow-raw" result="snow-soft"><feFuncA type="gamma" amplitude="1" exponent="1.4" offset="0"/></feComponentTransfer>` +
        `<feGaussianBlur in="snow-soft" stdDeviation="${r4(snowBlur(size))}" result="snow-flakes"/>` +
        `<feComposite in="snow-flakes" in2="${source}" operator="over" result="snow-over"/>` +
        `<feComposite in="${source}" in2="snow-over" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="snow"/>`,
    );
    chain.current = 'snow';
    chain.restoreAlpha = true;
  }
  const confetti = value(adjust, 'confetti');
  if (confetti) {
    // Confettis : trois bruits allongés seuillés, teintés vert Marka, ambre et
    // crème, posés en morceaux de papier sur la photo. Plus la force monte,
    // plus ils sont nombreux. Lu pareil par le navigateur et par resvg.
    const source = chain.current;
    const mix = clamp(confetti / 100);
    const [fx, fy] = confettiFrequency(size);
    const t = confettiThreshold(confetti);
    const layers: [string, number, string, number][] = [
      ['green', 149, '0.04 0.42 0.29', 0],
      ['amber', 157, '0.95 0.62 0.05', 0.08],
      ['cream', 163, '0.97 0.94 0.88', 0.16],
    ];
    let current = source;
    let svg = '';
    for (const [name, seed, rgb, offset] of layers) {
      const [r, g, b] = rgb.split(' ');
      svg +=
        `<feTurbulence type="fractalNoise" baseFrequency="${r4(fx)} ${r4(fy)}" numOctaves="2" seed="${seed}" stitchTiles="stitch" result="confetti-noise-${name}"/>` +
        `<feColorMatrix in="confetti-noise-${name}" type="matrix" values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 5 0 0 0 ${r4(-(t + offset))}" result="confetti-${name}"/>` +
        `<feComposite in="confetti-${name}" in2="${current}" operator="over" result="confetti-over-${name}"/>`;
      current = `confetti-over-${name}`;
    }
    svg += `<feComposite in="${source}" in2="${current}" operator="arithmetic" k1="0" k2="${r4(1 - mix)}" k3="${r4(mix)}" k4="0" result="confetti"/>`;
    chain.raw(svg);
    chain.current = 'confetti';
    chain.restoreAlpha = true;
  }
  const grain = value(adjust, 'grain') / 100;
  if (grain) {
    const g = grain * 0.32;
    const source = chain.current;
    chain.raw(
      `<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch" result="noise-t"/>` +
        `<feColorMatrix in="noise-t" type="matrix" values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1" result="noise"/>` +
        `<feComposite in="${source}" in2="noise" operator="arithmetic" k1="0" k2="1" k3="${r4(g)}" k4="${r4(-g / 2)}" result="grain"/>`,
    );
    chain.current = 'grain';
    chain.restoreAlpha = true;
  }
  if (chain.restoreAlpha) {
    // Couleurs ramenées à l'opacité, puis découpées par l'alpha d'origine : bords nets.
    chain.step('flat', `<feColorMatrix type="matrix" values="${OPAQUE}"/>`);
    chain.raw(`<feComposite in="flat" in2="SourceAlpha" operator="in"/>`);
  }
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${chain.parts.join('')}</filter>`;
}

// ─── Cadrage ───

export interface PhotoPlacement {
  /** Zone recadrée, dans le repère de l'élément. */
  region: { x: number; y: number; width: number; height: number };
  /** Image entière (le recadrage la découpe), dans le repère de l'élément. */
  image: { x: number; y: number; width: number; height: number };
  /** Transformation de redressement autour du centre du cadre ; null sans redressement. */
  transform: string | null;
  /** Agrandissement dû au redressement (1 sans redressement). */
  zoom: number;
}

/**
 * Position de la photo dans son cadre : zone recadrée en recouvrement (cadrée par le point de
 * focus) ou contenue ; un redressement agrandit l'image juste assez pour couvrir le cadre.
 */
export function photoPlacement(el: PhotoFrame): PhotoPlacement {
  const crop = el.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const cw = Math.max(1e-6, crop.width) * el.naturalWidth;
  const ch = Math.max(1e-6, crop.height) * el.naturalHeight;
  const scale =
    el.fit === 'cover'
      ? Math.max(el.width / cw, el.height / ch)
      : Math.min(el.width / cw, el.height / ch);
  const width = cw * scale;
  const height = ch * scale;
  const fx = el.fit === 'cover' ? (el.focusX ?? 0.5) : 0.5;
  const fy = el.fit === 'cover' ? (el.focusY ?? 0.5) : 0.5;
  const region = { x: (el.width - width) * fx, y: (el.height - height) * fy, width, height };
  const image = {
    x: region.x - crop.x * el.naturalWidth * scale,
    y: region.y - crop.y * el.naturalHeight * scale,
    width: el.naturalWidth * scale,
    height: el.naturalHeight * scale,
  };
  const angle = el.straighten ?? 0;
  if (!angle) return { region, image, transform: null, zoom: 1 };

  // Redressement autour du centre du cadre ; en recouvrement, agrandissement minimal pour que la
  // zone recadrée tournée contienne encore les quatre coins du cadre.
  const cx = el.width / 2;
  const cy = el.height / 2;
  let zoom = 1;
  if (el.fit === 'cover') {
    const a = (-angle * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    for (const [px, py] of [
      [0, 0],
      [el.width, 0],
      [0, el.height],
      [el.width, el.height],
    ]) {
      const qx = cos * (px - cx) - sin * (py - cy);
      const qy = sin * (px - cx) + cos * (py - cy);
      const limitX = qx >= 0 ? region.x + region.width - cx : cx - region.x;
      const limitY = qy >= 0 ? region.y + region.height - cy : cy - region.y;
      zoom = Math.max(
        zoom,
        Math.abs(qx) / Math.max(1e-6, limitX),
        Math.abs(qy) / Math.max(1e-6, limitY),
      );
    }
  }
  const transform = `translate(${r4(cx)} ${r4(cy)}) rotate(${r4(angle)}) scale(${r4(zoom)}) translate(${r4(-cx)} ${r4(-cy)})`;
  return { region, image, transform, zoom };
}

// ─── Effets de détourage ───

export interface PhotoOutline {
  color: string;
  /** Épaisseur, en px du document. */
  width: number;
}

export interface PhotoGlow {
  color: string;
  size: number;
  opacity: number;
}

/** Contour « autocollant » et lueur autour de la forme visible (après détourage). */
export function effectsFilter(
  id: string,
  outline: PhotoOutline | null | undefined,
  glow: PhotoGlow | null | undefined,
  box: { width: number; height: number },
): string | null {
  const nodes: string[] = [];
  const parts: string[] = [];
  if (glow && glow.size > 0 && glow.opacity > 0) {
    parts.push(
      `<feGaussianBlur in="SourceAlpha" stdDeviation="${r4(glow.size / 2)}" result="glow-a"/><feFlood flood-color="${glow.color}" flood-opacity="${r4(glow.opacity)}"/><feComposite in2="glow-a" operator="in" result="glow"/>`,
    );
    nodes.push('glow');
  }
  if (outline && outline.width > 0) {
    parts.push(
      `<feMorphology in="SourceAlpha" operator="dilate" radius="${r4(outline.width)}" result="line-a"/><feFlood flood-color="${outline.color}"/><feComposite in2="line-a" operator="in" result="line"/>`,
    );
    nodes.push('line');
  }
  if (!nodes.length) return null;
  const pad = Math.ceil((outline?.width ?? 0) + (glow?.size ?? 0) * 1.5 + 4);
  const merge = [...nodes, 'SourceGraphic'].map((n) => `<feMergeNode in="${n}"/>`).join('');
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="${-pad}" y="${-pad}" width="${r4(box.width + pad * 2)}" height="${r4(box.height + pad * 2)}" color-interpolation-filters="sRGB">${parts.join('')}<feMerge>${merge}</feMerge></filter>`;
}

/** Vignette : dégradé radial posé sur la zone recadrée. */
export function vignetteGradient(id: string, amount: number, region: PhotoPlacement['region']) {
  const strength = Math.min(1, Math.abs(amount) / 100) * 0.75;
  const color = amount > 0 ? '#ffffff' : '#000000';
  const r = Math.hypot(region.width, region.height) / 2;
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${r4(region.x + region.width / 2)}" cy="${r4(region.y + region.height / 2)}" r="${r4(r)}"><stop offset="0.45" stop-color="${color}" stop-opacity="0"/><stop offset="1" stop-color="${color}" stop-opacity="${r4(strength)}"/></radialGradient>`;
}

// ─── Préréglages ───

export interface PhotoPreset {
  id: string;
  adjust: PhotoAdjust;
}

/** Filtres prêts à l'emploi (vignettes de la galerie de l'éditeur). */
export const PHOTO_PRESETS: readonly PhotoPreset[] = [
  { id: 'original', adjust: {} },
  { id: 'auto', adjust: { contrast: 12, vibrance: 18, clarity: 12, sharpen: 20 } },
  { id: 'vivid', adjust: { contrast: 18, saturation: 25, vibrance: 20, clarity: 10 } },
  { id: 'warm', adjust: { temperature: 35, tint: 5, vibrance: 10, fade: 6 } },
  { id: 'cool', adjust: { temperature: -35, tint: -4, contrast: 8 } },
  { id: 'golden', adjust: { temperature: 45, highlights: -20, shadows: 18, saturation: 8 } },
  { id: 'matte', adjust: { fade: 45, contrast: -12, saturation: -15 } },
  { id: 'vintage', adjust: { tone: 'sepia', fade: 30, vignette: -40, grain: 30, contrast: 6 } },
  { id: 'mono', adjust: { tone: 'mono', contrast: 18, clarity: 15 } },
  { id: 'noir', adjust: { tone: 'mono', contrast: 55, blacks: -30, vignette: -45, grain: 20 } },
  { id: 'fade-mono', adjust: { tone: 'mono', fade: 40, contrast: -10 } },
  {
    id: 'dramatic',
    adjust: {
      contrast: 40,
      highlights: -35,
      shadows: 25,
      clarity: 35,
      vibrance: -10,
      vignette: -35,
    },
  },
  {
    id: 'cinema',
    adjust: {
      contrast: 22,
      temperature: -12,
      tint: 6,
      fade: 18,
      saturation: -10,
      curves: {
        r: [
          { x: 0, y: 0.02 },
          { x: 1, y: 0.97 },
        ],
        b: [
          { x: 0, y: 0.08 },
          { x: 1, y: 0.92 },
        ],
      },
    },
  },
  { id: 'bright', adjust: { exposure: 0.4, shadows: 30, highlights: -10, vibrance: 12 } },
  {
    id: 'duotone-sunset',
    adjust: { tone: 'duotone', duotone: ['#3a0f4e', '#ffb347'], contrast: 15 },
  },
  {
    id: 'duotone-ocean',
    adjust: { tone: 'duotone', duotone: ['#062a3d', '#7fe7dc'], contrast: 15 },
  },
  { id: 'glitch', adjust: { glitch: 65, contrast: 15, saturation: 20 } },
  { id: 'poster', adjust: { posterize: 70, contrast: 18, saturation: 22 } },
  { id: 'mosaic', adjust: { pixelate: 55, saturation: 15, contrast: 8 } },
  { id: 'sketch', adjust: { sketch: 85, contrast: 12 } },
  { id: 'emboss', adjust: { emboss: 80, contrast: 10 } },
  { id: 'solar', adjust: { solarize: 85, saturation: 15, contrast: 8 } },
  { id: 'stamp', adjust: { threshold: 100 } },
  { id: 'splice', adjust: { splice: 70, contrast: 10, saturation: 12 } },
  { id: 'tv', adjust: { scanlines: 70, contrast: 8, saturation: 10 } },
  { id: 'newsprint', adjust: { halftone: 100, contrast: 10 } },
  { id: 'wave', adjust: { warp: 70, saturation: 15, contrast: 8 } },
  { id: 'oil', adjust: { oilPaint: 75, saturation: 18, contrast: 8 } },
  { id: 'watercolor', adjust: { watercolor: 75, saturation: 10, contrast: 4 } },
  { id: 'speed', adjust: { motionBlur: 70, saturation: 12, contrast: 10 } },
  { id: 'neon', adjust: { glow: 75, saturation: 18, contrast: 12 } },
  { id: 'thermal', adjust: { thermal: 100, contrast: 8 } },
  { id: 'infrared', adjust: { infrared: 100, contrast: 10, saturation: 10 } },
  { id: 'night', adjust: { night: 100, contrast: 12, vignette: -25 } },
  { id: 'cartoon', adjust: { cartoon: 85, contrast: 8 } },
  { id: 'engraving', adjust: { engraving: 100, contrast: 10 } },
  { id: 'stained-glass', adjust: { stainedGlass: 90, contrast: 8 } },
  { id: 'pastel', adjust: { pastel: 90, saturation: 6 } },
  { id: 'pointillism', adjust: { pointillism: 90, saturation: 10 } },
  { id: 'cross-stitch', adjust: { crossStitch: 90, saturation: 8 } },
  { id: 'risograph', adjust: { risograph: 90, grain: 22, contrast: 6 } },
  { id: 'cyanotype', adjust: { cyanotype: 95, grain: 14, contrast: 8 } },
  { id: 'bogolan', adjust: { bogolan: 95, grain: 18, contrast: 6 } },
  { id: 'linocut', adjust: { linocut: 95, grain: 16, contrast: 10 } },
  { id: 'batik', adjust: { batik: 90, saturation: 8, contrast: 6 } },
  { id: 'chalkboard', adjust: { chalkboard: 95, grain: 12, contrast: 6 } },
  { id: 'anaglyph', adjust: { anaglyph: 85, contrast: 8 } },
  { id: 'glitter', adjust: { glitter: 80, saturation: 6 } },
  { id: 'rain', adjust: { rain: 80, saturation: -8, contrast: 4 } },
  { id: 'snow', adjust: { snow: 85, saturation: -6, contrast: 2 } },
  { id: 'confetti', adjust: { confetti: 85, saturation: 6, contrast: 2 } },
  {
    id: 'miniature',
    adjust: { tiltShift: 75, tiltPosition: 50, tiltWidth: 28, saturation: 15, contrast: 10 },
  },
];
