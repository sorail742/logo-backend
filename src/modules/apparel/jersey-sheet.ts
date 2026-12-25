// Planches maillots (noms et numéros) : validation et mise en page bornées, en millimètres
// réels, sur papier blanc A4/A3. Mêmes constantes et même algorithme que le front
// (src/lib/apparel/jersey.ts) : le serveur fait foi pour la taille, les pages et les alertes,
// le front trace le SVG exactement à ces positions. Styles sportifs génériques seulement,
// aucune marque, aucun club, aucune fédération.

export const JERSEY_STYLE_IDS = [
  'contour-double-bloc',
  'contour-double-arrondi',
  'bloc-angulaire',
  'varsity',
  'serif-elegant',
  'italique-vitesse',
  'neon-contour',
  'degrade-flamme',
  'metal-dore',
  'halftone',
  'lignes-geometriques',
  'plein-classique',
] as const;
export type JerseyStyleId = (typeof JERSEY_STYLE_IDS)[number];

/** Métriques de la police de chaque style : largeur d'un chiffre et hauteur de capitale, en em. */
export const JERSEY_STYLE_METRICS: Record<JerseyStyleId, { digitFactor: number; capFactor: number; letterFactor: number }> = {
  'contour-double-bloc': { digitFactor: 0.4, capFactor: 0.7, letterFactor: 0.49 },
  'contour-double-arrondi': { digitFactor: 0.61, capFactor: 0.6, letterFactor: 0.71 },
  'bloc-angulaire': { digitFactor: 0.67, capFactor: 0.7, letterFactor: 0.79 },
  varsity: { digitFactor: 0.63, capFactor: 0.74, letterFactor: 0.84 },
  'serif-elegant': { digitFactor: 0.49, capFactor: 0.63, letterFactor: 0.74 },
  'italique-vitesse': { digitFactor: 0.68, capFactor: 0.63, letterFactor: 0.69 },
  'neon-contour': { digitFactor: 0.48, capFactor: 0.7, letterFactor: 0.57 },
  'degrade-flamme': { digitFactor: 0.68, capFactor: 0.63, letterFactor: 0.69 },
  'metal-dore': { digitFactor: 0.67, capFactor: 0.7, letterFactor: 0.79 },
  halftone: { digitFactor: 0.67, capFactor: 0.69, letterFactor: 0.87 },
  'lignes-geometriques': { digitFactor: 0.36, capFactor: 0.62, letterFactor: 0.45 },
  'plein-classique': { digitFactor: 0.49, capFactor: 0.86, letterFactor: 0.57 },
};

export const JERSEY_SHEETS = {
  A4: { widthMm: 210, heightMm: 297 },
  A3: { widthMm: 297, heightMm: 420 },
} as const;
export type JerseySheetSize = keyof typeof JERSEY_SHEETS;

/** Marge d'impression prudente (toutes imprimantes) et écarts de découpe entre motifs. */
export const JERSEY_MARGIN_MM = 10;
export const JERSEY_GAP_X_MM = 10;
export const JERSEY_GAP_Y_MM = 12;
export const JERSEY_MAX_PLAYERS = 60;
export const JERSEY_MIN_HEIGHT_CM = 8;
export const JERSEY_MAX_HEIGHT_CM = 35;

export interface JerseyPlayerInput {
  name: string;
  number: string;
}

export interface JerseySheetInput {
  players: JerseyPlayerInput[];
  styleId: JerseyStyleId;
  fillColor: string;
  outlineColor: string;
  /** Hauteur réelle du numéro, en centimètres. */
  numberHeightCm: number;
  sheet: JerseySheetSize;
  /** Miroir pour presse à chaud : activé par défaut côté front. */
  mirror: boolean;
  nameArc: boolean;
}

export interface JerseyPlacement {
  index: number;
  name: string;
  number: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Hauteur du numéro réellement imprimée (après réduction éventuelle), en mm. */
  numberHeightMm: number;
  nameHeightMm: number;
  scale: number;
}

export interface JerseyWarning {
  code: 'DUPLICATE_NUMBER' | 'SCALED_TO_FIT' | 'NAME_SHRUNK' | 'MIRROR_OFF' | 'LIGHT_ON_WHITE';
  message: string;
  index?: number;
}

