import type {
  DesignDoc,
  DesignElement,
  DesignPage,
  IconElement,
  ImageElement,
  Paint,
  Shadow,
  ShapeElement,
  Stroke,
  SvgElement,
  CustomFont,
  TextElement,
  VideoElement,
  WidgetElement,
} from './design-doc';
import { connectorArrowHead, connectorGeometry } from './connector';
import {
  expandActive,
  expandBlurRadius,
  expandCoverImage,
  expandInner,
  expandMirrorTiles,
  expandVeilOpacity,
} from './expand';
import { captionLayout, listMarkerGlyph, pageCaption } from './design-doc';
import { closestWeight, CUSTOM_FONT_ASCENT, CUSTOM_FONT_DESCENT, getFont, isCustomFontId, parseCustomFont, shapeText, type TextStyle } from './fonts';
import { adjustFilter, effectsFilter, isNeutral, photoPlacement, vignetteGradient } from './photo';
import { escapeXml } from './svg';
import { animationFrame } from './gif';

// Rendu serveur d'une page du Studio (même géométrie que le front, src/lib/studio/render.ts) :
// le texte est converti en tracés à partir des lignes calculées par l'éditeur, le fichier
// s'affiche et s'imprime donc sans les polices.

const n = (value: number) => Math.round(value * 100) / 100;

// ─── Peintures, contours, ombres ───

function stops(paint: Extract<Paint, { stops: unknown }>) {
  return paint.stops
    .map((stop) => `<stop offset="${n(stop.offset)}" stop-color="${stop.color}"/>`)
    .join('');
}

export function paintValue(paint: Paint, id: string, defs: string[]) {
  switch (paint.type) {
    case 'none':
      return 'none';
    case 'solid':
      return paint.color;
    case 'linear': {
      const rad = (paint.angle * Math.PI) / 180;
      const dx = Math.cos(rad) / 2;
      const dy = Math.sin(rad) / 2;
      defs.push(
        `<linearGradient id="${id}" x1="${n(0.5 - dx)}" y1="${n(0.5 - dy)}" x2="${n(0.5 + dx)}" y2="${n(0.5 + dy)}">${stops(paint)}</linearGradient>`,
      );
      return `url(#${id})`;
    }
    case 'radial':
      defs.push(
        `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops(paint)}</radialGradient>`,
      );
      return `url(#${id})`;
    case 'pattern': {
      const body = paint.shapes
        .map((shape) => {
          const fill = shape.color ? `fill="${shape.color}"` : 'fill="none"';
          const stroke =
            shape.strokeColor && (shape.strokeWidth ?? 0) > 0
              ? ` stroke="${shape.strokeColor}" stroke-width="${n(shape.strokeWidth!)}" stroke-linejoin="round"`
              : '';
          const opacity =
            shape.opacity !== undefined && shape.opacity < 1 ? ` opacity="${n(shape.opacity)}"` : '';
          if (shape.kind === 'ellipse')
            return `<ellipse cx="${n(shape.x + shape.width / 2)}" cy="${n(shape.y + shape.height / 2)}" rx="${n(shape.width / 2)}" ry="${n(shape.height / 2)}" ${fill}${stroke}${opacity}/>`;
          if (shape.holes?.length || shape.evenOdd) {
            const outer =
              shape.kind === 'polygon' && shape.points?.length
                ? shape.points.map(([px, py]): [number, number] => [shape.x + px, shape.y + py])
                : ([
                    [shape.x, shape.y],
                    [shape.x + shape.width, shape.y],
                    [shape.x + shape.width, shape.y + shape.height],
                    [shape.x, shape.y + shape.height],
                  ] as [number, number][]);
            const sub = (pts: [number, number][]) =>
              `M${pts.map(([px, py]) => `${n(px)} ${n(py)}`).join('L')}Z`;
            const d = [
              sub(outer),
              ...(shape.holes ?? []).map((hole) =>
                sub(hole.map(([px, py]): [number, number] => [shape.x + px, shape.y + py])),
              ),
            ].join('');
            return `<path d="${d}" fill-rule="evenodd" ${fill}${stroke}${opacity}/>`;
          }
          if (shape.kind === 'polygon' && shape.points?.length)
            return `<polygon points="${shape.points.map(([px, py]) => `${n(shape.x + px)},${n(shape.y + py)}`).join(' ')}" ${fill}${stroke}${opacity}/>`;
          return `<rect x="${n(shape.x)}" y="${n(shape.y)}" width="${n(shape.width)}" height="${n(shape.height)}" ${fill}${stroke}${opacity}/>`;
        })
        .join('');
      const transform =
        paint.rotation || paint.flip || paint.skew
          ? ` patternTransform="rotate(${n(paint.rotation ?? 0)})${paint.skew ? ` matrix(1 0 ${n(paint.skew)} 1 0 0)` : ''}${paint.flip ? ' scale(1 -1)' : ''}"`
          : '';
      defs.push(
        `<pattern id="${id}" width="${n(paint.tileWidth)}" height="${n(paint.tileHeight)}" patternUnits="userSpaceOnUse"${transform}>${body}</pattern>`,
      );
      return `url(#${id})`;
    }
  }
}

function strokeAttrs(stroke: Stroke | null | undefined, extraWidth = 1) {
  if (!stroke || stroke.width <= 0) return '';
  const width = stroke.width * extraWidth;
  const dashes: Record<string, string> = {
    dashed: ` stroke-dasharray="${n(width * 3)} ${n(width * 2)}"`,
    dotted: ` stroke-dasharray="0 ${n(width * 2)}" stroke-linecap="round"`,
  };
  const dash = (stroke.dash && dashes[stroke.dash]) ?? '';
  return ` stroke="${stroke.color}" stroke-width="${n(width)}" stroke-linejoin="round"${dash}`;
}

function shadowFilter(id: string, shadow: Shadow) {
  return `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feDropShadow dx="${n(shadow.x)}" dy="${n(shadow.y)}" stdDeviation="${n(shadow.blur / 2)}" flood-color="${shadow.color}" flood-opacity="${n(shadow.opacity)}"/></filter>`;
}

