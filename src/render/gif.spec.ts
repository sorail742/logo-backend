import { animationFrame, blendTransition, encodeGif, planGif, transitionProgress, type RgbaFrame } from './gif';

// Encodeur GIF propre (palette médiane + LZW) : signature, images, boucle,
// transparence et bornes du plan vérifiés sur de vrais octets.

function frame(width: number, height: number, paint: (x: number, y: number) => number[]): RgbaFrame {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = paint(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width, height };
}

/** Compte les images en parcourant les blocs (jamais en cherchant des octets). */
const countFrames = (gif: Uint8Array) => {
  let at = 13 + 256 * 3; // en-tête + table globale
  let count = 0;
  const skipBlocks = () => {
    while (gif[at] !== 0) at += gif[at] + 1;
    at++;
  };
  while (at < gif.length && gif[at] !== 0x3b) {
    if (gif[at] === 0x21) {
      const label = gif[at + 1];
      at += 2;
      if (label === 0xf9) {
        count++;
        at += gif[at] + 1;
        at++; // terminateur
      } else {
        skipBlocks();
      }
    } else if (gif[at] === 0x2c) {
      at += 10; // descripteur d'image, sans table locale chez nous
      at++; // taille min LZW
      skipBlocks();
    } else {
      throw new Error(`Bloc GIF inattendu à ${at}`);
    }
  }
  return count;
};

describe('encodeur GIF animé', () => {
  it('produit un GIF89a en boucle avec plusieurs images et le bon délai', () => {
    const frames = [0, 1, 2].map((step) =>
      frame(64, 48, (x, y) =>
        x > 10 + step * 10 && x < 40 + step * 10 && y > 10 && y < 38
          ? [15, 107, 92, 255]
          : [253, 246, 236, 255],
      ),
    );
    const gif = encodeGif(frames, 10);
    expect(Buffer.from(gif.slice(0, 6)).toString()).toBe('GIF89a');
    expect(gif[6] | (gif[7] << 8)).toBe(64);
    expect(gif[8] | (gif[9] << 8)).toBe(48);
    expect(Buffer.from(gif).toString('latin1')).toContain('NETSCAPE2.0');
    expect(countFrames(gif)).toBe(3);
    expect(gif[gif.length - 1]).toBe(0x3b);
    // Délai 10 centièmes lu dans le premier contrôle graphique.
    const at = Buffer.from(gif).indexOf(Buffer.from([0x21, 0xf9, 4]));
    expect(gif[at + 4] | (gif[at + 5] << 8)).toBe(10);
  });

  it('réserve la transparence et survit au bruit (dictionnaire LZW plein)', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 256;
    const frames = [0, 1].map(() =>
      frame(160, 120, (_x, y) => (y > 100 ? [0, 0, 0, 0] : [rnd(), rnd(), rnd(), 255])),
    );
    const gif = encodeGif(frames, 5);
    expect(countFrames(gif)).toBe(2);
    const at = Buffer.from(gif).indexOf(Buffer.from([0x21, 0xf9, 4]));
    expect(gif[at + 3] & 1).toBe(1); // drapeau transparence
  });

  it('refuse zéro image et les tailles hors limites', () => {
    expect(() => encodeGif([], 10)).toThrow();
    expect(() => encodeGif([frame(5000, 2, () => [0, 0, 0, 255])], 10)).toThrow();
  });
});

describe('plan GIF borné', () => {
  it('10 images par seconde, total plafonné à 60', () => {
    expect(planGif(1, 2)).toEqual({ framesPerPage: 20, delayCs: 10, totalFrames: 20 });
    expect(planGif(10, 3).totalFrames).toBe(60);
    expect(planGif(30, 3).totalFrames).toBeLessThanOrEqual(60);
    expect(planGif(1, 99).framesPerPage).toBe(40);
  });
});

describe('transitions de page dans le GIF', () => {
  const green = frame(4, 2, () => [0, 128, 0, 255]);
  const amber = frame(4, 2, () => [255, 176, 0, 255]);
  const px = (f: RgbaFrame, x: number) => Array.from(f.data.slice(x * 4, x * 4 + 3));

  it('fondu, glissement, balayage et zoom composent réellement les deux pages', () => {
    expect(px(blendTransition(green, amber, 'fade', 0), 0)).toEqual([0, 128, 0]);
    expect(px(blendTransition(green, amber, 'fade', 1), 0)).toEqual([255, 176, 0]);
    const mid = blendTransition(green, amber, 'fade', 0.5);
    expect(px(mid, 0)[0]).toBeGreaterThan(100);
    expect(px(mid, 0)[0]).toBeLessThan(160);
    const slide = blendTransition(green, amber, 'slide', 0.5);
    expect(px(slide, 0)).toEqual([0, 128, 0]);
    expect(px(slide, 3)).toEqual([255, 176, 0]);
    const wipe = blendTransition(green, amber, 'wipe', 0.5);
    expect(px(wipe, 0)).toEqual([255, 176, 0]);
    expect(px(wipe, 3)).toEqual([0, 128, 0]);
    const zoom = blendTransition(green, amber, 'zoom', 0.5);
    expect(px(zoom, 1)[0]).toBeGreaterThan(100);
  });

  it('avancement borné par la durée réglée et par la page', () => {
    expect(transitionProgress({ durationSec: 0.6 }, 300, 2)).toBeCloseTo(0.5);
    expect(transitionProgress({ durationSec: 2 }, 5000, 2)).toBe(1);
    expect(transitionProgress({ durationSec: 99 }, 900, 1)).toBe(1);
  });
});

describe('états d’animation à un instant', () => {
  it('entrées : fondu, monter et zoom partent cachés et finissent posés', () => {
    expect(animationFrame({ kind: 'fade', durationMs: 900 }, 0, 100, 50).opacity).toBe(0);
    expect(animationFrame({ kind: 'fade', durationMs: 900 }, 900, 100, 50).opacity).toBe(1);
    expect(animationFrame({ kind: 'rise', durationMs: 900 }, 0, 100, 50).transform).toContain(
      'translate(0 4)',
    );
    expect(animationFrame({ kind: 'zoom', durationMs: 900 }, 5000, 100, 50).transform).toBe(
      'scale(1)',
    );
  });

  it('boucles : rotation, pulsation, flottement, secousse et rebond en aller-retour', () => {
    expect(animationFrame({ kind: 'spin', durationMs: 900 }, 0, 100, 50).transform).toBe(
      'rotate(-7)',
    );
    expect(animationFrame({ kind: 'pulse', durationMs: 900 }, 900, 100, 50).transform).toBe(
      'scale(1.07)',
    );
    expect(animationFrame({ kind: 'pulse', durationMs: 900 }, 1800, 100, 50).transform).toBe(
      'scale(1)',
    );
    expect(animationFrame({ kind: 'float', durationMs: 900 }, 900, 100, 50).transform).toContain(
      '-1.25',
    );
    expect(animationFrame({ kind: 'wiggle', durationMs: 900 }, 900, 100, 50).transform).toBe(
      'rotate(5)',
    );
    expect(animationFrame({ kind: 'bounce', durationMs: 900 }, 900, 100, 50).transform).toContain(
      'scale(1.03)',
    );
  });
});