export interface JerseySheetResult {
  sheet: JerseySheetSize;
  sheetWidthMm: number;
  sheetHeightMm: number;
  marginMm: number;
  mirror: boolean;
  nameArc: boolean;
  styleId: JerseyStyleId;
  pages: { placements: JerseyPlacement[] }[];
  warnings: JerseyWarning[];
  totals: { players: number; pages: number };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Dimensions d'un motif nom + numéro à la taille demandée, avant réduction éventuelle. */
export function jerseyBlockSize(input: JerseySheetInput, player: JerseyPlayerInput) {
  const metrics = JERSEY_STYLE_METRICS[input.styleId];
  const sheet = JERSEY_SHEETS[input.sheet];
  const printableW = sheet.widthMm - JERSEY_MARGIN_MM * 2;
  const numberHeightMm = input.numberHeightCm * 10;
  const numberFontMm = numberHeightMm / metrics.capFactor;
  // Contour double compris : le trait déborde d'environ 4,5 % de la hauteur de chaque côté.
  const outlinePadMm = numberHeightMm * 0.16;
  const numberWidthMm = player.number.length * metrics.digitFactor * numberFontMm + outlinePadMm;
  const nameHeightMm = Math.min(55, Math.max(16, numberHeightMm * 0.16));
  const nameFontMm = nameHeightMm / metrics.capFactor;
  const rawNameWidthMm = player.name
    ? player.name.length * metrics.letterFactor * nameFontMm + outlinePadMm * 0.5
    : 0;
  const nameWidthMm = Math.min(rawNameWidthMm, printableW);
  const widthMm = Math.max(numberWidthMm, nameWidthMm);
  const heightMm =
    numberHeightMm +
    outlinePadMm +
    (player.name ? nameHeightMm + numberHeightMm * 0.05 + (input.nameArc ? nameHeightMm * 0.35 : 0) : 0);
  return { widthMm, heightMm, numberHeightMm, nameHeightMm, nameShrunk: rawNameWidthMm > printableW };
}

/**
 * Mise en page en rangées (gauche à droite, retour à la ligne, nouvelle page) sans jamais
 * dépasser la zone imprimable. Un motif plus grand que la feuille est réduit et signalé.
 */
export function layoutJerseySheet(input: JerseySheetInput): JerseySheetResult {
  const sheet = JERSEY_SHEETS[input.sheet];
  const printableW = sheet.widthMm - JERSEY_MARGIN_MM * 2;
  const printableH = sheet.heightMm - JERSEY_MARGIN_MM * 2;
  const warnings: JerseyWarning[] = [];

  const seen = new Map<string, number>();
  input.players.forEach((player, index) => {
    const first = seen.get(player.number);
    if (first !== undefined) {
      warnings.push({
        code: 'DUPLICATE_NUMBER',
        index,
        message: `Numéro ${player.number} déjà utilisé (joueur ${first + 1}).`,
      });
    } else {
      seen.set(player.number, index);
    }
  });
  if (!input.mirror) {
    warnings.push({
      code: 'MIRROR_OFF',
      message: 'Miroir désactivé : à réserver à une impression directe, pas à la presse à chaud.',
    });
  }
  const light = (hex: string) => {
    const v = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.92;
  };
  if (light(input.fillColor) && light(input.outlineColor)) {
    warnings.push({
      code: 'LIGHT_ON_WHITE',
      message: 'Remplissage et contour presque blancs : invisibles sur le papier blanc.',
    });
  }

  type Block = JerseyPlacement & { page: number };
  const blocks: Block[] = [];
  let page = 0;
  let x = JERSEY_MARGIN_MM;
  let y = JERSEY_MARGIN_MM;
  let rowHeight = 0;

  input.players.forEach((player, index) => {
    const size = jerseyBlockSize(input, player);
    if (size.nameShrunk) {
      warnings.push({
        code: 'NAME_SHRUNK',
        index,
        message: `Nom « ${player.name} » réduit pour tenir dans la largeur de la feuille.`,
      });
    }
    const scale = Math.min(1, printableW / size.widthMm, printableH / size.heightMm);
    if (scale < 1) {
      warnings.push({
        code: 'SCALED_TO_FIT',
        index,
        message: `Motif réduit à ${Math.round(scale * 100)} % pour tenir sur ${input.sheet} : numéro de ${round2((size.numberHeightMm * scale) / 10)} cm au lieu de ${input.numberHeightCm} cm. Choisissez A3 ou une hauteur plus petite.`,
      });
    }
    const widthMm = size.widthMm * scale;
    const heightMm = size.heightMm * scale;
    if (x + widthMm > sheet.widthMm - JERSEY_MARGIN_MM && x > JERSEY_MARGIN_MM) {
      x = JERSEY_MARGIN_MM;
      y += rowHeight + JERSEY_GAP_Y_MM;
      rowHeight = 0;
    }
    if (y + heightMm > sheet.heightMm - JERSEY_MARGIN_MM && y > JERSEY_MARGIN_MM) {
      page += 1;
      x = JERSEY_MARGIN_MM;
      y = JERSEY_MARGIN_MM;
      rowHeight = 0;
    }
    blocks.push({
      index,
      name: player.name,
      number: player.number,
      page,
      xMm: round2(x),
      yMm: round2(y),
      widthMm: round2(widthMm),
      heightMm: round2(heightMm),
      numberHeightMm: round2(size.numberHeightMm * scale),
      nameHeightMm: round2(size.nameHeightMm * scale),
      scale: round2(scale),
    });
    x += widthMm + JERSEY_GAP_X_MM;
    rowHeight = Math.max(rowHeight, heightMm);
  });

  // Chaque rangée est centrée horizontalement : planche équilibrée, découpe plus simple.
  const rows = new Map<string, Block[]>();
  for (const block of blocks) {
    const key = `${block.page}:${block.yMm}`;
    rows.set(key, [...(rows.get(key) ?? []), block]);
  }
  for (const row of rows.values()) {
    const used = row.reduce((sum, b) => sum + b.widthMm, 0) + JERSEY_GAP_X_MM * (row.length - 1);
    const shift = (printableW - used) / 2;
    if (shift > 0) for (const block of row) block.xMm = round2(block.xMm + shift);
  }

  const pages: { placements: JerseyPlacement[] }[] = [];
  for (const { page: p, ...placement } of blocks) {
    pages[p] ??= { placements: [] };
    pages[p].placements.push(placement);
  }
  if (!pages.length) pages.push({ placements: [] });

  return {
    sheet: input.sheet,
    sheetWidthMm: sheet.widthMm,
    sheetHeightMm: sheet.heightMm,
    marginMm: JERSEY_MARGIN_MM,
    mirror: input.mirror,
    nameArc: input.nameArc,
    styleId: input.styleId,
    pages,
    warnings,
    totals: { players: input.players.length, pages: pages.length },
  };
}
