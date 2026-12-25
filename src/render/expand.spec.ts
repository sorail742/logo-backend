import { renderDesignPage } from './design';
import { designDocSchema, type ImageElement } from './design-doc';
import {
  expandActive,
  expandBlurRadius,
  expandInner,
  expandMirrorTiles,
  expandVeilOpacity,
} from './expand';

// Cadre étendu façon Magic Expand, inclus sans mur payant : photo entière au
// centre, fond prolongé en flou ou en miroir, contrat borné des deux côtés.

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function image(patch: Partial<ImageElement> = {}): ImageElement {
  return {
    id: 'e1',
    type: 'image',
    name: 'Photo boutique',
    src: PNG_1PX,
    naturalWidth: 1200,
    naturalHeight: 800,
    fit: 'cover',
    mask: 'none',
    expand: { mode: 'blur', amount: 0.6 },
    x: 0,
    y: 0,
    width: 540,
    height: 960,
    rotation: 0,
    opacity: 1,
    ...patch,
  } as ImageElement;
}

function doc(elements: unknown[]) {
  return {
    version: 1,
    width: 1080,
    height: 1920,
    pages: [{ id: 'p1', background: { type: 'solid', color: '#ffffff' }, elements }],
  };
}

describe('cadre étendu (Magic Expand inclus)', () => {
  it('photo entière centrée : 1200×800 dans un cadre story 540×960', () => {
    const el = image();
    expect(expandActive(el)).toBe(true);
    // Rapport source 1,5 : largeur pleine 540, hauteur 360, centrée en y 300.
    expect(expandInner(el)).toEqual({ x: 0, y: 300, width: 540, height: 360 });
    expect(expandBlurRadius(el)).toBeCloseTo(0.6 * 540 * 0.09);
    expect(expandVeilOpacity(el)).toBeCloseTo(0.25);
    // Sans extension ou cadre au même rapport : rien à prolonger.
    expect(expandActive(image({ expand: null }))).toBe(false);
    expect(expandActive(image({ width: 900, height: 600 }))).toBe(false);
    // La maquette garde la priorité sur le cadre étendu.
    expect(
      expandActive(image({ mockup: { kind: 'mug', color: '#ffffff' } })),
    ).toBe(false);
  });

  it('tuiles miroir : voisines réfléchies autour de la photo centrale', () => {
    const el = image({ expand: { mode: 'mirror', amount: 0.5 } });
    const tiles = expandMirrorTiles(el, expandInner(el));
    // Cadre plus haut que la photo : tuile au dessus et tuile au dessous.
    expect(tiles).toHaveLength(2);
    expect(tiles[0]!.region).toEqual({ x: 0, y: -60, width: 540, height: 360 });
    expect(tiles[1]!.region).toEqual({ x: 0, y: 660, width: 540, height: 360 });
    // Reflet vertical : l'image de la tuile du dessus est retournée en y.
    expect(tiles[0]!.image.y).toBe(2 * -60 + 360 - (-60) - 360);
    expect(expandVeilOpacity(el)).toBeCloseTo(0.2);
  });

  it('rendu serveur : fond flou, voile crème et photo nette au centre', () => {
    const parsed = designDocSchema.parse(doc([image()]));
    const svg = renderDesignPage(parsed, 0, {});
    expect(svg).toContain('bg-blur');
    expect(svg).toContain('feGaussianBlur');
    expect(svg).toContain('fill="#fffdf7" fill-opacity="0.25"');
    expect(svg).toContain('translate(0 300)');
    // Miroir : tuiles découpées, aucun flou de fond.
    const mirror = designDocSchema.parse(
      doc([image({ expand: { mode: 'mirror', amount: 0.5 } })]),
    );
    const mirrorSvg = renderDesignPage(mirror, 0, {});
    expect(mirrorSvg).toContain('tile-0');
    expect(mirrorSvg).toContain('tile-1');
    expect(mirrorSvg).not.toContain('bg-blur');
  });

  it('contrat borné : mode connu et douceur de 0 à 1 seulement', () => {
    expect(designDocSchema.safeParse(doc([image()])).success).toBe(true);
    expect(designDocSchema.safeParse(doc([image({ expand: null })])).success).toBe(true);
    for (const expand of [
      { mode: 'ai', amount: 0.5 },
      { mode: 'blur', amount: 1.5 },
      { mode: 'mirror', amount: -0.1 },
      { mode: 'blur' },
    ]) {
      expect(
        designDocSchema.safeParse(doc([{ ...image(), expand }])).success,
      ).toBe(false);
    }
  });
});
