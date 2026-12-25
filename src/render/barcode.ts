// Codes-barres EAN-13, EAN-8, UPC-A, Code 39 et Code 128 : étiquettes prix, stock et emballages des commerçants.
// Même module côté front (src/lib/render/barcode.ts). Fond blanc et zones de silence inclus :
// le code reste lisible à l'impression sur toute couleur de création.

export type BarcodeKind = "ean13" | "ean8" | "upca" | "code39" | "code128";

export interface BarcodeResult {
  svg: string;
  /** Texte final encodé (clé de contrôle incluse quand elle est calculée). */
  text: string;
  width: number;
  height: number;
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function ink(color: string | undefined): string {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#111111";
}

/** Clé de contrôle EAN-13 pour les 12 premiers chiffres, ou null si l'entrée n'en a pas 12. */
export function ean13CheckDigit(twelve: string): string | null {
  if (!/^\d{12}$/.test(twelve)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelve[i]) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/** 13 chiffres validés : 12 chiffres reçoivent leur clé, 13 doivent déjà la porter juste. */
export function normalizeEan13(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  if (/^\d{12}$/.test(digits)) return digits + ean13CheckDigit(digits);
  if (/^\d{13}$/.test(digits) && ean13CheckDigit(digits.slice(0, 12)) === digits[12]) return digits;
  return null;
}

const EAN_L = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
];
const EAN_G = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
];
const EAN_PARITY = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
];

function ean13Modules(digits: string): string {
  const parity = EAN_PARITY[Number(digits[0])]!;
  let modules = "101";
  for (let i = 1; i <= 6; i++) {
    const digit = Number(digits[i]);
    modules += parity[i - 1] === "L" ? EAN_L[digit] : EAN_G[digit];
  }
  modules += "01010";
  for (let i = 7; i <= 12; i++) {
    // Code R : complément du code L.
    modules += EAN_L[Number(digits[i])]!.split("").map((bit) => (bit === "1" ? "0" : "1")).join("");
  }
  return modules + "101";
}