// ─── Formes ───

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function blobPath(width: number, height: number, seed = 1) {
  const random = mulberry32(seed);
  const count = 7;
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2;
    const radius = 0.72 + random() * 0.28;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const fit = points.map(
    ([x, y]) =>
      [((x - minX) / (maxX - minX)) * width, ((y - minY) / (maxY - minY)) * height] as const,
  );
  let d = `M${n(fit[0][0])} ${n(fit[0][1])}`;
  for (let i = 0; i < count; i++) {
    const p0 = fit[(i - 1 + count) % count];
    const p1 = fit[i];
    const p2 = fit[(i + 1) % count];
    const p3 = fit[(i + 2) % count];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return `${d}Z`;
}

function regularPoints(width: number, height: number, count: number, inner?: number) {
  const total = inner === undefined ? count : count * 2;
  return Array.from({ length: total }, (_, i) => {
    const angle = (i / total) * Math.PI * 2 - Math.PI / 2;
    const r = inner !== undefined && i % 2 === 1 ? inner : 1;
    return `${n(width / 2 + (Math.cos(angle) * r * width) / 2)},${n(height / 2 + (Math.sin(angle) * r * height) / 2)}`;
  }).join(' ');
}

export function archPath(width: number, height: number) {
  const r = Math.min(width / 2, height);
  return `M0 ${n(height)}V${n(r)}A${n(width / 2)} ${n(r)} 0 0 1 ${n(width)} ${n(r)}V${n(height)}Z`;
}

/** Ancre SVG et abscisse du texte selon son alignement. */
function textAnchor(el: { align?: string; width: number }) {
  if (el.align === 'center') return { anchor: 'middle' as const, x: el.width / 2 };
  if (el.align === 'right') return { anchor: 'end' as const, x: el.width };
  return { anchor: 'start' as const, x: 0 };
}

const sign = (flipped?: boolean) => (flipped ? -1 : 1);


/** Volumes 3D façon Canva, inclus : ombrage dérivé de la couleur de remplissage, même géométrie serveur. */
const VOLUME_SHAPES = ["cube", "sphere", "cylinder", "cone", "pyramid", "torus"] as const;

function shade(hex: string, toward: string, amount: number) {
  const parse = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const a = /^#[0-9a-f]{6}$/i.test(hex) ? parse(hex) : [15, 118, 110];
  const b = parse(toward);
  return `#${a.map((v, i) => Math.round(v + (b[i]! - v) * amount).toString(16).padStart(2, "0")).join("")}`;
}

function renderVolume(el: ShapeElement, pid: string, defs: string[]) {
  const { width: w, height: h } = el;
  const base = el.fill.type === "solid" ? el.fill.color : el.fill.type === "none" ? "#0f766e" : el.fill.type === "pattern" ? (el.fill.shapes.find((s) => s.color)?.color ?? "#0f766e") : (el.fill.stops[0]?.color ?? "#0f766e");
  const light = shade(base, "#ffffff", 0.38);
  const pale = shade(base, "#ffffff", 0.68);
  const dark = shade(base, "#000000", 0.34);
  const deep = shade(base, "#000000", 0.55);
  const stroke = strokeAttrs(el.stroke);
  const gid = `${pid}-3d`;
  switch (el.shape) {
    case "cube": {
      const dx = w * 0.24, dy = h * 0.24;
      return `<polygon points="0,${n(dy)} ${n(dx)},0 ${n(w)},0 ${n(w - dx)},${n(dy)}" fill="${light}"${stroke}/><polygon points="${n(w - dx)},${n(dy)} ${n(w)},0 ${n(w)},${n(h - dy)} ${n(w - dx)},${n(h)}" fill="${dark}"${stroke}/><rect y="${n(dy)}" width="${n(w - dx)}" height="${n(h - dy)}" fill="${base}"${stroke}/>`;
    }
    case "sphere": {
      defs.push(`<radialGradient id="${gid}" cx="0.34" cy="0.28" r="0.85"><stop offset="0" stop-color="${pale}"/><stop offset="0.42" stop-color="${light}"/><stop offset="0.78" stop-color="${base}"/><stop offset="1" stop-color="${deep}"/></radialGradient>`);
      return `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" fill="url(#${gid})"${stroke}/><ellipse cx="${n(w * 0.34)}" cy="${n(h * 0.26)}" rx="${n(w * 0.13)}" ry="${n(h * 0.08)}" fill="#ffffff" fill-opacity="0.55" transform="rotate(-24 ${n(w * 0.34)} ${n(h * 0.26)})"/>`;
    }
    case "cylinder": {
      const ry = h * 0.13;
      defs.push(`<linearGradient id="${gid}" x1="0" x2="1"><stop offset="0" stop-color="${deep}"/><stop offset="0.28" stop-color="${base}"/><stop offset="0.52" stop-color="${light}"/><stop offset="0.8" stop-color="${base}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`);
      return `<path d="M0 ${n(ry)}V${n(h - ry)}A${n(w / 2)} ${n(ry)} 0 0 0 ${n(w)} ${n(h - ry)}V${n(ry)}Z" fill="url(#${gid})"${stroke}/><ellipse cx="${n(w / 2)}" cy="${n(ry)}" rx="${n(w / 2)}" ry="${n(ry)}" fill="${light}"${stroke}/><ellipse cx="${n(w / 2)}" cy="${n(ry)}" rx="${n(w * 0.34)}" ry="${n(ry * 0.62)}" fill="${pale}"/>`;
    }
    case "cone": {
      const ry = h * 0.13;
      defs.push(`<linearGradient id="${gid}" x1="0" x2="1"><stop offset="0" stop-color="${dark}"/><stop offset="0.45" stop-color="${light}"/><stop offset="0.72" stop-color="${base}"/><stop offset="1" stop-color="${deep}"/></linearGradient>`);
      return `<ellipse cx="${n(w / 2)}" cy="${n(h - ry)}" rx="${n(w / 2)}" ry="${n(ry)}" fill="${dark}"${stroke}/><path d="M${n(w / 2)} 0L${n(w)} ${n(h - ry)}A${n(w / 2)} ${n(ry)} 0 0 1 0 ${n(h - ry)}Z" fill="url(#${gid})"${stroke}/>`;
    }
    case "pyramid": {
      const apex = w * 0.56;
      return `<polygon points="${n(apex)},0 ${n(w)},${n(h)} ${n(w * 0.42)},${n(h)}" fill="${dark}"${stroke}/><polygon points="${n(apex)},0 ${n(w * 0.42)},${n(h)} 0,${n(h)}" fill="${light}"${stroke}/><polygon points="0,${n(h)} ${n(w * 0.42)},${n(h)} ${n(w)},${n(h)}" fill="${base}"/>`;
    }
    case "torus": {
      defs.push(`<linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${pale}"/><stop offset="0.35" stop-color="${base}"/><stop offset="0.72" stop-color="${dark}"/><stop offset="1" stop-color="${light}"/></linearGradient>`);
      const outer = `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 0 ${n(h / 2)}Z`;
      const inner = `M${n(w * 0.3)} ${n(h / 2)}A${n(w * 0.2)} ${n(h * 0.2)} 0 1 1 ${n(w * 0.7)} ${n(h / 2)}A${n(w * 0.2)} ${n(h * 0.2)} 0 1 1 ${n(w * 0.3)} ${n(h / 2)}Z`;
      return `<path d="${outer} ${inner}" fill-rule="evenodd" fill="url(#${gid})"${stroke}/><path d="M${n(w * 0.16)} ${n(h * 0.3)}A${n(w * 0.42)} ${n(h * 0.42)} 0 0 1 ${n(w * 0.52)} ${n(h * 0.1)}" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="${n(Math.min(w, h) * 0.045)}" stroke-linecap="round"/>`;
    }
    default:
      return "";
  }
}

function renderShape(el: ShapeElement, pid: string, defs: string[]) {
  if ((VOLUME_SHAPES as readonly string[]).includes(el.shape)) return renderVolume(el, pid, defs);
  const { width: w, height: h } = el;
  const fillId = `${pid}-f`;
  const paint = `fill="${paintValue(el.fill, fillId, defs)}"${strokeAttrs(el.stroke)}`;
  // Tracé composé importé, miroir du front : contour et contre-formes en
  // un seul chemin pair-impair, le trou laisse voir ce qui est dessous.
  if (
    el.holes?.length &&
    !el.open &&
    (el.shape === 'rect' || (el.shape === 'polygon' && el.points?.length))
  ) {
    const r = el.shape === 'rect' ? Math.min(el.radius ?? 0, w / 2, h / 2) : 0;
    const outer =
      el.shape === 'rect'
        ? r > 0
          ? `M${n(r)} 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w)} ${n(r)}V${n(h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(h - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`
          : `M0 0H${n(w)}V${n(h)}H0Z`
        : `M${el.points!.map(([px, py]) => `${n(px * w)} ${n(py * h)}`).join('L')}Z`;
    const holes = el.holes
      .map((hole) => `M${hole.map(([px, py]) => `${n(px * w)} ${n(py * h)}`).join('L')}Z`)
      .join('');
    return `<path d="${outer}${holes}" fill-rule="evenodd" ${paint}/>`;
  }
  switch (el.shape) {
    case 'rect': {
      const r = Math.min(el.radius ?? 0, w / 2, h / 2);
      const radius = r > 0 ? ` rx="${n(r)}"` : '';
      return `<rect width="${n(w)}" height="${n(h)}"${radius} ${paint}/>`;
    }
    case 'ellipse':
      return `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${paint}/>`;
    case 'triangle':
      return `<polygon points="${n(w / 2)},0 ${n(w)},${n(h)} 0,${n(h)}" ${paint}/>`;
    case 'polygon': {
      // Tracé libre importé (PDF), miroir du rendu front : sommets en
      // fraction de la boîte, ouvert = trait sans fermeture.
      if (el.points && el.points.length >= 2) {
        const pts = el.points.map(([px, py]) => `${n(px * w)},${n(py * h)}`).join(' ');
        return el.open
          ? `<polyline points="${pts}" ${paint}/>`
          : `<polygon points="${pts}"${el.evenOdd ? ' fill-rule="evenodd"' : ''} ${paint}/>`;
      }
      return `<polygon points="${regularPoints(w, h, Math.max(3, el.sides ?? 6))}" ${paint}/>`;
    }
    case 'star':
      return `<polygon points="${regularPoints(w, h, Math.max(3, el.sides ?? 5), el.innerRatio ?? 0.5)}" ${paint}/>`;
    case 'blob':
      return `<path d="${blobPath(w, h, el.seed)}" ${paint}/>`;
    case 'arch':
      return `<path d="${archPath(w, h)}" ${paint}/>`;
    case 'connector': {
      // Repli sans éléments reliés connus, miroir du front : diagonale de la
      // boîte stockée. Le vrai trait attaché est dessiné en coordonnées de
      // page par renderElement.
      const color = el.stroke?.color ?? (el.fill.type === 'solid' ? el.fill.color : '#111827');
      const width = el.stroke?.width ?? 5;
      const dash = strokeAttrs({ color, width, dash: el.stroke?.dash ?? 'solid' });
      return `<line x1="0" y1="${n(h)}" x2="${n(w)}" y2="0"${dash} stroke-linecap="round"/>`;
    }
    case 'line':
    case 'arrow': {
      const color = el.stroke?.color ?? (el.fill.type === 'solid' ? el.fill.color : '#111827');
      const width = el.stroke?.width ?? Math.max(2, h / 4);
      const dash = strokeAttrs({ color, width, dash: el.stroke?.dash ?? 'solid' });
      const head = el.shape === 'arrow' ? Math.min(w / 3, width * 4) : 0;
      const line = `<line x1="0" y1="${n(h / 2)}" x2="${n(w - head * 0.8)}" y2="${n(h / 2)}"${dash} stroke-linecap="round"/>`;
      if (!head) return line;
      return `${line}<polygon points="${n(w - head)},${n(h / 2 - head / 2)} ${n(w)},${n(h / 2)} ${n(w - head)},${n(h / 2 + head / 2)}" fill="${color}"/>`;
    }
    default:
      return '';
  }
}

// ─── Texte en tracés ───

export function displayText(el: Pick<TextElement, 'text' | 'uppercase'>) {
  return el.uppercase ? el.text.toLocaleUpperCase('fr') : el.text;
}

/** Valeurs du texte dynamique ({{page}}, {{pages}}, {{date}}, {{projet}}) au rendu. */
export interface DynamicTextContext {
  /** Numéro de la page rendue, à partir de 1. */
  page?: number;
  /** Nombre total de pages du document. */
  pages?: number;
  /** Nom du projet (nom retenu, sinon titre de travail). */
  projectName?: string;
  /** Date du rendu (défaut : aujourd'hui). */
  date?: Date;
  /** Polices importées du document, pour les textes « custom:<id> ». */
  fonts?: CustomFont[];
}

const pad2 = (value: number) => String(value).padStart(2, '0');

/** Date au format français jj/mm/aaaa, identique côté front. */
export function formatDynamicDate(date: Date) {
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

/**
 * Substitue les jetons du texte dynamique. Un jeton sans valeur connue
 * (projet non transmis) est laissé tel quel plutôt qu'effacé en silence.
 */
export function substituteDynamicText(text: string, ctx: DynamicTextContext = {}) {
  if (!text.includes('{{')) return text;
  const date = formatDynamicDate(ctx.date ?? new Date());
  return text.replace(/\{\{\s*(page|pages|date|projet|project)\s*\}\}/gi, (token, key: string) => {
    switch (key.toLowerCase()) {
      case 'page':
        return ctx.page === undefined ? token : String(ctx.page);
      case 'pages':
        return ctx.pages === undefined ? token : String(ctx.pages);
      case 'date':
        return date;
      default:
        return ctx.projectName?.trim() ? ctx.projectName.trim() : token;
    }
  });
}

export function lineMetrics(el: Pick<TextElement, 'fontId' | 'fontSize' | 'lineHeight'>) {
  const font = isCustomFontId(el.fontId)
    ? { ascent: CUSTOM_FONT_ASCENT, descent: CUSTOM_FONT_DESCENT }
    : getFont(el.fontId);
  const box = el.fontSize * el.lineHeight;
  const baseline =
    (box - (font.ascent + font.descent) * el.fontSize) / 2 + font.ascent * el.fontSize;
  return { box, baseline };
}

export function curveGeometry(el: TextElement) {
  const bend = Math.max(-100, Math.min(100, el.curve ?? 0)) / 100;
  const theta = Math.max(0.0001, Math.abs(bend) * Math.PI);
  const radius = el.width / (2 * Math.sin(theta / 2));
  const sagitta = radius * (1 - Math.cos(theta / 2));
  return { bend, theta, radius, sagitta };
}

function textStyle(el: TextElement, ctx: DynamicTextContext = {}): TextStyle {
  const custom = isCustomFontId(el.fontId)
    ? ctx.fonts?.find((font) => font.id === el.fontId.slice(7))
    : undefined;
  return {
    fontId: el.fontId,
    customFont: custom ? (parseCustomFont(custom.src)?.font ?? undefined) : undefined,
    weight: closestWeight(el.fontId, el.fontWeight),
    size: el.fontSize,
    letterSpacing: el.letterSpacing * el.fontSize,
  };
}

/**
 * Texte en courbe : chaque retour à la ligne, avec les blancs qui l'entourent, devient une espace
 * (découpage linéaire, sans expression régulière à retour arrière).
 */
export function singleLine(text: string) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  return parts
    .map((part, i) => {
      const start = i > 0 ? part.trimStart() : part;
      return i < last ? start.trimEnd() : start;
    })
    .filter((part, i) => part !== '' || i === 0 || i === last)
    .join(' ');
}

/** Lignes du texte : celles de l'éditeur, sinon un retour à la ligne à la largeur de la boîte. */
export function textLines(el: TextElement, ctx: DynamicTextContext = {}) {
  if (el.lines?.length) return el.lines.map((line) => substituteDynamicText(line, ctx));
  const text = substituteDynamicText(displayText(el), ctx);
  if (el.curve) return [singleLine(text)];
  const style = textStyle(el, ctx);
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && shapeText(candidate, style).width > el.width) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

function renderText(el: TextElement, pid: string, defs: string[], ctx: DynamicTextContext = {}) {
  const style = textStyle(el, ctx);
  const fill = paintValue(el.fill, `${pid}-f`, defs);
  const stroke =
    el.stroke && el.stroke.width > 0 ? `${strokeAttrs(el.stroke, 2)} paint-order="stroke"` : '';
  const { box, baseline } = lineMetrics(el);
  const parts: string[] = [];
  if (el.highlight) {
    const pad = el.highlight.padding;
    parts.push(
      `<rect x="${n(-pad)}" y="${n(-pad)}" width="${n(el.width + pad * 2)}" height="${n(el.height + pad * 2)}" rx="${n(el.highlight.radius)}" fill="${el.highlight.color}"/>`,
    );
  }

  const lines = textLines(el, ctx).map((line, i) =>
    el.listMarker && line.trim() ? `${listMarkerGlyph(el.listMarker, i)}  ${line}` : line,
  );
  const contentHeight = el.curve ? box + curveGeometry(el).sagitta : lines.length * box;
  const slack = Math.max(0, el.height - contentHeight);
  const dy = el.verticalAlign === 'middle' ? slack / 2 : el.verticalAlign === 'bottom' ? slack : 0;

  const body = (paint: string) => {
    if (el.curve) {
      // Chaque glyphe est posé sur l'arc, tangent au cercle.
      const { bend, radius, sagitta } = curveGeometry(el);
      const shaped = shapeText(lines.join(' '), style);
      const cx = el.width / 2;
      const glyphs = shaped
        .glyphs()
        .filter((g) => g.d)
        .map((g) => {
          const phi = (g.x - shaped.width / 2) / radius;
          const deg = (phi * 180) / Math.PI;
          if (bend > 0) {
            const cy = baseline + radius;
            const x = cx + radius * Math.sin(phi);
            const y = cy - radius * Math.cos(phi);
            return `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(deg)})" d="${g.d}"/>`;
          }
          const cy = baseline + sagitta - radius;
          const x = cx + radius * Math.sin(phi);
          const y = cy + radius * Math.cos(phi);
          return `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(-deg)})" d="${g.d}"/>`;
        });
      return `<g fill="${paint}"${stroke}>${glyphs.join('')}</g>`;
    }
    const { anchor, x } = textAnchor(el);
    const paths = lines
      .map((line, i) => shapeText(line, style).toPath(x, i * box + baseline, anchor))
      .filter(Boolean)
      .map((d) => `<path d="${d}"/>`)
      .join('');
    return `<g fill="${paint}"${stroke}>${paths}</g>`;
  };

  // Effets écho / néon / levé / splice / glitch / 3D : mêmes copies et
  // mêmes tranches que le canevas (render.ts front), export identique.
  const fx = el.effect;
  let slices: { dx: number; y: number; height: number }[] | null = null;
  if (fx && fx.opacity > 0) {
    type Layer = { dx: number; dy: number; opacity: number; blur: number; color: string };
    const layers: Layer[] =
      fx.kind === 'echo'
        ? [3, 2, 1].map((step) => ({
            dx: fx.offset * step,
            dy: fx.offset * step,
            opacity: fx.opacity * (0.35 + step * 0.2),
            blur: fx.blur,
            color: fx.color,
          }))
        : fx.kind === 'neon'
          ? [
              { dx: 0, dy: 0, opacity: fx.opacity, blur: Math.max(fx.blur, el.fontSize * 0.12), color: fx.color },
              { dx: 0, dy: 0, opacity: fx.opacity * 0.8, blur: Math.max(fx.blur / 2, el.fontSize * 0.05), color: fx.color },
            ]
          : fx.kind === 'splice'
            ? [{ dx: 0, dy: 0, opacity: fx.opacity, blur: fx.blur, color: fx.color }]
            : fx.kind === 'glitch'
              ? [
                  { dx: -fx.offset, dy: 0, opacity: fx.opacity * 0.85, blur: fx.blur, color: fx.color },
                  {
                    dx: fx.offset,
                    dy: 0,
                    opacity: fx.opacity * 0.85,
                    blur: fx.blur,
                    color: fx.color.toLowerCase() === '#f59e0b' ? '#059669' : '#f59e0b',
                  },
                ]
              : fx.kind === 'depth'
                ? Array.from({ length: 14 }, (_, i) => 14 - i).map((step) => ({
                    dx: (fx.offset * step) / 14,
                    dy: (fx.offset * 0.72 * step) / 14,
                    opacity: fx.opacity,
                    blur: 0,
                    color: fx.color,
                  }))
                : [{ dx: 0, dy: fx.offset, opacity: fx.opacity, blur: fx.blur, color: fx.color }];
    layers.forEach((layer, i) => {
      let filter = '';
      if (layer.blur > 0) {
        defs.push(
          `<filter id="${pid}-fx${i}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${n(layer.blur / 2)}"/></filter>`,
        );
        filter = ` filter="url(#${pid}-fx${i})"`;
      }
      parts.push(
        `<g transform="translate(${n(layer.dx)} ${n(layer.dy)})" opacity="${n(Math.min(1, layer.opacity))}"${filter}>${body(layer.color)}</g>`,
      );
    });
    if (fx.kind === 'splice') {
      const cut = contentHeight * 0.52;
      slices = [
        { dx: -fx.offset * 0.55, y: -el.fontSize * 0.2, height: cut + el.fontSize * 0.2 },
        { dx: fx.offset * 0.55, y: cut, height: contentHeight - cut + el.fontSize * 0.3 },
      ];
    } else if (fx.kind === 'glitch') {
      const band = contentHeight / 6;
      slices = [0, 0.8, -0.6, 0.4, -0.9, 0].map((shift, i) => ({
        dx: fx.offset * shift,
        y: i * band - (i === 0 ? el.fontSize * 0.2 : 0),
        height: band + (i === 0 ? el.fontSize * 0.2 : 0) + (i === 5 ? el.fontSize * 0.3 : 0),
      }));
    }
  }
  if (slices) {
    slices.forEach((slice, i) => {
      defs.push(
        `<clipPath id="${pid}-slice${i}"><rect x="${n(-el.width)}" y="${n(slice.y)}" width="${n(el.width * 3)}" height="${n(slice.height)}"/></clipPath>`,
      );
      parts.push(
        `<g clip-path="url(#${pid}-slice${i})" transform="translate(${n(slice.dx)} 0)">${body(fill)}</g>`,
      );
    });
  } else {
    parts.push(body(fill));
  }
  const inner = parts.join('');
  return dy ? `<g transform="translate(0 ${n(dy)})">${inner}</g>` : inner;
}

// ─── Images, icônes, SVG ───

function imageMaskShape(el: ImageElement) {
  const { width: w, height: h } = el;
  switch (el.mask) {
    case 'circle':
      return `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}"/>`;
    case 'rounded':
      return `<rect width="${n(w)}" height="${n(h)}" rx="${n(el.radius ?? Math.min(w, h) * 0.12)}"/>`;
    case 'arch':
      return `<path d="${archPath(w, h)}"/>`;
    case 'blob':
      return `<path d="${blobPath(w, h, 7)}"/>`;
    default:
      return `<rect width="${n(w)}" height="${n(h)}"/>`;
  }
}

/** Image entière dans le repère de l'élément (recadrage compris, avant redressement). */
export function imagePlacement(el: ImageElement) {
  return photoPlacement(el).image;
}

function imageFilter(id: string, el: ImageElement) {
  const f = el.filters;
  if (!f || (f.brightness === 1 && f.contrast === 1 && f.saturation === 1 && !f.blur)) return null;
  const slope = f.brightness * f.contrast;
  const intercept = 0.5 - 0.5 * f.contrast;
  const channel = (c: string) =>
    `<feFunc${c} type="linear" slope="${n(slope)}" intercept="${n(intercept)}"/>`;
  const blur = f.blur ? `<feGaussianBlur stdDeviation="${n(f.blur)}"/>` : '';
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="${n(f.saturation)}"/><feComponentTransfer>${channel('R')}${channel('G')}${channel('B')}</feComponentTransfer>${blur}</filter>`;
}

// Maquettes façon Canva, incluses : même géométrie que le front
// (lib/studio/mockup.ts), cadres dessinés par Marka, aucune photo tierce.

interface MockupInner {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

/** Zone où l'image est posée (écran ou surface d'impression), en px d'élément. */
function mockupInner(kind: NonNullable<ImageElement['mockup']>['kind'], w: number, h: number): MockupInner {
  switch (kind) {
    case "phone":
      return { x: w * 0.07, y: h * 0.035, width: w * 0.86, height: h * 0.93, radius: w * 0.09 };
    case "laptop":
      return { x: w * 0.115, y: h * 0.05, width: w * 0.77, height: h * 0.72, radius: w * 0.012 };
    case "tshirt":
      return { x: w * 0.3, y: h * 0.3, width: w * 0.4, height: h * 0.42, radius: w * 0.02 };
    case "mug":
      return { x: w * 0.17, y: h * 0.26, width: w * 0.44, height: h * 0.5, radius: w * 0.03 };
    case "poster":
      return { x: w * 0.1, y: h * 0.075, width: w * 0.8, height: h * 0.85, radius: 0 };
    case "card":
      return { x: w * 0.06, y: h * 0.09, width: w * 0.88, height: h * 0.82, radius: w * 0.02 };
    case "cap":
      return { x: w * 0.32, y: h * 0.3, width: w * 0.36, height: h * 0.32, radius: w * 0.02 };
    case "tote":
      return { x: w * 0.25, y: h * 0.4, width: w * 0.5, height: h * 0.4, radius: w * 0.015 };
    case "sign":
      return { x: w * 0.06, y: h * 0.1, width: w * 0.88, height: h * 0.56, radius: w * 0.01 };
    case "bottle":
      return { x: w * 0.25, y: h * 0.4, width: w * 0.5, height: h * 0.34, radius: w * 0.03 };
    case "hoodie":
      return { x: w * 0.32, y: h * 0.34, width: w * 0.36, height: h * 0.3, radius: w * 0.02 };
    case "apron":
      return { x: w * 0.3, y: h * 0.36, width: w * 0.4, height: h * 0.34, radius: w * 0.02 };
    case "box":
      return { x: w * 0.18, y: h * 0.38, width: w * 0.48, height: h * 0.38, radius: w * 0.01 };
    case "bag":
      return { x: w * 0.26, y: h * 0.4, width: w * 0.48, height: h * 0.36, radius: w * 0.015 };
    case "photo":
      return { x: w * 0.28, y: h * 0.28, width: w * 0.44, height: h * 0.44, radius: 0 };
  }
}

const outline = `stroke="rgba(10,30,22,0.16)" stroke-width="1.5"`;

/**
 * Cadre dessiné autour de l'image : `behind` sous l'image (corps du produit),
 * `front` par-dessus (encoche, col, reflet). Coordonnées locales 0..w, 0..h.
 */
function mockupFrame(kind: NonNullable<ImageElement['mockup']>['kind'], w: number, h: number, color: string): { behind: string; front: string } {
  switch (kind) {
    case "phone":
      return {
        behind: `<rect width="${n(w)}" height="${n(h)}" rx="${n(w * 0.14)}" fill="${color}" ${outline}/>`,
        front:
          `<rect x="${n(w * 0.36)}" y="${n(h * 0.012)}" width="${n(w * 0.28)}" height="${n(h * 0.016)}" rx="${n(h * 0.008)}" fill="${color}"/>` +
          `<rect x="${n(w * 0.995)}" y="${n(h * 0.2)}" width="${n(w * 0.012)}" height="${n(h * 0.09)}" rx="${n(w * 0.006)}" fill="${color}"/>`,
      };
    case "laptop":
      return {
        behind:
          `<rect x="${n(w * 0.08)}" y="0" width="${n(w * 0.84)}" height="${n(h * 0.84)}" rx="${n(w * 0.03)}" fill="${color}" ${outline}/>` +
          `<path d="M ${n(w * 0.02)} ${n(h)} L ${n(w * 0.1)} ${n(h * 0.84)} L ${n(w * 0.9)} ${n(h * 0.84)} L ${n(w * 0.98)} ${n(h)} Z" fill="${color}" ${outline}/>`,
        front:
          `<circle cx="${n(w / 2)}" cy="${n(h * 0.025)}" r="${n(Math.max(2, w * 0.006))}" fill="#f59e0b"/>` +
          `<rect x="${n(w * 0.42)}" y="${n(h * 0.865)}" width="${n(w * 0.16)}" height="${n(h * 0.03)}" rx="${n(h * 0.015)}" fill="rgba(255,255,255,0.35)"/>`,
      };
    case "tshirt": {
      const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return {
        behind:
          `<path d="M ${p(0.38, 0.02)} L ${p(0.18, 0.06)} L ${p(0.02, 0.22)} L ${p(0.16, 0.34)} L ${p(0.2, 0.31)} ` +
          `L ${p(0.2, 0.98)} L ${p(0.8, 0.98)} L ${p(0.8, 0.31)} L ${p(0.84, 0.34)} L ${p(0.98, 0.22)} L ${p(0.82, 0.06)} ` +
          `L ${p(0.62, 0.02)} Q ${p(0.5, 0.13)} ${p(0.38, 0.02)} Z" fill="${color}" ${outline}/>`,
        front:
          `<path d="M ${p(0.38, 0.02)} Q ${p(0.5, 0.13)} ${p(0.62, 0.02)}" fill="none" stroke="rgba(10,30,22,0.18)" stroke-width="${n(Math.max(2, w * 0.012))}"/>` +
          `<path d="M ${p(0.2, 0.93)} L ${p(0.8, 0.93)}" stroke="rgba(10,30,22,0.1)" stroke-width="${n(Math.max(1.5, w * 0.008))}"/>`,
      };
    }
    case "mug":
      return {
        behind:
          `<ellipse cx="${n(w * 0.4)}" cy="${n(h * 0.94)}" rx="${n(w * 0.36)}" ry="${n(h * 0.045)}" fill="rgba(10,30,22,0.12)"/>` +
          `<path d="M ${n(w * 0.7)} ${n(h * 0.3)} C ${n(w * 1.02)} ${n(h * 0.3)} ${n(w * 1.02)} ${n(h * 0.68)} ${n(w * 0.7)} ${n(h * 0.68)}" fill="none" stroke="${color}" stroke-width="${n(w * 0.075)}"/>` +
          `<rect x="${n(w * 0.08)}" y="${n(h * 0.12)}" width="${n(w * 0.62)}" height="${n(h * 0.78)}" rx="${n(w * 0.05)}" fill="${color}" ${outline}/>` +
          `<ellipse cx="${n(w * 0.39)}" cy="${n(h * 0.12)}" rx="${n(w * 0.31)}" ry="${n(h * 0.035)}" fill="rgba(10,30,22,0.14)"/>`,
        front: `<rect x="${n(w * 0.12)}" y="${n(h * 0.18)}" width="${n(w * 0.035)}" height="${n(h * 0.66)}" rx="${n(w * 0.017)}" fill="rgba(255,255,255,0.45)"/>`,
      };
    case "poster":
      return {
        behind:
          `<rect width="${n(w)}" height="${n(h)}" fill="${color}" ${outline}/>` +
          `<rect x="${n(w * 0.05)}" y="${n(h * 0.037)}" width="${n(w * 0.9)}" height="${n(h * 0.926)}" fill="#fffdf7"/>`,
        front: `<polygon points="${n(w * 0.1)},${n(h * 0.925)} ${n(w * 0.55)},${n(h * 0.075)} ${n(w * 0.75)},${n(h * 0.075)} ${n(w * 0.3)},${n(h * 0.925)}" fill="rgba(255,255,255,0.1)"/>`,
      };
    case "card":
      return {
        behind: `<rect width="${n(w)}" height="${n(h)}" rx="${n(w * 0.045)}" fill="${color}" ${outline}/>`,
        front: `<rect x="${n(w * 0.02)}" y="${n(h * 0.035)}" width="${n(w * 0.96)}" height="${n(h * 0.93)}" rx="${n(w * 0.035)}" fill="none" stroke="rgba(10,30,22,0.1)" stroke-width="1.5"/>`,
      };
    case "cap":
      return {
        behind:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.93)}" rx="${n(w * 0.42)}" ry="${n(h * 0.04)}" fill="rgba(10,30,22,0.12)"/>` +
          `<path d="M ${n(w * 0.1)} ${n(h * 0.72)} Q ${n(w * 0.12)} ${n(h * 0.14)} ${n(w * 0.5)} ${n(h * 0.1)} Q ${n(w * 0.88)} ${n(h * 0.14)} ${n(w * 0.9)} ${n(h * 0.72)} Z" fill="${color}" ${outline}/>` +
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.78)}" rx="${n(w * 0.48)}" ry="${n(h * 0.13)}" fill="${color}" ${outline}/>`,
        front:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.78)}" rx="${n(w * 0.48)}" ry="${n(h * 0.13)}" fill="rgba(10,30,22,0.14)"/>` +
          `<path d="M ${n(w * 0.5)} ${n(h * 0.11)} Q ${n(w * 0.3)} ${n(h * 0.4)} ${n(w * 0.28)} ${n(h * 0.72)} M ${n(w * 0.5)} ${n(h * 0.11)} Q ${n(w * 0.7)} ${n(h * 0.4)} ${n(w * 0.72)} ${n(h * 0.72)}" fill="none" stroke="rgba(10,30,22,0.18)" stroke-width="${n(Math.max(1.5, w * 0.006))}"/>` +
          `<circle cx="${n(w * 0.5)}" cy="${n(h * 0.11)}" r="${n(Math.max(3, w * 0.022))}" fill="#f59e0b"/>`,
      };
    case "tote":
      return {
        behind:
          `<path d="M ${n(w * 0.32)} ${n(h * 0.26)} Q ${n(w * 0.32)} ${n(h * 0.02)} ${n(w * 0.5)} ${n(h * 0.02)} Q ${n(w * 0.68)} ${n(h * 0.02)} ${n(w * 0.68)} ${n(h * 0.26)}" fill="none" stroke="${color}" stroke-width="${n(w * 0.045)}"/>` +
          `<rect x="${n(w * 0.12)}" y="${n(h * 0.22)}" width="${n(w * 0.76)}" height="${n(h * 0.74)}" rx="${n(w * 0.03)}" fill="${color}" ${outline}/>`,
        front:
          `<rect x="${n(w * 0.285)}" y="${n(h * 0.22)}" width="${n(w * 0.07)}" height="${n(h * 0.11)}" fill="rgba(10,30,22,0.14)"/>` +
          `<rect x="${n(w * 0.645)}" y="${n(h * 0.22)}" width="${n(w * 0.07)}" height="${n(h * 0.11)}" fill="rgba(10,30,22,0.14)"/>` +
          `<rect x="${n(w * 0.16)}" y="${n(h * 0.26)}" width="${n(w * 0.68)}" height="${n(h * 0.66)}" rx="${n(w * 0.02)}" fill="none" stroke="rgba(10,30,22,0.12)" stroke-width="1.5" stroke-dasharray="6 5"/>`,
      };
    case "sign":
      return {
        behind:
          `<rect x="${n(w * 0.16)}" y="${n(h * 0.72)}" width="${n(w * 0.035)}" height="${n(h * 0.28)}" fill="#17352b"/>` +
          `<rect x="${n(w * 0.805)}" y="${n(h * 0.72)}" width="${n(w * 0.035)}" height="${n(h * 0.28)}" fill="#17352b"/>` +
          `<rect width="${n(w)}" height="${n(h * 0.76)}" rx="${n(w * 0.02)}" fill="${color}" ${outline}/>`,
        front:
          `<rect x="${n(w * 0.025)}" y="${n(h * 0.05)}" width="${n(w * 0.95)}" height="${n(h * 0.66)}" rx="${n(w * 0.015)}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="2"/>` +
          `<circle cx="${n(w * 0.045)}" cy="${n(h * 0.09)}" r="${n(Math.max(2.5, w * 0.008))}" fill="#f59e0b"/>` +
          `<circle cx="${n(w * 0.955)}" cy="${n(h * 0.09)}" r="${n(Math.max(2.5, w * 0.008))}" fill="#f59e0b"/>` +
          `<circle cx="${n(w * 0.045)}" cy="${n(h * 0.67)}" r="${n(Math.max(2.5, w * 0.008))}" fill="#f59e0b"/>` +
          `<circle cx="${n(w * 0.955)}" cy="${n(h * 0.67)}" r="${n(Math.max(2.5, w * 0.008))}" fill="#f59e0b"/>`,
      };
    case "bottle":
      return {
        behind:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.975)}" rx="${n(w * 0.34)}" ry="${n(h * 0.02)}" fill="rgba(10,30,22,0.12)"/>` +
          `<rect x="${n(w * 0.38)}" y="${n(h * 0.015)}" width="${n(w * 0.24)}" height="${n(h * 0.075)}" rx="${n(w * 0.04)}" fill="#17352b"/>` +
          `<path d="M ${n(w * 0.4)} ${n(h * 0.09)} L ${n(w * 0.6)} ${n(h * 0.09)} Q ${n(w * 0.84)} ${n(h * 0.16)} ${n(w * 0.84)} ${n(h * 0.3)} L ${n(w * 0.84)} ${n(h * 0.9)} Q ${n(w * 0.84)} ${n(h * 0.97)} ${n(w * 0.72)} ${n(h * 0.97)} L ${n(w * 0.28)} ${n(h * 0.97)} Q ${n(w * 0.16)} ${n(h * 0.97)} ${n(w * 0.16)} ${n(h * 0.9)} L ${n(w * 0.16)} ${n(h * 0.3)} Q ${n(w * 0.16)} ${n(h * 0.16)} ${n(w * 0.4)} ${n(h * 0.09)} Z" fill="${color}" ${outline}/>`,
        front:
          `<rect x="${n(w * 0.22)}" y="${n(h * 0.2)}" width="${n(w * 0.07)}" height="${n(h * 0.68)}" rx="${n(w * 0.035)}" fill="rgba(255,255,255,0.4)"/>` +
          `<rect x="${n(w * 0.38)}" y="${n(h * 0.04)}" width="${n(w * 0.24)}" height="${n(h * 0.012)}" fill="#f59e0b"/>`,
      };
    case "hoodie": {
      const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return {
        behind:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.985)}" rx="${n(w * 0.4)}" ry="${n(h * 0.022)}" fill="rgba(10,30,22,0.14)"/>` +
          `<path d="M ${p(0.34, 0.14)} L ${p(0.16, 0.2)} L ${p(0.05, 0.62)} L ${p(0.17, 0.66)} L ${p(0.22, 0.5)} L ${p(0.22, 0.97)} L ${p(0.78, 0.97)} L ${p(0.78, 0.5)} L ${p(0.83, 0.66)} L ${p(0.95, 0.62)} L ${p(0.84, 0.2)} L ${p(0.66, 0.14)} Q ${p(0.5, 0.24)} ${p(0.34, 0.14)} Z" fill="${color}" ${outline}/>` +
          `<path d="M ${p(0.34, 0.14)} Q ${p(0.36, 0.02)} ${p(0.5, 0.02)} Q ${p(0.64, 0.02)} ${p(0.66, 0.14)} Q ${p(0.5, 0.24)} ${p(0.34, 0.14)} Z" fill="${color}" ${outline}/>` +
          `<path d="M ${p(0.4, 0.13)} Q ${p(0.5, 0.2)} ${p(0.6, 0.13)} Q ${p(0.58, 0.07)} ${p(0.5, 0.07)} Q ${p(0.42, 0.07)} ${p(0.4, 0.13)} Z" fill="rgba(10,30,22,0.2)"/>`,
        front:
          `<path d="M ${p(0.45, 0.2)} L ${p(0.44, 0.31)} M ${p(0.55, 0.2)} L ${p(0.56, 0.31)}" stroke="rgba(10,30,22,0.35)" stroke-width="${n(Math.max(2, w * 0.01))}" stroke-linecap="round"/>` +
          `<circle cx="${n(w * 0.44)}" cy="${n(h * 0.32)}" r="${n(Math.max(2.5, w * 0.012))}" fill="#f59e0b"/>` +
          `<circle cx="${n(w * 0.56)}" cy="${n(h * 0.32)}" r="${n(Math.max(2.5, w * 0.012))}" fill="#f59e0b"/>` +
          `<path d="M ${p(0.3, 0.72)} L ${p(0.7, 0.72)} L ${p(0.76, 0.9)} L ${p(0.24, 0.9)} Z" fill="rgba(10,30,22,0.08)" stroke="rgba(10,30,22,0.16)" stroke-width="1.5"/>` +
          `<path d="M ${p(0.24, 0.92)} L ${p(0.76, 0.92)}" stroke="rgba(10,30,22,0.14)" stroke-width="${n(Math.max(2, w * 0.012))}"/>` +
          `<path d="M ${p(0.26, 0.3)} Q ${p(0.24, 0.6)} ${p(0.26, 0.95)} M ${p(0.74, 0.3)} Q ${p(0.76, 0.6)} ${p(0.74, 0.95)}" fill="none" stroke="rgba(10,30,22,0.08)" stroke-width="${n(Math.max(2, w * 0.014))}"/>`,
      };
    }
    case "apron": {
      const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return {
        behind:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.985)}" rx="${n(w * 0.38)}" ry="${n(h * 0.022)}" fill="rgba(10,30,22,0.14)"/>` +
          `<path d="M ${p(0.38, 0.16)} Q ${p(0.5, 0.0)} ${p(0.62, 0.16)}" fill="none" stroke="${color}" stroke-width="${n(w * 0.035)}"/>` +
          `<path d="M ${p(0.1, 0.34)} Q ${p(0.02, 0.44)} ${p(0.08, 0.52)} M ${p(0.9, 0.34)} Q ${p(0.98, 0.44)} ${p(0.92, 0.52)}" fill="none" stroke="${color}" stroke-width="${n(w * 0.03)}"/>` +
          `<path d="M ${p(0.34, 0.14)} L ${p(0.66, 0.14)} L ${p(0.72, 0.32)} L ${p(0.88, 0.4)} L ${p(0.84, 0.97)} L ${p(0.16, 0.97)} L ${p(0.12, 0.4)} L ${p(0.28, 0.32)} Z" fill="${color}" ${outline}/>`,
        front:
          `<path d="M ${p(0.14, 0.42)} L ${p(0.86, 0.42)}" stroke="rgba(10,30,22,0.16)" stroke-width="${n(Math.max(2, w * 0.014))}"/>` +
          `<rect x="${n(w * 0.36)}" y="${n(h * 0.76)}" width="${n(w * 0.28)}" height="${n(h * 0.15)}" rx="${n(w * 0.02)}" fill="rgba(10,30,22,0.08)" stroke="rgba(10,30,22,0.16)" stroke-width="1.5"/>` +
          `<path d="M ${p(0.5, 0.76)} L ${p(0.5, 0.91)}" stroke="rgba(10,30,22,0.14)" stroke-width="1.5"/>` +
          `<rect x="${n(w * 0.2)}" y="${n(h * 0.46)}" width="${n(w * 0.035)}" height="${n(h * 0.46)}" rx="${n(w * 0.017)}" fill="rgba(255,255,255,0.35)"/>` +
          `<path d="M ${p(0.18, 0.93)} L ${p(0.82, 0.93)}" stroke="rgba(10,30,22,0.12)" stroke-width="1.5" stroke-dasharray="6 5"/>`,
      };
    }
    case "box": {
      const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return {
        behind:
          `<ellipse cx="${n(w * 0.52)}" cy="${n(h * 0.965)}" rx="${n(w * 0.44)}" ry="${n(h * 0.035)}" fill="rgba(10,30,22,0.16)"/>` +
          `<polygon points="${p(0.08, 0.28)} ${p(0.26, 0.1)} ${p(0.92, 0.1)} ${p(0.74, 0.28)}" fill="${color}" ${outline}/>` +
          `<polygon points="${p(0.74, 0.28)} ${p(0.92, 0.1)} ${p(0.92, 0.76)} ${p(0.74, 0.94)}" fill="${color}" ${outline}/>` +
          `<polygon points="${p(0.74, 0.28)} ${p(0.92, 0.1)} ${p(0.92, 0.76)} ${p(0.74, 0.94)}" fill="rgba(10,30,22,0.2)"/>` +
          `<rect x="${n(w * 0.08)}" y="${n(h * 0.28)}" width="${n(w * 0.66)}" height="${n(h * 0.66)}" fill="${color}" ${outline}/>`,
        front:
          `<polygon points="${p(0.44, 0.1)} ${p(0.56, 0.1)} ${p(0.47, 0.28)} ${p(0.35, 0.28)}" fill="rgba(245,158,11,0.55)"/>` +
          `<path d="M ${p(0.41, 0.28)} L ${p(0.41, 0.94)}" stroke="rgba(10,30,22,0.14)" stroke-width="1.5"/>` +
          `<path d="M ${p(0.08, 0.28)} L ${p(0.74, 0.28)} M ${p(0.74, 0.28)} L ${p(0.92, 0.1)}" stroke="rgba(10,30,22,0.2)" stroke-width="2"/>` +
          `<rect x="${n(w * 0.12)}" y="${n(h * 0.32)}" width="${n(w * 0.03)}" height="${n(h * 0.56)}" rx="${n(w * 0.015)}" fill="rgba(255,255,255,0.35)"/>`,
      };
    }
    case "bag": {
      const p = (x: number, y: number) => `${n(x * w)} ${n(y * h)}`;
      return {
        behind:
          `<ellipse cx="${n(w * 0.5)}" cy="${n(h * 0.975)}" rx="${n(w * 0.38)}" ry="${n(h * 0.025)}" fill="rgba(10,30,22,0.15)"/>` +
          `<path d="M ${p(0.36, 0.2)} Q ${p(0.38, 0.02)} ${p(0.5, 0.02)} Q ${p(0.62, 0.02)} ${p(0.64, 0.2)}" fill="none" stroke="#17352b" stroke-width="${n(w * 0.028)}"/>` +
          `<polygon points="${p(0.16, 0.18)} ${p(0.84, 0.18)} ${p(0.88, 0.96)} ${p(0.12, 0.96)}" fill="${color}" ${outline}/>` +
          `<polygon points="${p(0.72, 0.18)} ${p(0.84, 0.18)} ${p(0.88, 0.96)} ${p(0.76, 0.96)}" fill="rgba(10,30,22,0.13)"/>`,
        front:
          `<polygon points="${p(0.16, 0.18)} ${p(0.84, 0.18)} ${p(0.85, 0.3)} ${p(0.15, 0.3)}" fill="rgba(10,30,22,0.1)"/>` +
          `<path d="M ${p(0.15, 0.3)} L ${p(0.85, 0.3)}" stroke="rgba(10,30,22,0.18)" stroke-width="2"/>` +
          `<circle cx="${n(w * 0.36)}" cy="${n(h * 0.24)}" r="${n(Math.max(3, w * 0.018))}" fill="#f59e0b"/>` +
          `<circle cx="${n(w * 0.64)}" cy="${n(h * 0.24)}" r="${n(Math.max(3, w * 0.018))}" fill="#f59e0b"/>` +
          `<path d="M ${p(0.24, 0.34)} Q ${p(0.22, 0.65)} ${p(0.24, 0.92)}" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="${n(Math.max(2, w * 0.02))}"/>` +
          `<path d="M ${p(0.14, 0.9)} L ${p(0.86, 0.9)}" stroke="rgba(10,30,22,0.12)" stroke-width="1.5"/>`,
      };
    }
    case "photo":
      return { behind: "", front: "" };
  }
}

