import { matchMorph, morphPage, morphPaint, morphPairCount } from './morph';
import type { DesignElement, DesignPage, Paint } from './design-doc';

const shape = (patch: Partial<DesignElement> & { id: string }): DesignElement =>
  ({
    type: 'shape',
    shape: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 0,
    opacity: 1,
    fill: { type: 'solid', color: '#14532d' },
    ...patch,
  }) as DesignElement;

const page = (
  id: string,
  elements: DesignElement[],
  background: DesignPage['background'] = { type: 'solid', color: '#ffffff' },
): DesignPage => ({ id, background, elements }) as DesignPage;

describe('transition Morph', () => {
  it('apparie par identifiant puis par nom unique, jamais au hasard', () => {
    const from = page('a', [
      shape({ id: 'logo', x: 0 }),
      shape({ id: 'old-price', name: 'Prix', x: 10 }),
      shape({ id: 'dup-1', name: 'Badge', x: 20 }),
      shape({ id: 'dup-2', name: 'Badge', x: 30 }),
      shape({ id: 'gone', x: 40 }),
    ]);
    const to = page('b', [
      shape({ id: 'logo', x: 200 }),
      shape({ id: 'new-price', name: ' prix ', x: 210 }),
      shape({ id: 'badge-new', name: 'Badge', x: 220 }),
      shape({ id: 'fresh', x: 230 }),
    ]);
    const match = matchMorph(from, to);
    expect(match.pairs.map((pair) => pair.to.id)).toEqual(['logo', 'new-price']);
    expect(match.leaving.map((el) => el.id)).toEqual(['dup-1', 'dup-2', 'gone']);
    expect(match.entering.map((el) => el.id)).toEqual(['badge-new', 'fresh']);
    expect(morphPairCount(from, to)).toBe(2);
  });

  it('glisse la géométrie, la rotation par le chemin court et le fond', () => {
    const from = page('a', [shape({ id: 'logo', x: 0, y: 0, width: 100, rotation: 350 })], {
      type: 'solid',
      color: '#000000',
    });
    const to = page(
      'b',
      [shape({ id: 'logo', x: 200, y: 100, width: 300, rotation: 10, opacity: 0.5 })],
      {
        type: 'solid',
        color: '#ffffff',
      },
    );
    const mid = morphPage(from, to, 0.5);
    const el = mid.elements[0]!;
    expect(el.x).toBeCloseTo(100);
    expect(el.y).toBeCloseTo(50);
    expect(el.width).toBeCloseTo(200);
    expect(el.rotation).toBeCloseTo(360);
    expect(el.opacity).toBeCloseTo(0.75);
    expect(mid.background).toEqual({ type: 'solid', color: '#808080' });
    expect(morphPage(from, to, 0).elements[0]!.x).toBe(0);
    expect(morphPage(from, to, 1).elements[0]!.x).toBe(200);
    expect(morphPage(from, to, 9).elements[0]!.x).toBe(200);
  });

  it('efface les partants, fait apparaître les entrants, ignore les masqués', () => {
    const from = page('a', [shape({ id: 'gone' }), shape({ id: 'hidden', hidden: true })]);
    const to = page('b', [shape({ id: 'fresh', opacity: 0.8 })]);
    const mid = morphPage(from, to, 0.5);
    expect(mid.elements.map((el) => el.id)).toEqual(['gone', 'fresh']);
    expect(mid.elements[0]!.opacity).toBeCloseTo(0.5);
    expect(mid.elements[1]!.opacity).toBeCloseTo(0.4);
  });

  it('bascule les peintures incompatibles à mi-parcours sans mélange inventé', () => {
    const pattern: Paint = { type: 'pattern', tileWidth: 10, tileHeight: 10, shapes: [] };
    expect(morphPaint(pattern, { type: 'solid', color: '#14532d' }, 0.25)).toEqual(pattern);
    expect(morphPaint(pattern, { type: 'solid', color: '#14532d' }, 0.75)).toEqual({
      type: 'solid',
      color: '#14532d',
    });
  });
});
