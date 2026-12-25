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
} from './design-doc';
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
  const base = el.fill.type === "solid" ? el.fill.color : el.fill.type === "none" ? "#0f766e" : (el.fill.stops[0]?.color ?? "#0f766e");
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
    case 'polygon':
      return `<polygon points="${regularPoints(w, h, Math.max(3, el.sides ?? 6))}" ${paint}/>`;
    case 'star':
      return `<polygon points="${regularPoints(w, h, Math.max(3, el.sides ?? 5), el.innerRatio ?? 0.5)}" ${paint}/>`;
    case 'blob':
      return `<path d="${blobPath(w, h, el.seed)}" ${paint}/>`;
    case 'arch':
      return `<path d="${archPath(w, h)}" ${paint}/>`;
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
  }
}

function renderImage(el: ImageElement, pid: string, defs: string[]) {
  // Maquette : l'image remplit la zone d'impression ou l'écran du cadre
  // dessiné (masque et recadrage mis de côté, retouche conservée).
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
    return `${frame.behind}<g clip-path="url(#${pid}-clip)"><rect x="${n(inner.x)}" y="${n(inner.y)}" width="${n(inner.width)}" height="${n(inner.height)}" fill="#fffdf7"/>${image}</g>${frame.front}`;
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
  ctx: DynamicTextContext & { frameTimeMs?: number } = {},
) {
  if (el.hidden) return '';
  const pid = svgId(el.id);
  const defs: string[] = [];
  let body: string;
  switch (el.type) {
    case 'text':
      body = renderText(el, pid, defs, ctx);
      break;
    case 'shape':
      body = renderShape(el, pid, defs);
      break;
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
  const defsMarkup = defs.length ? `<defs>${defs.join('')}</defs>` : '';
  const attrs = outer.map((attr) => ` ${attr}`).join('');
  let group = `<g${attrs}>${defsMarkup}<g transform="${elementTransform(el)}">${body}</g></g>`;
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
  return page.elements.some(
    (el) =>
      !el.hidden &&
      ((el.shadow && el.shadow.opacity > 0) ||
        (el.blend && el.blend !== 'normal') ||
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
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${n(-bleed)} ${n(-bleed)} ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}">${renderBackground(page, doc, bleed)}${page.elements.map((el) => renderElement(el, { page: pageIndex + 1, pages: doc.pages.length, projectName: options.projectName, date: options.date, fonts: doc.fonts, frameTimeMs: options.frameTimeMs })).join('')}${captionSvg}</svg>`;
}