/** Perspective de la maquette : même géométrie que le front (mockup.ts). */
function mockupView(
  view: NonNullable<ImageElement['mockup']>['view'],
  w: number,
  h: number,
): { transform: string | null; under: string } {
  if (!view || view === 'flat') return { transform: null, under: '' };
  const skewY = Math.min(0.08, (0.07 * h) / w);
  const skewX = Math.min(0.08, (0.07 * w) / h);
  const matrix =
    view === 'left'
      ? `matrix(0.84 ${n(skewY)} 0 0.94 0 0)`
      : view === 'right'
        ? `matrix(0.84 ${n(-skewY)} 0 0.94 0 0)`
        : `matrix(0.94 0 ${n(skewX)} 0.84 0 0)`;
  const shadowX = view === 'left' ? w * 0.54 : view === 'right' ? w * 0.46 : w * 0.5;
  const under = `<ellipse cx="${n(shadowX)}" cy="${n(h * 0.985)}" rx="${n(w * 0.4)}" ry="${n(Math.max(3, h * 0.028))}" fill="rgba(10,30,22,0.18)"/>`;
  return {
    transform: `translate(${n(w / 2)} ${n(h / 2)}) ${matrix} translate(${n(-w / 2)} ${n(-h / 2)})`,
    under,
  };
}

