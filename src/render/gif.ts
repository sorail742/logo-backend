import type { DesignDoc, ElementAnimation } from './design-doc';

const LOOPING_KINDS = ['spin', 'pulse', 'float', 'wiggle', 'bounce'];
const isLoopingAnimation = (kind: ElementAnimation['kind']) => LOOPING_KINDS.includes(kind);

// Export GIF animé de la page composée, façon Canva et inclus sans mur payant :
// les animations d'éléments existantes (entrées et boucles d'autocollants) sont
// jouées image par image, puis encodées en vrai GIF89a par le code ci-dessous
// (palette médiane 256 couleurs, compression LZW, boucle infinie). Aucune
// dépendance, aucun binaire. Même logique côté navigateur (lib/studio/gif.ts).

/** Bornes pensées WhatsApp : côté le plus long, images par seconde, total. */
export const GIF_MAX_SIDE = 720;
export const GIF_FPS = 10;
export const GIF_MAX_FRAMES = 60;

export interface GifPlan {
  /** Images par page (réduit si beaucoup de pages, jamais sous 5). */
  framesPerPage: number;
  /** Délai d'une image en centièmes de seconde (unité GIF). */
  delayCs: number;
  totalFrames: number;
}

/** Plan borné : durée par page demandée, total plafonné à GIF_MAX_FRAMES. */
export function planGif(pageCount: number, secondsPerPage: number): GifPlan {
  const pages = Math.max(1, Math.min(30, Math.floor(pageCount) || 1));
  const seconds = Math.min(4, Math.max(0.5, secondsPerPage || 2));
  const wanted = Math.round(seconds * GIF_FPS);
  const framesPerPage = Math.max(2, Math.min(wanted, Math.floor(GIF_MAX_FRAMES / pages)));
  const delayCs = Math.max(2, Math.round((seconds * 100) / framesPerPage));
  return { framesPerPage, delayCs, totalFrames: framesPerPage * pages };
}

/** Vrai si au moins un élément visible des pages choisies est animé. */
export function hasPageAnimation(doc: DesignDoc, pages: number[]): boolean {
  return pages.some((i) => doc.pages[i]?.elements.some((el) => !el.hidden && el.animation));
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export interface AnimationFrame {
  /** Multiplicateur d'opacité de l'élément, de 0 à 1. */
  opacity: number;
  /** Transformation SVG autour du centre de l'élément (sans le centre). */
  transform: string;
}

const r = (value: number) => Math.round(value * 1000) / 1000;

/**
 * État d'une animation d'élément à l'instant t (ms depuis le début de la
 * page), fidèle aux keyframes CSS du canevas et de la présentation :
 * entrées jouées une fois puis tenues, boucles en aller-retour.
 */
export function animationFrame(
  animation: ElementAnimation,
  tMs: number,
  width: number,
  height: number,
): AnimationFrame {
  const duration = Math.min(10_000, Math.max(100, animation.durationMs ?? 900));
  const loop = isLoopingAnimation(animation.kind);
  let progress: number;
  if (loop) {
    const cycle = (Math.max(0, tMs) % (duration * 2)) / duration;
    progress = easeInOut(cycle <= 1 ? cycle : 2 - cycle);
  } else {
    progress = easeOut(Math.min(1, Math.max(0, tMs) / duration));
  }
  const p = progress;
  switch (animation.kind) {
    case 'fade':
      return { opacity: p, transform: '' };
    case 'rise':
      return { opacity: p, transform: `translate(0 ${r((1 - p) * 0.08 * height)})` };
    case 'zoom':
      return { opacity: p, transform: `scale(${r(0.82 + 0.18 * p)})` };
    case 'spin':
      return { opacity: 1, transform: `rotate(${r(-7 + 14 * p)})` };
    case 'pulse':
      return { opacity: 1, transform: `scale(${r(1 + 0.07 * p)})` };
    case 'float':
      return { opacity: 1, transform: `translate(0 ${r((0.025 - 0.05 * p) * height)})` };
    case 'wiggle':
      return { opacity: 1, transform: `rotate(${r(-5 + 10 * p)})` };
    case 'bounce':
      return {
        opacity: 1,
        transform: `translate(0 ${r((0.03 - 0.07 * p) * height)}) scale(${r(0.97 + 0.06 * p)})`,
      };
  }
}

/** Avancement 0 à 1 d'une transition à l'instant t de la page entrante. */
export function transitionProgress(
  transition: { durationSec: number },
  tMs: number,
  pageSeconds: number,
): number {
  const duration = Math.min(2, Math.max(0.2, transition.durationSec || 0.6), Math.max(0.1, pageSeconds * 0.9));
  return Math.min(1, Math.max(0, tMs / (duration * 1000)));
}

/**
 * Compose la page entrante sur la sortante pendant une transition : fondu,
 * glissement poussé, zoom fondu ou balayage à bord doux. Même logique côté
 * navigateur (lib/studio/gif.ts), pour un GIF identique des deux côtés.
 */
export function blendTransition(
  previous: RgbaFrame,
  current: RgbaFrame,
  kind: "fade" | "slide" | "zoom" | "wipe",
  progress: number,
): RgbaFrame {
  const { width, height } = current;
  if (previous.width !== width || previous.height !== height || progress >= 1) return current;
  if (progress <= 0) return { data: new Uint8Array(previous.data), width, height };
  const p = easeInOut(progress);
  const data = new Uint8Array(width * height * 4);
  const edge = Math.round((1 - p) * width);
  const feather = Math.max(1, width * 0.03);
  const scale = 1.08 - 0.08 * p;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      let source = at;
      let alpha = p;
      if (kind === "slide") {
        if (x < edge) {
          source = (y * width + Math.min(width - 1, x + Math.round(p * width))) * 4;
          alpha = 0;
        } else {
          source = (y * width + (x - edge)) * 4;
          alpha = 1;
        }
      } else if (kind === "wipe") {
        alpha = Math.min(1, Math.max(0, (p * width - x) / feather + 0.5));
      } else if (kind === "zoom") {
        const sx = Math.round(width / 2 + (x - width / 2) / scale);
        const sy = Math.round(height / 2 + (y - height / 2) / scale);
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) alpha = 0;
        else source = (sy * width + sx) * 4;
      }
      for (let c = 0; c < 4; c++) {
        data[at + c] = Math.round(current.data[source + c]! * alpha + previous.data[at + c]! * (1 - alpha));
      }
    }
  }
  return { data, width, height };
}

