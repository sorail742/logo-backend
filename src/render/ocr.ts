// Extraction de texte d'une image (OCR) façon Canva, incluse sans mur
// payant : la reconnaissance est celle du navigateur de l'utilisateur
// (Shape Detection API, TextDetector) quand l'appareil la propose, dite en
// clair dans le panneau. Aucune clé, aucun envoi par Marka. Les blocs lus
// deviennent des textes ordinaires posés à leur place sur l'image,
// corrigeables au clavier et annulables en une étape. Rien n'est inventé :
// un bloc vide, hors image ou en double est écarté, jamais complété.
// Même module côté front (src/lib/studio/ocr.ts), bornes identiques des deux
// côtés ; les textes produits voyagent dans le contrat document existant.

export const MAX_OCR_BLOCKS = 60;
export const MAX_OCR_BLOCK_CHARS = 500;
export const MAX_OCR_TOTAL_CHARS = 6000;

/** Bloc de texte lu, en fractions de l'image naturelle (0 à 1). */
export interface OcrBlock {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Forme brute renvoyée par le détecteur du navigateur. */
export interface RawOcrBlock {
  rawValue?: unknown;
  boundingBox?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null;
}

/** Nettoie un texte lu : espaces resserrés, borne respectée, rien d'inventé. */
export function cleanOcrText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_OCR_BLOCK_CHARS);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function overlapRatio(a: OcrBlock, b: OcrBlock): number {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = x * y;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Normalise les blocs bruts du détecteur : coordonnées ramenées en fractions
 * de l'image naturelle, blocs vides ou hors image écartés, doublons retirés,
 * ordre de lecture (lignes de haut en bas, puis de gauche à droite), bornes
 * de nombre et de caractères appliquées.
 */
export function normalizeOcrBlocks(raw: RawOcrBlock[], naturalWidth: number, naturalHeight: number): OcrBlock[] {
  if (!Array.isArray(raw) || !(naturalWidth > 0) || !(naturalHeight > 0)) return [];
  const blocks: OcrBlock[] = [];
  for (const item of raw) {
    const text = cleanOcrText(item?.rawValue);
    const box = item?.boundingBox;
    if (!text || !box) continue;
    const bx = finite(box.x);
    const by = finite(box.y);
    const bw = finite(box.width);
    const bh = finite(box.height);
    if (bx === null || by === null || bw === null || bh === null || bw <= 0 || bh <= 0) continue;
    const x = Math.min(1, Math.max(0, bx / naturalWidth));
    const y = Math.min(1, Math.max(0, by / naturalHeight));
    const width = Math.min(1 - x, bw / naturalWidth);
    const height = Math.min(1 - y, bh / naturalHeight);
    if (width <= 0.001 || height <= 0.001) continue;
    const block = { text, x, y, width, height };
    if (blocks.some((kept) => kept.text === text && overlapRatio(kept, block) > 0.5)) continue;
    blocks.push(block);
  }
  // Ordre de lecture : regrouper en lignes proches, puis trier chaque ligne.
  const byY = [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: OcrBlock[][] = [];
  for (const block of byY) {
    const line = lines.find((candidate) => {
      const first = candidate[0];
      return Math.abs(first.y - block.y) < 0.5 * Math.min(first.height, block.height);
    });
    if (line) line.push(block);
    else lines.push([block]);
  }
  const ordered = lines.flatMap((line) => line.sort((a, b) => a.x - b.x));
  const kept: OcrBlock[] = [];
  let total = 0;
  for (const block of ordered) {
    if (kept.length >= MAX_OCR_BLOCKS) break;
    if (total + block.text.length > MAX_OCR_TOTAL_CHARS) break;
    total += block.text.length;
    kept.push(block);
  }
  return kept;
}

/** Cadre de l'image posée sur la page, tel que le document le décrit. */
export interface OcrImageFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  fit: "cover" | "contain";
  naturalWidth: number;
  naturalHeight: number;
  focusX?: number;
  focusY?: number;
  crop?: { x: number; y: number; width: number; height: number } | null;
}

/** Texte à poser sur la page, en px de document. */
export interface OcrPlacement {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  rotation: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Pose chaque bloc lu à sa place sur l'image affichée : recadrage, cadrage
 * cover ou contain et point de cadrage respectés, bloc hors de la zone
 * visible écarté, rotation de l'image suivie. Le corps de texte suit la
 * hauteur du bloc lu, borné pour rester lisible et dans le contrat serveur.
 */
export function placeOcrBlocks(blocks: OcrBlock[], frame: OcrImageFrame): OcrPlacement[] {
  if (!(frame.width > 0) || !(frame.height > 0) || !(frame.naturalWidth > 0) || !(frame.naturalHeight > 0)) return [];
  const crop = frame.crop
    ? {
        x: clamp01(frame.crop.x),
        y: clamp01(frame.crop.y),
        width: Math.min(1, Math.max(0.01, frame.crop.width)),
        height: Math.min(1, Math.max(0.01, frame.crop.height)),
      }
    : { x: 0, y: 0, width: 1, height: 1 };
  const sourceWidth = frame.naturalWidth * crop.width;
  const sourceHeight = frame.naturalHeight * crop.height;
  const scale =
    frame.fit === "cover"
      ? Math.max(frame.width / sourceWidth, frame.height / sourceHeight)
      : Math.min(frame.width / sourceWidth, frame.height / sourceHeight);
  const shownWidth = sourceWidth * scale;
  const shownHeight = sourceHeight * scale;
  const focusX = frame.fit === "cover" ? clamp01(frame.focusX ?? 0.5) : 0.5;
  const focusY = frame.fit === "cover" ? clamp01(frame.focusY ?? 0.5) : 0.5;
  const offsetX = frame.x + (frame.width - shownWidth) * focusX;
  const offsetY = frame.y + (frame.height - shownHeight) * focusY;
  const rotation = frame.rotation ?? 0;
  const radians = (rotation * Math.PI) / 180;
  const centerX = frame.x + frame.width / 2;
  const centerY = frame.y + frame.height / 2;

  const placements: OcrPlacement[] = [];
  for (const block of blocks) {
    // Fractions dans la zone recadrée, découpées à la zone visible.
    const left = clamp01((block.x - crop.x) / crop.width);
    const top = clamp01((block.y - crop.y) / crop.height);
    const right = clamp01((block.x + block.width - crop.x) / crop.width);
    const bottom = clamp01((block.y + block.height - crop.y) / crop.height);
    if (right - left <= 0.001 || bottom - top <= 0.001) continue;
    const width = Math.max(10, (right - left) * shownWidth);
    const rawHeight = (bottom - top) * shownHeight;
    const fontSize = Math.min(400, Math.max(6, rawHeight * 0.82));
    const height = Math.max(rawHeight, fontSize * 1.2);
    let x = offsetX + left * shownWidth;
    let y = offsetY + top * shownHeight;
    if (rotation !== 0) {
      const cx = x + width / 2 - centerX;
      const cy = y + height / 2 - centerY;
      x = centerX + cx * Math.cos(radians) - cy * Math.sin(radians) - width / 2;
      y = centerY + cx * Math.sin(radians) + cy * Math.cos(radians) - height / 2;
    }
    placements.push({ text: block.text, x, y, width, height, fontSize, rotation });
  }
  return placements;
}

/** Pages scannées lues par import PDF, borne identique des deux côtés. */
export const MAX_OCR_PDF_PAGES = 10;

/** Élément minimal pour repérer une page scannée, sans dépendre du document. */
export interface OcrScannedElement {
  id: string;
  type: string;
  hidden?: boolean;
  width: number;
  height: number;
}

export interface OcrScannedTarget {
  pageIndex: number;
  imageId: string;
}

export interface OcrScannedPlan {
  targets: OcrScannedTarget[];
  /** Pages scannées repérées mais au delà de la borne, dites à l'utilisateur. */
  skippedPages: number;
}

/**
 * Repère les pages d'un PDF scanné : aucun texte visible déjà modifiable et
 * au moins une image visible. La plus grande image de la page est la page
 * scannée elle même ; les petites images décoratives ne sont pas lues. Une
 * page qui porte déjà du texte du PDF n'est jamais relue, pour ne pas poser
 * de doublons par dessus le texte réel. Borné à MAX_OCR_PDF_PAGES pages par
 * import, le surplus est compté et annoncé, jamais passé sous silence.
 */
export function scannedPageOcrPlan(
  pages: readonly { elements: readonly OcrScannedElement[] }[],
  maxPages: number = MAX_OCR_PDF_PAGES,
): OcrScannedPlan {
  const cap = Math.max(0, Math.min(MAX_OCR_PDF_PAGES, Math.floor(maxPages) || 0));
  const found: OcrScannedTarget[] = [];
  if (!Array.isArray(pages)) return { targets: [], skippedPages: 0 };
  pages.forEach((page, pageIndex) => {
    const elements: readonly OcrScannedElement[] = Array.isArray(page?.elements) ? page.elements : [];
    const visible: OcrScannedElement[] = elements.filter((el) => el && !el.hidden);
    if (visible.some((el) => el.type === "text")) return;
    let largest: OcrScannedElement | null = null;
    for (const el of visible) {
      if (el.type !== "image" || typeof el.id !== "string" || !el.id) continue;
      if (!(el.width > 0) || !(el.height > 0)) continue;
      if (!largest || el.width * el.height > largest.width * largest.height) largest = el;
    }
    if (largest) found.push({ pageIndex, imageId: largest.id });
  });
  return { targets: found.slice(0, cap), skippedPages: Math.max(0, found.length - cap) };
}