/**
 * Déformation de l'image dans le quadrilatère des quatre coins de la photo
 * réelle : grille bilinéaire 6 par 6, même géométrie que le front
 * (lib/studio/mockup.ts), pour les exports SVG, JPG, PDF et site publié.
 */
function photoMockupWarp(
  corners: [[number, number], [number, number], [number, number], [number, number]],
  w: number,
  h: number,
): { sourceWidth: number; sourceHeight: number; cells: { points: string; matrix: string }[] } {
  const px = corners.map(([x, y]) => [x * w, y * h] as [number, number]);
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const quadWidth = Math.max(1, (dist(px[0]!, px[1]!) + dist(px[3]!, px[2]!)) / 2);
  const quadHeight = Math.max(1, (dist(px[0]!, px[3]!) + dist(px[1]!, px[2]!)) / 2);
  const sourceWidth = 1000;
  const sourceHeight = Math.round(Math.min(4000, Math.max(100, (1000 * quadHeight) / quadWidth)));
  const at = (u: number, v: number): [number, number] => {
    const top: [number, number] = [px[0]![0] + (px[1]![0] - px[0]![0]) * u, px[0]![1] + (px[1]![1] - px[0]![1]) * u];
    const bottom: [number, number] = [px[3]![0] + (px[2]![0] - px[3]![0]) * u, px[3]![1] + (px[2]![1] - px[3]![1]) * u];
    return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v];
  };
  const steps = 6;
  const cells: { points: string; matrix: string }[] = [];
  for (let row = 0; row < steps; row++) {
    for (let col = 0; col < steps; col++) {
      const a = at(col / steps, row / steps);
      const b = at((col + 1) / steps, row / steps);
      const c = at((col + 1) / steps, (row + 1) / steps);
      const d = at(col / steps, (row + 1) / steps);
      const sw = sourceWidth / steps;
      const sh = sourceHeight / steps;
      const m00 = (b[0] - a[0]) / sw;
      const m10 = (b[1] - a[1]) / sw;
      const m01 = (d[0] - a[0]) / sh;
      const m11 = (d[1] - a[1]) / sh;
      const m = [m00, m10, m01, m11, a[0] - m00 * col * sw - m01 * row * sh, a[1] - m10 * col * sw - m11 * row * sh];
      cells.push({
        points: [a, b, c, d].map(([x, y]) => `${n(x)},${n(y)}`).join(' '),
        matrix: `matrix(${m.map((value) => Math.round(value * 10000) / 10000).join(' ')})`,
      });
    }
  }
  return { sourceWidth, sourceHeight, cells };
}