/** Clé GTIN : le dernier chiffre de données pèse 3, puis 1 en alternant vers la gauche. */
function gtinCheckDigit(data: string): string {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const fromRight = data.length - 1 - i;
    sum += Number(data[i]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return String((10 - (sum % 10)) % 10);
}

function normalizeGtin(value: string, dataLength: number): string | null {
  const digits = value.replace(/[\s-]/g, "");
  if (new RegExp(`^\\d{${dataLength}}$`).test(digits)) return digits + gtinCheckDigit(digits);
  if (
    new RegExp(`^\\d{${dataLength + 1}}$`).test(digits) &&
    gtinCheckDigit(digits.slice(0, dataLength)) === digits[dataLength]
  )
    return digits;
  return null;
}

/** Clé de contrôle EAN-8 pour les 7 premiers chiffres, ou null. */
export function ean8CheckDigit(seven: string): string | null {
  return /^\d{7}$/.test(seven) ? gtinCheckDigit(seven) : null;
}

/** 8 chiffres validés : 7 chiffres reçoivent leur clé, 8 doivent déjà la porter juste. */
export function normalizeEan8(value: string): string | null {
  return normalizeGtin(value, 7);
}

/** Clé de contrôle UPC-A pour les 11 premiers chiffres, ou null. */
export function upcaCheckDigit(eleven: string): string | null {
  return /^\d{11}$/.test(eleven) ? gtinCheckDigit(eleven) : null;
}

/** 12 chiffres validés : 11 chiffres reçoivent leur clé, 12 doivent déjà la porter juste. */
export function normalizeUpca(value: string): string | null {
  return normalizeGtin(value, 11);
}

const complement = (pattern: string) =>
  pattern.split("").map((bit) => (bit === "1" ? "0" : "1")).join("");

function ean8Modules(digits: string): string {
  let modules = "101";
  for (let i = 0; i < 4; i++) modules += EAN_L[Number(digits[i])];
  modules += "01010";
  for (let i = 4; i < 8; i++) modules += complement(EAN_L[Number(digits[i])]!);
  return modules + "101";
}

function upcaModules(digits: string): string {
  let modules = "101";
  for (let i = 0; i < 6; i++) modules += EAN_L[Number(digits[i])];
  modules += "01010";
  for (let i = 6; i < 12; i++) modules += complement(EAN_L[Number(digits[i])]!);
  return modules + "101";
}

export const CODE39_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";

// Neuf éléments par caractère (barre, espace, barre…), 1 = élément large, trois larges par caractère.
const CODE39_PATTERNS: Record<string, string> = {
  "0": "000110100", "1": "100100001", "2": "001100001", "3": "101100000", "4": "000110001",
  "5": "100110000", "6": "001110000", "7": "000100101", "8": "100100100", "9": "001100100",
  A: "100001001", B: "001001001", C: "101001000", D: "000011001", E: "100011000",
  F: "001011000", G: "000001101", H: "100001100", I: "001001100", J: "000011100",
  K: "100000011", L: "001000011", M: "101000010", N: "000010011", O: "100010010",
  P: "001010010", Q: "000000111", R: "100000110", S: "001000110", T: "000010110",
  U: "110000001", V: "011000001", W: "111000000", X: "010010001", Y: "110010000",
  Z: "011010000", "-": "010000101", ".": "110000100", " ": "011000100", $: "010101000",
  "/": "010100010", "+": "010001010", "%": "000101010", "*": "010010100",
};

/** Caractère de contrôle Code 39 (modulo 43), ou null si un caractère est hors jeu. */
export function code39CheckChar(value: string): string | null {
  let sum = 0;
  for (const char of value) {
    const index = CODE39_CHARSET.indexOf(char);
    if (index < 0) return null;
    sum += index;
  }
  return CODE39_CHARSET[sum % 43]!;
}

/** Texte Code 39 validé en majuscules, borné à 24 caractères, clé ajoutée sur demande. */
export function normalizeCode39(value: string, checksum = false): string | null {
  const text = value.trim().toUpperCase();
  if (!text || text.length > 24) return null;
  if (text.split("").some((char) => !CODE39_CHARSET.includes(char))) return null;
  return checksum ? text + code39CheckChar(text) : text;
}

// Largeurs des 107 symboles Code 128 (barre, espace, barre, espace, barre, espace),
// chaque symbole totalise 11 modules ; table normalisée vérifiée le 2026-12-25.
const CODE128_WIDTHS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "233111",
];
const CODE128_STOP = "2331112";

/** Texte Code 128 validé : ASCII imprimable sans accent, 48 caractères au plus. */
export function normalizeCode128(value: string): string | null {
  const text = value.trim();
  if (!text || text.length > 48) return null;
  if (text.split("").some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126)) return null;
  return text;
}

/**
 * Symboles Code 128 (début, données et bascules, clé modulo 103, sans l'arrêt),
 * au plus court : jeu B pour le texte, jeu C qui paque les chiffres par paires.
 * Programmation dynamique bornée, aucun choix inventé.
 */
export function code128Symbols(value: string): number[] | null {
  const text = normalizeCode128(value);
  if (!text) return null;
  const n = text.length;
  const isDigit = (i: number) => text[i]! >= "0" && text[i]! <= "9";
  // best[set][i] : suite de symboles la plus courte pour text[i..] dans ce jeu (0 = B, 1 = C).
  const best: (number[] | null)[][] = [Array(n + 1).fill(null), Array(n + 1).fill(null)];
  best[0][n] = [];
  best[1][n] = [];
  for (let i = n - 1; i >= 0; i--) {
    const pair =
      i + 1 < n && isDigit(i) && isDigit(i + 1) && best[1][i + 2]
        ? [Number(text.slice(i, i + 2)), ...best[1][i + 2]!]
        : null;
    let chosenB = [text.charCodeAt(i) - 32, ...(best[0][i + 1] ?? [])];
    if (pair) {
      const viaC = [99, ...pair];
      if (viaC.length < chosenB.length) chosenB = viaC;
    }
    best[0][i] = chosenB;
    const viaB = [100, ...chosenB];
    best[1][i] = pair && pair.length <= viaB.length ? pair : viaB;
  }
  const fromB = [104, ...best[0][0]!];
  const fromC = best[1][0] ? [105, ...best[1][0]!] : null;
  const symbols = fromC && fromC.length < fromB.length ? fromC : fromB;
  let sum = symbols[0]!;
  for (let i = 1; i < symbols.length; i++) sum += symbols[i]! * i;
  return [...symbols, sum % 103];
}