// ─── Encodeur GIF89a ───

export interface RgbaFrame {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

type Rgb = [number, number, number];

/** Palette globale par coupe médiane sur un échantillon de toutes les images. */
function medianCutPalette(frames: RgbaFrame[], maxColors: number): Rgb[] {
  const samples: Rgb[] = [];
  const totalPixels = frames.reduce((sum, f) => sum + f.width * f.height, 0);
  const step = Math.max(1, Math.floor(totalPixels / 60_000));
  let seen = 0;
  for (const frame of frames) {
    for (let i = 0; i < frame.data.length; i += 4) {
      if (frame.data[i + 3]! < 128) continue;
      if (seen++ % step === 0)
        samples.push([frame.data[i]!, frame.data[i + 1]!, frame.data[i + 2]!]);
    }
  }
  if (!samples.length) return [[255, 255, 255]];
  interface Box {
    colors: Rgb[];
    range: number;
    channel: number;
  }
  const makeBox = (colors: Rgb[]): Box => {
    let range = -1;
    let channel = 0;
    for (let c = 0; c < 3; c++) {
      let min = 255;
      let max = 0;
      for (const color of colors) {
        if (color[c]! < min) min = color[c]!;
        if (color[c]! > max) max = color[c]!;
      }
      if (max - min > range) {
        range = max - min;
        channel = c;
      }
    }
    return { colors, range, channel };
  };
  const boxes: Box[] = [makeBox(samples)];
  while (boxes.length < maxColors) {
    let pick = -1;
    let best = 0;
    boxes.forEach((box, i) => {
      const score = box.range * Math.sqrt(box.colors.length);
      if (box.colors.length > 1 && score > best) {
        best = score;
        pick = i;
      }
    });
    if (pick < 0) break;
    const box = boxes.splice(pick, 1)[0]!;
    const sorted = [...box.colors].sort((a, b) => a[box.channel]! - b[box.channel]!);
    const mid = Math.floor(sorted.length / 2);
    boxes.push(makeBox(sorted.slice(0, mid)), makeBox(sorted.slice(mid)));
  }
  return boxes.map((box) => {
    const sum: Rgb = [0, 0, 0];
    for (const color of box.colors) {
      sum[0] += color[0];
      sum[1] += color[1];
      sum[2] += color[2];
    }
    const count = Math.max(1, box.colors.length);
    return [Math.round(sum[0] / count), Math.round(sum[1] / count), Math.round(sum[2] / count)];
  });
}

/** Compression LZW GIF (codes croissants, dictionnaire réinitialisé à 4096). */
function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const out: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;
  const emit = (code: number, size: number) => {
    bitBuffer |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };
  let dictionary = new Map<number, number>();
  let nextCode = eoi + 1;
  let codeSize = minCodeSize + 1;
  const reset = () => {
    dictionary = new Map();
    nextCode = eoi + 1;
    codeSize = minCodeSize + 1;
  };
  emit(clear, codeSize);
  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i++) {
    const key = (prefix << 8) | indices[i]!;
    const known = dictionary.get(key);
    if (known !== undefined) {
      prefix = known;
      continue;
    }
    emit(prefix, codeSize);
    if (nextCode < 4096) {
      dictionary.set(key, nextCode++);
      if (nextCode > 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clear, codeSize);
      reset();
    }
    prefix = indices[i]!;
  }
  emit(prefix, codeSize);
  emit(eoi, codeSize);
  if (bitCount > 0) out.push(bitBuffer & 0xff);
  return out;
}