function renderImage(el: ImageElement, pid: string, defs: string[]): string {
  // Maquette : l'image remplit la zone d'impression ou l'écran du cadre
  // dessiné (masque et recadrage mis de côté, retouche conservée).
  if (el.mockup?.kind === 'photo' && el.mockup.photo) {
    const photo = el.mockup.photo;
    const warp = photoMockupWarp(photo.corners, el.width, el.height);
    const filter = el.adjust
      ? adjustFilter(`${pid}-img`, el.adjust, Math.max(el.width, el.height))
      : imageFilter(`${pid}-img`, el);
    if (filter) defs.push(filter);
    const focus = (value: number | undefined) =>
      value === undefined || (value > 0.34 && value < 0.67) ? 'Mid' : value <= 0.34 ? 'Min' : 'Max';
    const par = `x${focus(el.focusX)}Y${focus(el.focusY)} ${el.fit === 'cover' ? 'slice' : 'meet'}`;
    const cells = warp.cells
      .map((cell, index) => {
        defs.push(`<clipPath id="${pid}-warp-${index}"><polygon points="${cell.points}"/></clipPath>`);
        return `<g clip-path="url(#${pid}-warp-${index})"><image href="${el.src}" xlink:href="${el.src}" width="${warp.sourceWidth}" height="${warp.sourceHeight}" preserveAspectRatio="${par}" transform="${cell.matrix}"${filter ? ` filter="url(#${pid}-img)"` : ''}/></g>`;
      })
      .join('');
    return `<image href="${photo.src}" xlink:href="${photo.src}" width="${n(el.width)}" height="${n(el.height)}" preserveAspectRatio="xMidYMid slice"/><g opacity="${n(photo.opacity)}">${cells}</g>`;
  }
  if (el.mockup) {
    const inner = mockupInner(el.mockup.kind, el.width, el.height);
    const frame = mockupFrame(el.mockup.kind, el.width, el.height, el.mockup.color);
    defs.push(
      `<clipPath id="${pid}-clip"><rect x="${n(inner.x)}" y="${n(inner.y)}" width="${n(inner.width)}" height="${n(inner.height)}" rx="${n(inner.radius)}"/></clipPath>`,
    );
    const filter = el.adjust
      ? adjustFilter(`${pid}-img`, el.adjust, Math.max(inner.width, inner.height))
      : imageFilter(`${pid}-img`, el);
    if (filter) defs.push(filter);
    const focus = (value: number | undefined) =>
      value === undefined || (value > 0.34 && value < 0.67) ? 'Mid' : value <= 0.34 ? 'Min' : 'Max';
    const par = `x${focus(el.focusX)}Y${focus(el.focusY)} ${el.fit === 'cover' ? 'slice' : 'meet'}`;
    const image = `<image href="${el.src}" xlink:href="${el.src}" x="${n(inner.x)}" y="${n(inner.y)}" width="${n(inner.width)}" height="${n(inner.height)}" preserveAspectRatio="${par}"${filter ? ` filter="url(#${pid}-img)"` : ''}/>`;
    const body = `${frame.behind}<g clip-path="url(#${pid}-clip)"><rect x="${n(inner.x)}" y="${n(inner.y)}" width="${n(inner.width)}" height="${n(inner.height)}" fill="#fffdf7"/>${image}</g>${frame.front}`;
    const view = mockupView(el.mockup.view, el.width, el.height);
    return view.transform ? `${view.under}<g transform="${view.transform}">${body}</g>` : body;
  }
  // Cadre étendu façon Magic Expand, inclus : la photo reste entière et
  // nette au centre, le fond ajouté est prolongé depuis la photo elle même,
  // en flou doux ou en miroir, sous un léger voile crème. Rien de généré.
  // Même géométrie que le front (lib/studio/expand.ts).
  if (expandActive(el)) {
    const inner = expandInner(el);
    defs.push(`<clipPath id="${pid}-clip">${imageMaskShape(el)}</clipPath>`);
    const bgFilter = el.adjust
      ? adjustFilter(`${pid}-bg-img`, el.adjust, Math.max(el.width, el.height))
      : imageFilter(`${pid}-bg-img`, el);
    if (bgFilter) defs.push(bgFilter);
    const bgFilterAttr = bgFilter ? ` filter="url(#${pid}-bg-img)"` : '';
    let background: string;
    if (el.expand!.mode === 'mirror') {
      background = expandMirrorTiles(el, inner)
        .map((tile, index) => {
          defs.push(
            `<clipPath id="${pid}-tile-${index}"><rect x="${n(tile.region.x)}" y="${n(tile.region.y)}" width="${n(tile.region.width)}" height="${n(tile.region.height)}"/></clipPath>`,
          );
          return `<g clip-path="url(#${pid}-tile-${index})"><image href="${el.src}" xlink:href="${el.src}" x="${n(tile.image.x)}" y="${n(tile.image.y)}" width="${n(tile.image.width)}" height="${n(tile.image.height)}" preserveAspectRatio="none"${bgFilterAttr}/></g>`;
        })
        .join('');
    } else {
      const cover = expandCoverImage(el, { x: 0, y: 0, width: el.width, height: el.height }, 1.25);
      defs.push(
        `<filter id="${pid}-bg-blur" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${n(expandBlurRadius(el))}"/></filter>`,
      );
      background = `<g filter="url(#${pid}-bg-blur)"><image href="${el.src}" xlink:href="${el.src}" x="${n(cover.x)}" y="${n(cover.y)}" width="${n(cover.width)}" height="${n(cover.height)}" preserveAspectRatio="none"${bgFilterAttr}/></g>`;
    }
    const veil = `<rect width="${n(el.width)}" height="${n(el.height)}" fill="#fffdf7" fill-opacity="${n(expandVeilOpacity(el))}"/>`;
    const foreground = renderImage(
      {
        ...el,
        expand: null,
        width: inner.width,
        height: inner.height,
        mask: 'none',
        fit: 'cover',
        focusX: 0.5,
        focusY: 0.5,
      },
      `${pid}-fg`,
      defs,
    );
    return `<g clip-path="url(#${pid}-clip)"><rect width="${n(el.width)}" height="${n(el.height)}" fill="#fffdf7"/>${background}${veil}<g transform="translate(${n(inner.x)} ${n(inner.y)})">${foreground}</g></g>`;
  }
  const place = photoPlacement(el);
  const { image, region } = place;
  defs.push(`<clipPath id="${pid}-clip">${imageMaskShape(el)}</clipPath>`);
  // Réglages de retouche ; à défaut, les anciens filtres simples (documents existants).
  const filter = el.adjust
    ? adjustFilter(`${pid}-img`, el.adjust, Math.max(region.width, region.height))
    : imageFilter(`${pid}-img`, el);
  if (filter) defs.push(filter);
  const filterAttr = filter ? ` filter="url(#${pid}-img)"` : '';
  const box = `x="${n(image.x)}" y="${n(image.y)}" width="${n(image.width)}" height="${n(image.height)}"`;
  let body = `<image href="${el.src}" xlink:href="${el.src}" ${box} preserveAspectRatio="none"${filterAttr}/>`;
  const vignette = el.adjust?.vignette ?? 0;
  if (vignette) {
    defs.push(vignetteGradient(`${pid}-vig`, vignette, region));
    body += `<rect x="${n(region.x)}" y="${n(region.y)}" width="${n(region.width)}" height="${n(region.height)}" fill="url(#${pid}-vig)"/>`;
  }
  if (el.cutout) {
    defs.push(
      `<mask id="${pid}-cut" maskUnits="userSpaceOnUse" ${box}><image href="${el.cutout}" xlink:href="${el.cutout}" ${box} preserveAspectRatio="none"/></mask>`,
    );
    body = `<g mask="url(#${pid}-cut)">${body}</g>`;
  }
  if (el.crop) {
    defs.push(
      `<clipPath id="${pid}-crop"><rect x="${n(region.x)}" y="${n(region.y)}" width="${n(region.width)}" height="${n(region.height)}"/></clipPath>`,
    );
    body = `<g clip-path="url(#${pid}-crop)">${body}</g>`;
  }
  if (place.transform) body = `<g transform="${place.transform}">${body}</g>`;
  const framed = `<g clip-path="url(#${pid}-clip)">${body}</g>`;
  const effects = effectsFilter(`${pid}-fx`, el.outline, el.glow, el);
  if (!effects) return framed;
  defs.push(effects);
  return `<g filter="url(#${pid}-fx)">${framed}</g>`;
}

