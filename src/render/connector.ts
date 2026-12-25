import type { DesignElement, ShapeElement } from './design-doc';

// Connecteurs attachés façon tableau blanc Canva, inclus sans mur payant :
// le trait relie deux éléments de la même page et suit leurs déplacements,
// redimensionnements et l'export, car sa géométrie est recalculée depuis les
// éléments reliés à chaque rendu (canevas, présentation, exports navigateur
// et serveur). La boîte de l'élément ne sert qu'à la sélection : elle est
// resynchronisée à chaque modification du document.

export interface ConnectorPoint {
  x: number;
  y: number;
}

export interface ConnectorGeometry {
  /** Chemin SVG en coordonnées de page. */
  path: string;
  start: ConnectorPoint;
  end: ConnectorPoint;
  /** Direction du trait au départ et à l'arrivée (radians), pour les pointes. */
  startAngle: number;
  endAngle: number;
  bounds: { x: number; y: number; width: number; height: number };
}

const n = (value: number) => Math.round(value * 100) / 100;

const centerOf = (el: DesignElement): ConnectorPoint => ({
  x: el.x + el.width / 2,
  y: el.y + el.height / 2,
});

/** Point du bord de la boîte de `el` dans la direction de `toward`, écarté de `gap`. */
function edgePoint(el: DesignElement, toward: ConnectorPoint, gap: number): ConnectorPoint {
  const center = centerOf(el);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const length = Math.hypot(dx, dy) || 1;
  const tx = dx === 0 ? Infinity : el.width / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : el.height / 2 / Math.abs(dy);
  const t = Math.min(tx, ty, 1);
  return {
    x: center.x + dx * t + (dx / length) * gap,
    y: center.y + dy * t + (dy / length) * gap,
  };
}

/**
 * Géométrie du connecteur depuis les éléments reliés, ou null si l'un des
 * deux a disparu de la page (le rendu retombe alors sur la boîte stockée).
 * Les boîtes sont prises droites : la rotation des éléments reliés n'est pas
 * suivie, limite honnête consignée au journal.
 */
export function connectorGeometry(
  el: ShapeElement,
  elements: readonly DesignElement[] | undefined,
): ConnectorGeometry | null {
  const link = el.connector;
  if (!link || !elements) return null;
  const from = elements.find((item) => item.id === link.fromId);
  const to = elements.find((item) => item.id === link.toId);
  if (!from || !to || from.id === to.id) return null;
  const gap = Math.max(4, (el.stroke?.width ?? 4) * 1.5);
  const start = edgePoint(from, centerOf(to), gap);
  const end = edgePoint(to, centerOf(from), gap);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const points: ConnectorPoint[] = [start, end];
  let path: string;
  let startAngle: number;
  let endAngle: number;
  if (link.route === "elbow") {
    if (horizontal) {
      const midX = (start.x + end.x) / 2;
      points.push({ x: midX, y: start.y }, { x: midX, y: end.y });
      path = `M${n(start.x)} ${n(start.y)}H${n(midX)}V${n(end.y)}H${n(end.x)}`;
      startAngle = dx >= 0 ? 0 : Math.PI;
      endAngle = startAngle;
    } else {
      const midY = (start.y + end.y) / 2;
      points.push({ x: start.x, y: midY }, { x: end.x, y: midY });
      path = `M${n(start.x)} ${n(start.y)}V${n(midY)}H${n(end.x)}V${n(end.y)}`;
      startAngle = dy >= 0 ? Math.PI / 2 : -Math.PI / 2;
      endAngle = startAngle;
    }
  } else if (link.route === "curved") {
    const bend = Math.max(48, Math.hypot(dx, dy) * 0.35);
    const c1 = horizontal
      ? { x: start.x + Math.sign(dx || 1) * bend, y: start.y }
      : { x: start.x, y: start.y + Math.sign(dy || 1) * bend };
    const c2 = horizontal
      ? { x: end.x - Math.sign(dx || 1) * bend, y: end.y }
      : { x: end.x, y: end.y - Math.sign(dy || 1) * bend };
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const u = 1 - t;
      points.push({
        x: u ** 3 * start.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t ** 3 * end.x,
        y: u ** 3 * start.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t ** 3 * end.y,
      });
    }
    path = `M${n(start.x)} ${n(start.y)}C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(end.x)} ${n(end.y)}`;
    startAngle = Math.atan2(c1.y - start.y, c1.x - start.x);
    endAngle = Math.atan2(end.y - c2.y, end.x - c2.x);
  } else {
    path = `M${n(start.x)} ${n(start.y)}L${n(end.x)} ${n(end.y)}`;
    startAngle = Math.atan2(dy, dx);
    endAngle = startAngle;
  }
  const pad = Math.max(10, (el.stroke?.width ?? 4) * 4);
  const minX = Math.min(...points.map((p) => p.x)) - pad;
  const minY = Math.min(...points.map((p) => p.y)) - pad;
  const maxX = Math.max(...points.map((p) => p.x)) + pad;
  const maxY = Math.max(...points.map((p) => p.y)) + pad;
  return {
    path,
    start,
    end,
    startAngle,
    endAngle,
    bounds: { x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY) },
  };
}

/** Pointe de flèche pleine à l'extrémité, dans la direction du trait. */
export function connectorArrowHead(tip: ConnectorPoint, angle: number, size: number): string {
  const back = {
    x: tip.x - Math.cos(angle) * size,
    y: tip.y - Math.sin(angle) * size,
  };
  const side = size * 0.42;
  const left = {
    x: back.x + Math.cos(angle + Math.PI / 2) * side,
    y: back.y + Math.sin(angle + Math.PI / 2) * side,
  };
  const right = {
    x: back.x + Math.cos(angle - Math.PI / 2) * side,
    y: back.y + Math.sin(angle - Math.PI / 2) * side,
  };
  return `${n(tip.x)},${n(tip.y)} ${n(left.x)},${n(left.y)} ${n(right.x)},${n(right.y)}`;
}