interface Bar {
  x: number;
  width: number;
  guard?: boolean;
}

function svgFromBars(bars: Bar[], totalWidth: number, label: string, color: string): BarcodeResult {
  const height = 120;
  const barTop = 8;
  const barHeight = 78;
  const guardHeight = 90;
  const fontSize = Math.max(8, Math.min(15, (totalWidth - 8) / Math.max(1, label.length * 0.92)));
  const rects = bars
    .map(
      (bar) =>
        `<rect x="${bar.x}" y="${barTop}" width="${bar.width}" height="${bar.guard ? guardHeight : barHeight}" fill="${color}"/>`,
    )
    .join("");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${escapeXml(label)}">` +
    `<rect width="${totalWidth}" height="${height}" fill="#ffffff"/>${rects}` +
    `<text x="${totalWidth / 2}" y="112" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize.toFixed(1)}" letter-spacing="1" fill="${color}">${escapeXml(label)}</text></svg>`;
  return { svg, text: label, width: totalWidth, height };
}

function barsFromModules(modules: string, quiet: number, centerStart: number): Bar[] {
  const bars: Bar[] = [];
  let run = 0;
  for (let i = 0; i <= modules.length; i++) {
    if (modules[i] === "1") {
      run++;
    } else if (run > 0) {
      const start = i - run;
      const guard = start < 3 || (start >= centerStart && start < centerStart + 5) || start >= modules.length - 3;
      bars.push({ x: quiet + start, width: run, guard });
      run = 0;
    }
  }
  return bars;
}

/**
 * SVG du code-barres demandé, ou null si la valeur est invalide pour le format.
 * EAN-13, EAN-8 et UPC-A : chiffres sans la clé (calculée) ou avec une clé juste.
 * Code 39 : lettres, chiffres et -. $/+% , 24 caractères au plus.
 * Code 128 : ASCII imprimable sans accent, 48 caractères au plus, chiffres paqués par paires.
 */
export function barcodeSvg(
  kind: BarcodeKind,
  value: string,
  options: { color?: string; checksum?: boolean } = {},
): BarcodeResult | null {
  const color = ink(options.color);
  if (kind === "ean13" || kind === "ean8" || kind === "upca") {
    const digits =
      kind === "ean13" ? normalizeEan13(value) : kind === "ean8" ? normalizeEan8(value) : normalizeUpca(value);
    if (!digits) return null;
    const modules = kind === "ean13" ? ean13Modules(digits) : kind === "ean8" ? ean8Modules(digits) : upcaModules(digits);
    const quiet = kind === "ean8" ? 7 : kind === "upca" ? 9 : 11;
    const centerStart = kind === "ean8" ? 31 : 45;
    return svgFromBars(barsFromModules(modules, quiet, centerStart), modules.length + quiet * 2, digits, color);
  }
  if (kind === "code128") {
    const symbols = code128Symbols(value);
    const text = normalizeCode128(value);
    if (!symbols || !text) return null;
    const quiet = 10;
    const bars: Bar[] = [];
    let x = quiet;
    for (const widths of [...symbols.map((symbol) => CODE128_WIDTHS[symbol]!), CODE128_STOP]) {
      for (let i = 0; i < widths.length; i++) {
        const width = Number(widths[i]);
        if (i % 2 === 0) bars.push({ x, width });
        x += width;
      }
    }
    return svgFromBars(bars, x + quiet, text, color);
  }
  const text = normalizeCode39(value, options.checksum);
  if (!text) return null;
  const narrow = 2;
  const wide = 5;
  const quiet = 20;
  const bars: Bar[] = [];
  let x = quiet;
  for (const char of `*${text}*`) {
    const pattern = CODE39_PATTERNS[char]!;
    for (let i = 0; i < 9; i++) {
      const width = pattern[i] === "1" ? wide : narrow;
      if (i % 2 === 0) bars.push({ x, width });
      x += width;
    }
    x += narrow;
  }
  return svgFromBars(bars, x - narrow + quiet, text, color);
}