/**
 * Clip vidéo au rendu serveur : son affiche capturée à l'import, pastille de
 * lecture comprise, pour que SVG, JPG et PDF montrent honnêtement un clip.
 * Le fichier vidéo voyage dans les exports ZIP, jamais dans l'image.
 */
function renderVideo(el: VideoElement, pid: string, defs: string[]) {
  const radius = Math.min(el.radius ?? 0, el.width / 2, el.height / 2);
  defs.push(
    `<clipPath id="${pid}-clip"><rect x="0" y="0" width="${n(el.width)}" height="${n(el.height)}" rx="${n(radius)}"/></clipPath>`,
  );
  const par = el.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet';
  const frame = el.poster
    ? `<image href="${el.poster}" xlink:href="${el.poster}" x="0" y="0" width="${n(el.width)}" height="${n(el.height)}" preserveAspectRatio="${par}"/>`
    : `<rect x="0" y="0" width="${n(el.width)}" height="${n(el.height)}" fill="#052e22"/>`;
  const badge = Math.min(el.width, el.height) * 0.16;
  const cx = el.width / 2;
  const cy = el.height / 2;
  const play =
    `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(badge)}" fill="#ffffff" fill-opacity="0.88"/>` +
    `<path d="M ${n(cx - badge * 0.32)} ${n(cy - badge * 0.45)} L ${n(cx + badge * 0.52)} ${n(cy)} L ${n(cx - badge * 0.32)} ${n(cy + badge * 0.45)} Z" fill="#0f766e"/>`;
  return `<g clip-path="url(#${pid}-clip)">${frame}${play}</g>`;
}

