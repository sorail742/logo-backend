import type { DesignElement, DesignPage, Paint } from './design-doc';

// Transition Morph façon Canva, incluse sans mur payant : les éléments
// présents sur deux pages voisines glissent, grandissent et tournent de leur
// place de départ à leur place d'arrivée, au lieu d'un simple fondu de page.
// Appariement réel, jamais deviné au hasard : même identifiant et même type
// d'abord (page dupliquée puis modifiée, le cas normal), puis nom unique et
// même type des deux côtés. Un élément sans correspondant s'efface, un nouvel
// élément apparaît en fondu. Même logique côté front (lib/studio/morph.ts),
// pour un GIF identique des deux côtés.

const clamp01 = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
const lerp = (from: number, to: number, p: number) => from + (to - from) * p;
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/** Rotation interpolée par le chemin le plus court, en degrés. */
function lerpAngle(from: number, to: number, p: number): number {
  const delta = ((to - from + 540) % 360) - 180;
  return from + delta * p;
}

/** Couleur #rrggbb interpolée, ou null si l'une des deux n'est pas lisible. */
function lerpColor(from: string, to: string, p: number): string | null {
  const parse = (value: string) => {
    const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
    if (!match) return null;
    const hex = match[1]!;
    return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  };
  const a = parse(from);
  const b = parse(to);
  if (!a || !b) return null;
  const channel = (at: number) =>
    Math.round(lerp(a[at]!, b[at]!, p))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

/**
 * Peinture interpolée : aplats et dégradés de même forme fondent l'un dans
 * l'autre, tout le reste bascule à mi-parcours (jamais un mélange inventé).
 */
export function morphPaint(from: Paint, to: Paint, p: number): Paint {
  if (p <= 0) return from;
  if (p >= 1) return to;
  if (from.type === 'solid' && to.type === 'solid') {
    const color = lerpColor(from.color, to.color, p);
    if (color) return { type: 'solid', color };
  }
  if (
    (from.type === 'linear' || from.type === 'radial') &&
    from.type === to.type &&
    from.stops.length === (to as typeof from).stops.length
  ) {
    const target = to as typeof from;
    const stops = from.stops.map((stop, at) => ({
      offset: lerp(stop.offset, target.stops[at]!.offset, p),
      color:
        lerpColor(stop.color, target.stops[at]!.color, p) ??
        (p < 0.5 ? stop.color : target.stops[at]!.color),
    }));
    return from.type === 'linear' && target.type === 'linear'
      ? { type: 'linear', angle: lerpAngle(from.angle, target.angle, p), stops }
      : { type: 'radial', stops };
  }
  return p < 0.5 ? from : to;
}

export interface MorphMatch {
  /** Paires appariées, dans l'ordre de la page d'arrivée. */
  pairs: { from: DesignElement; to: DesignElement }[];
  /** Éléments de départ sans correspondant : ils s'effacent. */
  leaving: DesignElement[];
  /** Éléments d'arrivée sans correspondant : ils apparaissent. */
  entering: DesignElement[];
}

const visible = (page: DesignPage) => page.elements.filter((el) => !el.hidden);

/**
 * Apparie les éléments visibles de deux pages : identifiant puis nom unique,
 * toujours à type égal. Un nom porté par plusieurs éléments d'un côté n'est
 * jamais apparié au hasard.
 */
export function matchMorph(from: DesignPage, to: DesignPage): MorphMatch {
  const sources = visible(from);
  const targets = visible(to);
  const usedSource = new Set<string>();
  const partner = new Map<string, DesignElement>();
  for (const target of targets) {
    const source = sources.find(
      (el) => el.id === target.id && el.type === target.type && !usedSource.has(el.id),
    );
    if (source) {
      usedSource.add(source.id);
      partner.set(target.id, source);
    }
  }
  const nameKey = (el: DesignElement) => `${el.type}:${(el.name ?? '').trim().toLocaleLowerCase()}`;
  const countNames = (list: DesignElement[]) => {
    const counts = new Map<string, number>();
    for (const el of list)
      if (el.name?.trim()) counts.set(nameKey(el), (counts.get(nameKey(el)) ?? 0) + 1);
    return counts;
  };
  const sourceNames = countNames(sources);
  const targetNames = countNames(targets);
  for (const target of targets) {
    if (partner.has(target.id) || !target.name?.trim()) continue;
    const key = nameKey(target);
    if (sourceNames.get(key) !== 1 || targetNames.get(key) !== 1) continue;
    const source = sources.find((el) => nameKey(el) === key && !usedSource.has(el.id));
    if (source) {
      usedSource.add(source.id);
      partner.set(target.id, source);
    }
  }
  return {
    pairs: targets
      .filter((el) => partner.has(el.id))
      .map((el) => ({ from: partner.get(el.id)!, to: el })),
    leaving: sources.filter((el) => !usedSource.has(el.id)),
    entering: targets.filter((el) => !partner.has(el.id)),
  };
}

/** Nombre d'éléments réellement appariés entre deux pages (dit dans le panneau). */
export function morphPairCount(from: DesignPage, to: DesignPage): number {
  return matchMorph(from, to).pairs.length;
}

function morphElement(from: DesignElement, to: DesignElement, p: number): DesignElement {
  // Le contenu et le style basculent à mi-parcours, la géométrie glisse.
  const base = (p < 0.5 ? from : to) as DesignElement;
  const moved: DesignElement = {
    ...base,
    id: to.id,
    x: lerp(from.x, to.x, p),
    y: lerp(from.y, to.y, p),
    width: Math.max(1, lerp(from.width, to.width, p)),
    height: Math.max(1, lerp(from.height, to.height, p)),
    rotation: lerpAngle(from.rotation, to.rotation, p),
    opacity: lerp(from.opacity, to.opacity, p),
  };
  if (moved.type === 'text' && from.type === 'text' && to.type === 'text') {
    moved.fontSize = Math.max(1, lerp(from.fontSize, to.fontSize, p));
    moved.letterSpacing = lerp(from.letterSpacing, to.letterSpacing, p);
    moved.lineHeight = lerp(from.lineHeight, to.lineHeight, p);
    moved.fill = morphPaint(from.fill, to.fill, p);
    // Les lignes calculées suivent la taille : recalculées au rendu.
    delete moved.lines;
  }
  if (moved.type === 'shape' && from.type === 'shape' && to.type === 'shape') {
    moved.fill = morphPaint(from.fill, to.fill, p);
    if (typeof from.radius === 'number' && typeof to.radius === 'number') {
      moved.radius = Math.max(0, lerp(from.radius, to.radius, p));
    }
  }
  if (moved.type === 'icon' && from.type === 'icon' && to.type === 'icon') {
    moved.color = lerpColor(from.color, to.color, p) ?? moved.color;
    moved.strokeWidth = lerp(from.strokeWidth, to.strokeWidth, p);
  }
  if (moved.type === 'image' && from.type === 'image' && to.type === 'image') {
    if (typeof from.radius === 'number' && typeof to.radius === 'number') {
      moved.radius = Math.max(0, lerp(from.radius, to.radius, p));
    }
    if (typeof from.focusX === 'number' && typeof to.focusX === 'number')
      moved.focusX = lerp(from.focusX, to.focusX, p);
    if (typeof from.focusY === 'number' && typeof to.focusY === 'number')
      moved.focusY = lerp(from.focusY, to.focusY, p);
  }
  return moved;
}

/**
 * Page intermédiaire du Morph à l'avancement donné (0 = page de départ,
 * 1 = page d'arrivée), adouci en entrée et sortie. Les éléments qui partent
 * passent derrière, ceux qui arrivent gardent l'ordre de la page d'arrivée.
 */
export function morphPage(from: DesignPage, to: DesignPage, progress: number): DesignPage {
  const p = easeInOut(clamp01(progress));
  if (p <= 0) return { ...from, elements: visible(from) };
  if (p >= 1) return { ...to, elements: visible(to) };
  const { pairs, leaving, entering } = matchMorph(from, to);
  const byTarget = new Map(pairs.map((pair) => [pair.to.id, pair.from]));
  const enteringIds = new Set(entering.map((el) => el.id));
  return {
    ...to,
    background: morphPaint(from.background, to.background, p),
    elements: [
      ...leaving.map((el) => ({ ...el, opacity: el.opacity * (1 - p) })),
      ...visible(to).map((el) => {
        const source = byTarget.get(el.id);
        if (source) return morphElement(source, el, p);
        return enteringIds.has(el.id) ? { ...el, opacity: el.opacity * p } : el;
      }),
    ],
  };
}
