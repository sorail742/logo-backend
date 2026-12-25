import { connectorGeometry } from './connector';
import { designDocSchema, type DesignElement, type ShapeElement } from './design-doc';
import { renderDesignPage } from './design';

const box = (id: string, x: number, y: number): DesignElement =>
  ({
    id,
    type: 'shape',
    shape: 'rect',
    x,
    y,
    width: 200,
    height: 100,
    rotation: 0,
    opacity: 1,
    fill: { type: 'solid', color: '#14532d' },
  }) as DesignElement;

const connector = (route: 'straight' | 'elbow' | 'curved'): ShapeElement =>
  ({
    id: 'link',
    type: 'shape',
    shape: 'connector',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    fill: { type: 'solid', color: '#0f766e' },
    stroke: { color: '#0f766e', width: 5, dash: 'solid' },
    connector: { fromId: 'a', toId: 'b', route },
  }) as ShapeElement;

describe('connecteur attaché', () => {
  it('suit les éléments reliés : le trait part du bord, pas du centre', () => {
    const a = box('a', 0, 0);
    const b = box('b', 600, 0);
    const before = connectorGeometry(connector('straight'), [a, b])!;
    // Bord droit de a (200) plus l'écart, bord gauche de b (600) moins l'écart.
    expect(before.start.x).toBeGreaterThan(200);
    expect(before.start.x).toBeLessThan(220);
    expect(before.end.x).toBeLessThan(600);
    expect(before.end.x).toBeGreaterThan(580);
    const moved = connectorGeometry(connector('straight'), [a, box('b', 600, 400)])!;
    expect(moved.end.y).toBeGreaterThan(before.end.y);
    expect(moved.path).not.toBe(before.path);
  });

  it('trace le coude orthogonal et la courbe, et refuse une cible absente', () => {
    const a = box('a', 0, 0);
    const b = box('b', 600, 300);
    expect(connectorGeometry(connector('elbow'), [a, b])!.path).toMatch(/^M[\d.]+ [\d.]+H[\d.]+V[\d.]+H[\d.]+$/);
    expect(connectorGeometry(connector('curved'), [a, b])!.path).toContain('C');
    expect(connectorGeometry(connector('straight'), [a])).toBeNull();
    expect(connectorGeometry(connector('straight'), undefined)).toBeNull();
  });

  it('rend le trait et sa pointe dans la page serveur, borné au schéma', () => {
    const doc = {
      version: 1,
      width: 1000,
      height: 600,
      print: null,
      pages: [
        {
          id: 'p1',
          background: { type: 'solid', color: '#ffffff' },
          elements: [box('a', 0, 0), box('b', 600, 300), connector('elbow')],
        },
      ],
    };
    const parsed = designDocSchema.parse(doc);
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('stroke-linejoin="round"');
    expect(svg).toContain('<polygon points=');
    // Liaison sans forme connecteur, connecteur sans liaison, route inconnue : refusés.
    const bad = (patch: Record<string, unknown>) => ({
      ...doc,
      pages: [
        {
          ...doc.pages[0],
          elements: [box('a', 0, 0), { ...connector('elbow'), ...patch }],
        },
      ],
    });
    expect(designDocSchema.safeParse(bad({ shape: 'rect' })).success).toBe(false);
    expect(designDocSchema.safeParse(bad({ connector: undefined })).success).toBe(false);
    expect(
      designDocSchema.safeParse(
        bad({ connector: { fromId: 'a', toId: 'b', route: 'zigzag' } }),
      ).success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(
        bad({ connector: { fromId: 'x'.repeat(65), toId: 'b', route: 'elbow' } }),
      ).success,
    ).toBe(false);
  });
});