/** Prix en francs guinéens, groupé par milliers, même règle que le front. */
function formatPrice(value: number) {
  return `${Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} GNF`;
}

function wrapWidgetText(text: string, maxChars: number, maxLines: number) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && candidate.length > maxChars) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = candidate;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  return lines.map((l) => (l.length > maxChars ? `${l.slice(0, Math.max(1, maxChars - 1))}…` : l));
}

/**
 * Application interactive au rendu serveur : même carte blanche que le
 * canevas, texte converti en tracés. La version jouable vit en présentation ;
 * SVG, JPG et PDF montrent honnêtement le même contenu en statique.
 */
function renderWidget(el: WidgetElement) {
  const pad = Math.max(16, Math.min(el.width, el.height) * 0.055);
  const inner = Math.max(40, el.width - pad * 2);
  const titleSize = Math.max(15, Math.min(44, el.width * 0.052, el.height * 0.085));
  const titleLines = wrapWidgetText(el.title, Math.max(8, Math.floor(inner / (titleSize * 0.56))), 3);
  const rows =
    el.kind === 'calculator'
      ? [formatPrice(el.unitPrice ?? 0), el.unitLabel?.trim() ? `par ${el.unitLabel.trim()}` : ''].filter(Boolean)
      : el.options;
  const rowSize = Math.max(13, Math.min(32, el.width * 0.04));
  const rowsY = pad + titleLines.length * titleSize * 1.22 + pad * 0.7;
  const available = Math.max(40, el.height - rowsY - pad);
  const rowHeight = Math.min(available / Math.max(1, rows.length), rowSize * 2.6);
  const radius = Math.min(36, Math.min(el.width, el.height) * 0.06);
  const text = (value: string, x: number, y: number, size: number, weight: number, fill: string, anchor: 'start' | 'middle' = 'start') => {
    const style = { fontId: 'montserrat', weight: closestWeight('montserrat', weight), size };
    const d = shapeText(value, style).toPath(x, y, anchor);
    return d ? `<path d="${d}" fill="${fill}"/>` : '';
  };
  const title = titleLines
    .map((line, i) => text(line, pad, pad + titleSize * (0.92 + i * 1.22), titleSize, 800, '#052e22'))
    .join('');
  const body = rows
    .map((raw, i) => {
      const row = wrapWidgetText(raw, Math.max(8, Math.floor((inner - pad) / (rowSize * 0.56))), 1)[0] ?? '';
      const y = rowsY + i * rowHeight;
      const h = Math.max(24, rowHeight - Math.min(14, rowHeight * 0.18));
      if (el.kind === 'calculator') {
        const size = i === 0 ? rowSize * 1.5 : rowSize;
        return text(row, pad, y + size, size, i === 0 ? 800 : 600, i === 0 ? el.accent : '#475569');
      }
      const badge = Math.min(h * 0.62, rowSize * 1.7);
      return (
        `<rect x="${n(pad)}" y="${n(y)}" width="${n(el.width - pad * 2)}" height="${n(h)}" rx="${n(h / 2)}" fill="#ffffff" stroke="#d7e5dd" stroke-width="${n(Math.max(1.5, rowSize * 0.06))}"/>` +
        `<circle cx="${n(pad + badge / 2 + 8)}" cy="${n(y + h / 2)}" r="${n(badge / 2)}" fill="${el.accent}"/>` +
        text(String.fromCharCode(65 + i), pad + badge / 2 + 8, y + h / 2 + rowSize * 0.36, rowSize * 0.95, 800, '#ffffff', 'middle') +
        text(row, pad + badge + 24, y + h / 2 + rowSize * 0.36, rowSize, 600, '#111827')
      );
    })
    .join('');
  return (
    `<rect width="${n(el.width)}" height="${n(el.height)}" rx="${n(radius)}" fill="#fffdf7" stroke="#d7e5dd" stroke-width="${n(Math.max(1.5, rowSize * 0.07))}"/>` +
    `<rect width="${n(el.width)}" height="${n(Math.max(8, pad * 0.32))}" rx="${n(Math.max(4, pad * 0.16))}" fill="${el.accent}"/>` +
    title +
    body
  );
}

export function svgParts(svg: string) {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
  const viewBox = /viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(root);
  const width = Number(/\bwidth="([\d.]+)/.exec(root)?.[1] ?? 100);
  const height = Number(/\bheight="([\d.]+)/.exec(root)?.[1] ?? 100);
  const box = viewBox ? viewBox.slice(1, 5).map(Number) : [0, 0, width, height];
  const inner = svg
    .replace(/^[\s\S]*?<svg\b[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '');
  return { minX: box[0], minY: box[1], width: box[2], height: box[3], inner };
}

export function prefixIds(markup: string, prefix: string) {
  return markup
    .replace(/\bid="([^"]+)"/g, (_m, id: string) => `id="${prefix}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_m, id: string) => `url(#${prefix}-${id})`)
    .replace(/(href)="#([^"]+)"/g, (_m, attr: string, id: string) => `${attr}="#${prefix}-${id}"`);
}