/**
 * Encode des images RGBA de même taille en GIF89a animé en boucle.
 * L'indice 0 est réservé à la transparence quand une image en contient.
 */
export function encodeGif(frames: RgbaFrame[], delayCs: number): Uint8Array {
  if (!frames.length) throw new Error('Aucune image à encoder en GIF');
  const { width, height } = frames[0]!;
  if (width < 1 || height < 1 || width > 4096 || height > 4096) {
    throw new Error('Taille GIF hors limites');
  }
  const hasTransparency = frames.some((frame) => {
    for (let i = 3; i < frame.data.length; i += 4) if (frame.data[i]! < 128) return true;
    return false;
  });
  const palette = medianCutPalette(frames, hasTransparency ? 255 : 256);
  const offset = hasTransparency ? 1 : 0;
  const tableSize = 256;
  const bytes: number[] = [];
  const push16 = (value: number) => bytes.push(value & 0xff, (value >> 8) & 0xff);
  for (const ch of 'GIF89a') bytes.push(ch.charCodeAt(0));
  push16(width);
  push16(height);
  bytes.push(0xf7, 0, 0); // table globale 256 couleurs, fond 0, ratio 0
  for (let i = 0; i < tableSize; i++) {
    const color = i < offset ? [0, 0, 0] : (palette[i - offset] ?? [0, 0, 0]);
    bytes.push(color[0]!, color[1]!, color[2]!);
  }
  // Boucle infinie NETSCAPE2.0.
  bytes.push(0x21, 0xff, 11);
  for (const ch of 'NETSCAPE2.0') bytes.push(ch.charCodeAt(0));
  bytes.push(3, 1, 0, 0, 0);

  const cache = new Map<number, number>();
  const nearest = (red: number, green: number, blue: number): number => {
    const key = (red << 16) | (green << 8) | blue;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0;
    let bestDistance = Infinity;
    palette.forEach((color, i) => {
      const dr = red - color[0];
      const dg = green - color[1];
      const db = blue - color[2];
      const distance = dr * dr * 3 + dg * dg * 4 + db * db * 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    });
    const index = best + offset;
    if (cache.size < 200_000) cache.set(key, index);
    return index;
  };

  for (const frame of frames) {
    const indices = new Uint8Array(width * height);
    for (let px = 0, i = 0; px < indices.length; px++, i += 4) {
      indices[px] =
        hasTransparency && frame.data[i + 3]! < 128
          ? 0
          : nearest(frame.data[i]!, frame.data[i + 1]!, frame.data[i + 2]!);
    }
    // Contrôle graphique : délai, restauration au fond (transparence propre).
    bytes.push(0x21, 0xf9, 4, hasTransparency ? 0x09 : 0x08);
    push16(Math.max(2, Math.min(65_535, Math.round(delayCs))));
    bytes.push(0, 0);
    bytes.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    bytes.push(0); // pas de table locale, pas d'entrelacement
    const compressed = lzwEncode(indices, 8);
    bytes.push(8);
    for (let i = 0; i < compressed.length; i += 255) {
      const block = compressed.slice(i, i + 255);
      bytes.push(block.length, ...block);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return new Uint8Array(bytes);
}