function renderSvg(el: SvgElement, pid: string) {
  const parts = svgParts(el.svg);
  const scale = Math.min(el.width / parts.width, el.height / parts.height);
  const ox = (el.width - parts.width * scale) / 2 - parts.minX * scale;
  const oy = (el.height - parts.height * scale) / 2 - parts.minY * scale;
  return `<g transform="translate(${n(ox)} ${n(oy)}) scale(${n(scale * 10000) / 10000})">${prefixIds(parts.inner, pid)}</g>`;
}

function renderIcon(el: IconElement) {
  const nodes = el.node
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .filter(([key]) => key !== 'key' && /^[a-z-]+$/i.test(key))
        .map(([key, value]) => `${key}="${escapeXml(value === 'currentColor' ? el.color : value)}"`)
        .join(' ');
      return `<${tag} ${attributes}/>`;
    })
    .join('');
  return `<g transform="scale(${n(el.width / 24)} ${n(el.height / 24)})" fill="none" stroke="${el.color}" stroke-width="${n(el.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">${nodes}</g>`;
}

// ─── Éléments et pages ───

export function elementTransform(el: DesignElement) {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const rotate = el.rotation ? ` rotate(${n(el.rotation)})` : '';
  const flip = el.flipX || el.flipY ? ` scale(${sign(el.flipX)} ${sign(el.flipY)})` : '';
  return `translate(${n(cx)} ${n(cy)})${rotate}${flip} translate(${n(-el.width / 2)} ${n(-el.height / 2)})`;
}

export function svgId(id: string) {
  return `s${id.replace(/[^\w-]/g, '')}`;
}

export function renderElement(
  el: DesignElement,
  ctx: DynamicTextContext & {
    frameTimeMs?: number;
    pageElements?: readonly DesignElement[];
  } = {},
) {
  if (el.hidden) return '';
  const pid = svgId(el.id);
  const defs: string[] = [];
  // Connecteur attaché : trait recalculé en coordonnées de page depuis les
  // éléments reliés, sans transformation de boîte, miroir du front.
  const connector =
    el.type === 'shape' && el.shape === 'connector'
      ? connectorGeometry(el, ctx.pageElements)
      : null;
  let body: string;
  switch (el.type) {
    case 'text':
      body = renderText(el, pid, defs, ctx);
      break;
    case 'shape': {
      if (connector) {
        const color =
          el.stroke?.color ?? (el.fill.type === 'solid' ? el.fill.color : '#111827');
        const width = el.stroke?.width ?? 5;
        const dash = strokeAttrs({ color, width, dash: el.stroke?.dash ?? 'solid' });
        const headSize = Math.max(14, width * 3.5);
        const heads = [
          el.connector?.startArrow
            ? `<polygon points="${connectorArrowHead(connector.start, connector.startAngle + Math.PI, headSize)}" fill="${color}"/>`
            : '',
          el.connector?.endArrow === false
            ? ''
            : `<polygon points="${connectorArrowHead(connector.end, connector.endAngle, headSize)}" fill="${color}"/>`,
        ].join('');
        body = `<path d="${connector.path}" fill="none"${dash} stroke-linecap="round" stroke-linejoin="round"/>${heads}`;
      } else {
        body = renderShape(el, pid, defs);
      }
      break;
    }
    case 'icon':
      body = renderIcon(el);
      break;
    case 'image':
      body = renderImage(el, pid, defs);
      break;
    case 'video':
      body = renderVideo(el, pid, defs);
      break;
    case 'svg':
      body = renderSvg(el, pid);
      break;
    case 'widget':
      body = renderWidget(el);
      break;
  }
  const outer: string[] = [];
  if (el.shadow && el.shadow.opacity > 0) {
    defs.push(shadowFilter(`${pid}-sh`, el.shadow));
    outer.push(`filter="url(#${pid}-sh)"`);
  }
  if (el.opacity < 1) outer.push(`opacity="${n(el.opacity)}"`);
  if (el.blend && el.blend !== 'normal') outer.push(`style="mix-blend-mode:${el.blend}"`);
  // Métadonnées d'accessibilité/animation : le SVG exporté les conserve sans
  // changer le rendu (l'animation se joue dans l'éditeur et la présentation).
  if (el.type === 'image' && el.alt?.trim())
    outer.push(`role="img" aria-label="${escapeXml(el.alt.trim())}"`);
  if (el.animation) {
    outer.push(`data-animation="${el.animation.kind}"`);
    if (el.animation.durationMs) outer.push(`data-animation-duration="${n(el.animation.durationMs)}"`);
  }
  // Découpes importées du PDF : chemins en fraction de la boîte, appliqués
  // en intersection (groupes imbriqués), miroir du rendu front.
  let clipped = body;
  (connector ? [] : (el.clips ?? [])).slice(0, 4).forEach((clip, index) => {
    const d = clip.paths
      .slice(0, 8)
      .map(
        (path) =>
          path
            .slice(0, 240)
            .map(([fx, fy], i) => `${i ? 'L' : 'M'}${n(fx * el.width)} ${n(fy * el.height)}`)
            .join('') + 'Z',
      )
      .join('');
    if (!d) return;
    defs.push(
      `<clipPath id="${pid}-clip${index}"><path d="${d}"${clip.evenOdd ? ' clip-rule="evenodd"' : ''}/></clipPath>`,
    );
    clipped = `<g clip-path="url(#${pid}-clip${index})">${clipped}</g>`;
  });
  const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : '';
  const attrs = outer.map((attr) => ` ${attr}`).join('');
  let group = connector
    ? `<g${attrs}>${defsMarkup}${clipped}</g>`
    : `<g${attrs}>${defsMarkup}<g transform="${elementTransform(el)}">${clipped}</g></g>`;
  // Export GIF : animation figée à l'instant demandé, autour du centre de
  // l'élément comme les keyframes CSS du canevas.
  if (ctx.frameTimeMs !== undefined && el.animation) {
    const frame = animationFrame(el.animation, ctx.frameTimeMs, el.width, el.height);
    const cx = n(el.x + el.width / 2);
    const cy = n(el.y + el.height / 2);
    const transform = frame.transform
      ? ` transform="translate(${cx} ${cy}) ${frame.transform} translate(${-cx} ${-cy})"`
      : '';
    const opacity = frame.opacity < 1 ? ` opacity="${n(frame.opacity)}"` : '';
    if (transform || opacity) group = `<g${transform}${opacity}>${group}</g>`;
  }
  // Lien validé http(s)/wa.me à l'entrée (design-doc) : cliquable dans le SVG.
  return el.link
    ? `<a href="${escapeXml(el.link)}" xlink:href="${escapeXml(el.link)}">${group}</a>`
    : group;
}

export function renderBackground(
  page: DesignPage,
  doc: Pick<DesignDoc, 'width' | 'height'>,
  bleed = 0,
) {
  const defs: string[] = [];
  const fill = paintValue(page.background, `bg-${svgId(page.id)}`, defs);
  if (fill === 'none') return '';
  const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : '';
  return `${defsMarkup}<rect x="${n(-bleed)}" y="${n(-bleed)}" width="${n(doc.width + bleed * 2)}" height="${n(doc.height + bleed * 2)}" fill="${fill}"/>`;
}

function imageNeedsRaster(el: ImageElement) {
  const legacy =
    !!el.filters &&
    (el.filters.brightness !== 1 ||
      el.filters.contrast !== 1 ||
      el.filters.saturation !== 1 ||
      el.filters.blur > 0);
  return (
    // Le PDF vectoriel ne sait pas embarquer un GIF : page tramée, première
    // image nette, l'animation voyage dans le SVG et le ZIP JPG.
    el.src.startsWith('data:image/gif') ||
    legacy ||
    !isNeutral(el.adjust) ||
    !!el.cutout ||
    !!el.outline?.width ||
    !!(el.glow && el.glow.size > 0 && el.glow.opacity > 0)
  );
}

/** Effets qu'un PDF vectoriel ne sait pas reproduire : la page est alors tramée à 300 dpi. */
export function pageNeedsRaster(page: DesignPage) {
  if (page.background.type === 'pattern') return true;
  return page.elements.some(
    (el) =>
      !el.hidden &&
      ((el.shadow && el.shadow.opacity > 0) ||
        (el.blend && el.blend !== 'normal') ||
        !!el.clips?.length ||
        ((el.type === 'shape' || el.type === 'text') && el.fill.type === 'pattern') ||
        (el.type === 'text' &&
          !!el.effect &&
          el.effect.opacity > 0 &&
          (el.effect.kind === 'neon' || el.effect.kind === 'splice' || el.effect.kind === 'glitch' || el.effect.blur > 0)) ||
        (el.type === 'image' && imageNeedsRaster(el)) ||
        (el.type === 'svg' && /<filter\b|mix-blend-mode/.test(el.svg))),
  );
}

/** Page complète en SVG autonome ; `bleed` ajoute le fond perdu autour de la page (px). */
export function renderDesignPage(
  doc: DesignDoc,
  pageIndex: number,
  options: { bleed?: number; projectName?: string; date?: Date; frameTimeMs?: number; captions?: boolean } = {},
) {
  const page = doc.pages[pageIndex] ?? doc.pages[0];
  const bleed = options.bleed ?? 0;
  const width = doc.width + bleed * 2;
  const height = doc.height + bleed * 2;
  const caption = options.captions ? pageCaption(page) : null;
  let captionSvg = '';
  if (caption) {
    const box = captionLayout(caption, doc.width, doc.height);
    const style = { fontId: 'montserrat', weight: closestWeight('montserrat', 700), size: box.fontSize };
    const paths = box.lines
      .map((line, i) => shapeText(line, style).toPath(doc.width / 2, box.y + box.padY + box.fontSize * 0.85 + i * box.lineHeight, 'middle'))
      .filter(Boolean)
      .map((d) => `<path d="${d}"/>`)
      .join('');
    captionSvg = `<g data-caption="${caption.style}"><rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${n(box.height)}" rx="${n(box.radius)}" fill="${box.fill}" fill-opacity="${box.fillOpacity}"/><g fill="${box.color}">${paths}</g></g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${n(-bleed)} ${n(-bleed)} ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}">${renderBackground(page, doc, bleed)}${page.elements.map((el) => renderElement(el, { page: pageIndex + 1, pages: doc.pages.length, projectName: options.projectName, date: options.date, fonts: doc.fonts, frameTimeMs: options.frameTimeMs, pageElements: page.elements })).join('')}${captionSvg}</svg>`;
}
