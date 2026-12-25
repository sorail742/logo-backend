import { Resvg } from '@resvg/resvg-js';
import { renderDesignPage, pageNeedsRaster } from './design';
import { designDocSchema, type DesignDoc, type ImageElement } from './design-doc';
import {
  adjustFilter,
  curveFunction,
  effectsFilter,
  isNeutral,
  lightTable,
  pixelateCell,
  posterizeLevels,
  sketchGain,
  embossGain,
  solarizeTable,
  thresholdTable,
  spliceShift,
  scanlineSpacing,
  scanlineShade,
  halftoneCell,
  warpScale,
  warpFrequency,
  oilLevels,
  oilBrush,
  oilFrequency,
  watercolorBleed,
  watercolorFrequency,
  watercolorTable,
  motionRadius,
  glowRadius,
  glowAmount,
  thermalTable,
  infraredMatrix,
  nightMatrix,
  LUT_SIZE,
  PHOTO_PRESETS,
  photoPlacement,
  toneTables,
} from './photo';
import { svgToPng } from './raster';

const W = 64;
const H = 48;

/** Image unie (PNG) produite par resvg. */
function solid(color: string, width = W, height = H) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${color}"/></svg>`;
  return `data:image/png;base64,${svgToPng(svg, { size: Math.max(width, height) }).toString('base64')}`;
}

function photo(patch: Partial<ImageElement> = {}): ImageElement {
  return {
    id: 'photo',
    type: 'image',
    x: 0,
    y: 0,
    width: W,
    height: H,
    rotation: 0,
    opacity: 1,
    src: solid('#cc3322'),
    naturalWidth: W,
    naturalHeight: H,
    fit: 'cover',
    mask: 'none',
    ...patch,
  };
}

function page(el: ImageElement): DesignDoc {
  return {
    version: 1,
    width: W,
    height: H,
    pages: [{ id: 'p', background: { type: 'solid', color: '#ffffff' }, elements: [el] }],
  };
}

/** Couleur du pixel (x, y) de la page rendue. */
function pixel(el: ImageElement, x = W / 2, y = H / 2) {
  const image = new Resvg(renderDesignPage(page(el), 0), {
    font: { loadSystemFonts: false },
  }).render();
  const i = (Math.floor(y) * image.width + Math.floor(x)) * 4;
  return [...image.pixels.subarray(i, i + 3)];
}

describe('retouche photo', () => {
  it('courbes monotones passant par leurs points', () => {
    const curve = curveFunction([
      { x: 0, y: 0 },
      { x: 0.25, y: 0.1 },
      { x: 0.75, y: 0.95 },
      { x: 1, y: 1 },
    ]);
    expect(curve(0.25)).toBeCloseTo(0.1, 5);
    expect(curve(0.75)).toBeCloseTo(0.95, 5);
    let previous = -1;
    for (let i = 0; i <= 100; i++) {
      const y = curve(i / 100);
      expect(y).toBeGreaterThanOrEqual(previous - 1e-9);
      expect(y).toBeLessThanOrEqual(1);
      previous = y;
    }
    expect(curveFunction(undefined)(0.4)).toBe(0.4);
  });

  it('réglages neutres : aucun filtre', () => {
    expect(isNeutral({})).toBe(true);
    expect(isNeutral({ tone: 'color', exposure: 0 })).toBe(true);
    expect(adjustFilter('f', {}, 100)).toBeNull();
    expect(toneTables({})).toBeNull();
    expect(lightTable({})).toBeNull();
    expect(isNeutral({ curves: { rgb: [{ x: 0, y: 0.1 }] } })).toBe(false);
  });

  it('tables de tons croissantes, exposition qui éclaircit', () => {
    const tables = toneTables({ exposure: 1, contrast: 40, fade: 20 })!;
    expect(tables.r).toHaveLength(LUT_SIZE);
    for (let i = 1; i < LUT_SIZE; i++) expect(tables.r[i]).toBeGreaterThanOrEqual(tables.r[i - 1]);
    expect(tables.r[16]).toBeGreaterThan(16 / (LUT_SIZE - 1));
  });

  it('rendu serveur fidèle : négatif, noir et blanc, exposition, ombres sans virage', () => {
    expect(pixel(photo())).toEqual([204, 51, 34]);
    const [r, g, b] = pixel(photo({ adjust: { invert: true } }));
    expect([r, g, b].map((v) => Math.round(v / 4))).toEqual([13, 51, 55]);
    const mono = pixel(photo({ adjust: { tone: 'mono' } }));
    expect(Math.max(...mono) - Math.min(...mono)).toBeLessThanOrEqual(1);
    const bright = pixel(photo({ adjust: { exposure: 1 } }));
    expect(bright[0]).toBeGreaterThan(240);
    // Ombres relevées sur un gris : la couleur reste neutre.
    const gray = pixel(photo({ src: solid('#404040'), adjust: { shadows: 80 } }));
    expect(gray[0]).toBeGreaterThan(70);
    expect(Math.max(...gray) - Math.min(...gray)).toBeLessThanOrEqual(2);
  });

  it('flou et netteté sans halo sur les bords de l’image', () => {
    const blurred = photo({ adjust: { blur: 20, sharpen: 100 } });
    for (const [x, y] of [
      [0, 0],
      [W - 1, H - 1],
      [W / 2, 0],
    ]) {
      const [r, g, b] = pixel(blurred, x, y);
      // Sans normalisation, un coin flou tirerait vers le blanc du fond (écart > 300) ; il ne reste
      // que l'arrondi des calculs sur 8 bits.
      expect(Math.abs(r - 204) + Math.abs(g - 51) + Math.abs(b - 34)).toBeLessThanOrEqual(24);
    }
  });

  it('flou focal : bande nette au centre, haut et bas flous, position déplaçable', () => {
    const stripes = Array.from({ length: H / 4 }, (_, i) =>
      `<rect y="${i * 4}" width="${W}" height="4" fill="${i % 2 ? '#0000ff' : '#ff0000'}"/>`,
    ).join('');
    const src = `data:image/png;base64,${svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${stripes}</svg>`,
      { size: W },
    ).toString('base64')}`;
    const focal = photo({ src, adjust: { tiltShift: 100, tiltPosition: 50, tiltWidth: 20 } });
    // Bande nette : la rayure rouge du centre reste pure.
    const center = pixel(focal, W / 2, 25);
    expect(center[0]).toBeGreaterThan(200);
    expect(center[2]).toBeLessThan(60);
    // Haut flou : rouge et bleu se mélangent.
    const top = pixel(focal, W / 2, 5);
    expect(top[0]).toBeGreaterThan(60);
    expect(top[2]).toBeGreaterThan(60);
    // Bande déplacée en haut : le haut redevient net, le centre devient flou.
    const moved = photo({ src, adjust: { tiltShift: 100, tiltPosition: 12, tiltWidth: 20 } });
    const movedTop = pixel(moved, W / 2, 5);
    expect(Math.max(movedTop[0], movedTop[2])).toBeGreaterThan(200);
    expect(Math.min(movedTop[0], movedTop[2])).toBeLessThan(60);
    const movedCenter = pixel(moved, W / 2, 25);
    expect(movedCenter[0]).toBeGreaterThan(60);
    expect(movedCenter[2]).toBeGreaterThan(60);
    // Bornes du contrat serveur.
    expect(designDocSchema.safeParse(page(focal)).success).toBe(true);
    for (const adjust of [{ tiltShift: 101 }, { tiltPosition: 120 }, { tiltWidth: 95 }, { tiltWidth: 2 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ tiltPosition: 20, tiltWidth: 40 })).toBe(true);
    expect(isNeutral({ tiltShift: 10 })).toBe(false);
  });

  it('glitch : franges rouge et jaune sur un bord franc, tranche déplacée', () => {
    const edge = `data:image/png;base64,${svgToPng(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W / 2}" height="${H}" fill="#ffffff"/><rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#000000"/></svg>`,
      { size: W },
    ).toString('base64')}`;
    const glitched = photo({ src: edge, adjust: { glitch: 100 } });
    // Juste à droite du bord, hors tranche : seul le canal rouge décalé arrive.
    const right = pixel(glitched, W / 2, H / 2);
    expect(right[0]).toBeGreaterThan(150);
    expect(right[1]).toBeLessThan(80);
    expect(right[2]).toBeLessThan(80);
    // Juste à gauche du bord : le bleu est parti, il reste une frange jaune.
    const left = pixel(glitched, W / 2 - 1, H / 2);
    expect(left[0]).toBeGreaterThan(150);
    expect(left[1]).toBeGreaterThan(150);
    expect(left[2]).toBeLessThan(80);
    // Dans la tranche haute (18 à 25 % de la hauteur), la photo entière a glissé :
    // le blanc dépasse le bord, vert compris, contrairement au centre.
    const slice = pixel(glitched, W / 2 + 1, Math.floor(H * 0.21));
    expect(slice[1]).toBeGreaterThan(150);
    // Loin du bord, rien ne change.
    expect(pixel(glitched, 4, H / 2)).toEqual([255, 255, 255]);
    expect(pixel(glitched, W - 4, H / 2)).toEqual([0, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(glitched)).success).toBe(true);
    for (const adjust of [{ glitch: 101 }, { glitch: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ glitch: 0 })).toBe(true);
    expect(isNeutral({ glitch: 10 })).toBe(false);
  });

  it('postérisation : niveaux francs par canal, rendu affiche', () => {
    expect(posterizeLevels(0)).toBe(14);
    expect(posterizeLevels(50)).toBe(8);
    expect(posterizeLevels(100)).toBe(2);
    // Couleur source #7a3c96 : à 100, deux niveaux, chaque canal bascule à 0 ou 255.
    const strong = photo({ src: solid('#7a3c96'), adjust: { posterize: 100 } });
    expect(pixel(strong)).toEqual([0, 0, 255]);
    // À 50, huit niveaux : 122, 60 et 150 tombent sur 3/7, 1/7 et 4/7 de 255.
    const mid = photo({ src: solid('#7a3c96'), adjust: { posterize: 50 } });
    const [r, g, b] = pixel(mid);
    expect(Math.abs(r - 109)).toBeLessThanOrEqual(2);
    expect(Math.abs(g - 36)).toBeLessThanOrEqual(2);
    expect(Math.abs(b - 146)).toBeLessThanOrEqual(2);
    // Sans réglage, la couleur d'origine reste intacte.
    expect(pixel(photo({ src: solid('#7a3c96') }))).toEqual([122, 60, 150]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(strong)).success).toBe(true);
    for (const adjust of [{ posterize: 101 }, { posterize: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ posterize: 0 })).toBe(true);
    expect(isNeutral({ posterize: 10 })).toBe(false);
  });

  it('pixellisation : mosaïque de carrés, détail fin absorbé, bords couverts', () => {
    expect(pixelateCell(1000, 100)).toBeCloseTo(120);
    expect(pixelateCell(1000, 0)).toBeCloseTo(12);
    // Moitié rouge, moitié bleue, petit carré vert dans le coin : à 100, le carré de
    // mosaïque (12 % de 64, soit 7,68 px) échantillonne son centre, le détail vert
    // hors centre disparaît et les coins restent couverts par la couleur du carré.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#ff0000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#0000ff"/>` +
      `<rect width="3" height="3" fill="#00ff00"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const mosaic = photo({ src, adjust: { pixelate: 100 } });
    expect(pixel(mosaic, 1, 1)).toEqual([255, 0, 0]);
    expect(pixel(mosaic, W - 2, H - 2)).toEqual([0, 0, 255]);
    expect(pixel(mosaic, 1, H - 2)).toEqual([255, 0, 0]);
    // Sans réglage, le détail vert du coin reste visible.
    expect(pixel(photo({ src }), 1, 1)).toEqual([0, 255, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(mosaic)).success).toBe(true);
    for (const adjust of [{ pixelate: 101 }, { pixelate: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ pixelate: 0 })).toBe(true);
    expect(isNeutral({ pixelate: 10 })).toBe(false);
  });

  it('croquis : contours noirs sur papier blanc, zones plates blanches', () => {
    expect(sketchGain(0)).toBeCloseTo(1.5);
    expect(sketchGain(100)).toBeCloseTo(5);
    // Moitié noire, moitié blanche, carré rouge : à 100, les zones plates passent au
    // blanc papier et la frontière comme le bord du carré deviennent des traits noirs.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#000000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#ffffff"/>` +
      `<rect x="8" y="8" width="16" height="16" fill="#ff0000"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const drawn = photo({ src, adjust: { sketch: 100 } });
    const flat = pixel(drawn, 4, H - 4);
    expect(flat[0]).toBeGreaterThan(240);
    expect(flat[1]).toBeGreaterThan(240);
    const inside = pixel(drawn, 16, 16);
    expect(inside[0]).toBeGreaterThan(240);
    const border = pixel(drawn, W / 2 - 1, H - 8);
    expect(border[0]).toBeLessThan(60);
    const squareEdge = pixel(drawn, 8, 16);
    expect(squareEdge[0]).toBeLessThan(60);
    // Sans réglage, la moitié noire reste noire.
    expect(pixel(photo({ src }), 4, H - 4)).toEqual([0, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(drawn)).success).toBe(true);
    for (const adjust of [{ sketch: 101 }, { sketch: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ sketch: 0 })).toBe(true);
    expect(isNeutral({ sketch: 10 })).toBe(false);
  });

  it('relief : photo gravée en gris, sillon sombre sur les contours', () => {
    expect(embossGain(0)).toBeCloseTo(0.5);
    expect(embossGain(100)).toBeCloseTo(2);
    // Moitié noire, moitié blanche, carré rouge : à 100, les zones plates gardent
    // leur ton en gris (noir 0, blanc clair, rouge en gris moyen), et la frontière
    // creuse un sillon sombre côté clair.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#000000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#ffffff"/>` +
      `<rect x="8" y="8" width="16" height="16" fill="#ff0000"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const carved = photo({ src, adjust: { emboss: 100 } });
    expect(pixel(carved, 4, H - 4)[0]).toBeLessThan(10);
    expect(pixel(carved, W - 4, H - 4)[0]).toBeGreaterThan(240);
    const inside = pixel(carved, 16, 16);
    expect(inside[0]).toBeGreaterThan(35);
    expect(inside[0]).toBeLessThan(75);
    expect(Math.abs(inside[0] - inside[1])).toBeLessThan(3);
    expect(Math.abs(inside[1] - inside[2])).toBeLessThan(3);
    const groove = pixel(carved, W / 2 + 1, H - 8);
    expect(groove[0]).toBeLessThan(170);
    // Sans réglage, le carré reste rouge.
    expect(pixel(photo({ src }), 16, 16)).toEqual([255, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(carved)).success).toBe(true);
    for (const adjust of [{ emboss: 101 }, { emboss: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ emboss: 0 })).toBe(true);
    expect(isNeutral({ emboss: 10 })).toBe(false);
  });

  it('solarisation : tons clairs inversés, ombres en place', () => {
    const table = solarizeTable(100);
    expect(table).toHaveLength(33);
    expect(table[0]).toBe(0);
    expect(table[8]).toBeCloseTo(0.25);
    expect(table[32]).toBe(0);
    expect(solarizeTable(0)[32]).toBe(1);
    // Noir, gris sombre, blanc, rouge : à 100 le blanc passe au noir, le gris
    // sombre reste, le rouge vif perd son canal rouge et gagne les autres.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 4}" height="${H}" fill="#000000"/>` +
      `<rect x="${W / 4}" width="${W / 4}" height="${H}" fill="#404040"/>` +
      `<rect x="${W / 2}" width="${W / 4}" height="${H}" fill="#ffffff"/>` +
      `<rect x="${(3 * W) / 4}" width="${W / 4}" height="${H}" fill="#ff0000"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const solar = photo({ src, adjust: { solarize: 100 } });
    expect(pixel(solar, 4, H / 2)[0]).toBeLessThan(10);
    expect(pixel(solar, W / 4 + 4, H / 2)[0]).toBeGreaterThan(50);
    expect(pixel(solar, W / 4 + 4, H / 2)[0]).toBeLessThan(80);
    expect(pixel(solar, W / 2 + 4, H / 2)[0]).toBeLessThan(10);
    const red = pixel(solar, (3 * W) / 4 + 4, H / 2);
    expect(red[0]).toBeLessThan(10);
    expect(red[1]).toBeLessThan(10);
    // Sans réglage, le blanc reste blanc et le rouge reste rouge.
    expect(pixel(photo({ src }), W / 2 + 4, H / 2)).toEqual([255, 255, 255]);
    expect(pixel(photo({ src }), (3 * W) / 4 + 4, H / 2)).toEqual([255, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(solar)).success).toBe(true);
    for (const adjust of [{ solarize: 101 }, { solarize: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ solarize: 0 })).toBe(true);
    expect(isNeutral({ solarize: 10 })).toBe(false);
  });

  it('seuil : noir pur et blanc pur, aucun gris à pleine force', () => {
    const table = thresholdTable();
    expect(table).toHaveLength(33);
    expect(table[0]).toBe(0);
    expect(table[15]).toBe(0);
    expect(table[16]).toBe(1);
    expect(table[32]).toBe(1);
    // Noir, gris sombre, gris clair, rouge vif : la luminance décide, le rouge
    // vif part au noir malgré son canal saturé, aucun gris ne subsiste.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 4}" height="${H}" fill="#000000"/>` +
      `<rect x="${W / 4}" width="${W / 4}" height="${H}" fill="#404040"/>` +
      `<rect x="${W / 2}" width="${W / 4}" height="${H}" fill="#c0c0c0"/>` +
      `<rect x="${(3 * W) / 4}" width="${W / 4}" height="${H}" fill="#ff0000"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const stamped = photo({ src, adjust: { threshold: 100 } });
    expect(pixel(stamped, 4, H / 2)).toEqual([0, 0, 0]);
    expect(pixel(stamped, W / 4 + 4, H / 2)).toEqual([0, 0, 0]);
    expect(pixel(stamped, W / 2 + 4, H / 2)).toEqual([255, 255, 255]);
    expect(pixel(stamped, (3 * W) / 4 + 4, H / 2)).toEqual([0, 0, 0]);
    // À mi-force, le gris clair reste entre son ton et le blanc pur.
    const half = pixel(photo({ src, adjust: { threshold: 50 } }), W / 2 + 4, H / 2)[0];
    expect(half).toBeGreaterThan(192);
    expect(half).toBeLessThan(255);
    // Sans réglage, les gris restent gris.
    expect(pixel(photo({ src }), W / 2 + 4, H / 2)).toEqual([192, 192, 192]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(stamped)).success).toBe(true);
    for (const adjust of [{ threshold: 101 }, { threshold: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ threshold: 0 })).toBe(true);
    expect(isNeutral({ threshold: 10 })).toBe(false);
  });

  it('tranches décalées : bandes verticales glissées en alternance', () => {
    expect(spliceShift(200, 100)).toBeCloseTo(11);
    expect(spliceShift(200, 50)).toBeCloseTo(5.5);
    // Haut rouge, bas bleu, frontière franche au milieu. À pleine force la
    // première tranche descend (le rouge passe sous la frontière) et la
    // deuxième monte (le bleu passe au dessus), sans trou aux bords.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W}" height="${H / 2}" fill="#ff0000"/>` +
      `<rect y="${H / 2}" width="${W}" height="${H / 2}" fill="#0000ff"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const spliced = photo({ src, adjust: { splice: 100 } });
    expect(pixel(spliced, 4, H / 2 + 2)).toEqual([255, 0, 0]);
    expect(pixel(spliced, 12, H / 2 - 3)).toEqual([0, 0, 255]);
    // Loin de la frontière et aux bords, la photo reste pleine.
    expect(pixel(spliced, 4, 2)).toEqual([255, 0, 0]);
    expect(pixel(spliced, 12, H - 3)).toEqual([0, 0, 255]);
    // Sans réglage, la frontière reste droite.
    expect(pixel(photo({ src }), 4, H / 2 + 2)).toEqual([0, 0, 255]);
    expect(pixel(photo({ src }), 12, H / 2 - 3)).toEqual([255, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(spliced)).success).toBe(true);
    for (const adjust of [{ splice: 101 }, { splice: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ splice: 0 })).toBe(true);
    expect(isNeutral({ splice: 10 })).toBe(false);
  });

  it('lignes télé : bandes horizontales sombres répétées', () => {
    expect(scanlineSpacing(1000)).toBeCloseTo(12);
    expect(scanlineSpacing(64)).toBe(4);
    expect(scanlineShade(100)).toBeCloseTo(0.25);
    expect(scanlineShade(0)).toBe(1);
    // Photo unie rouge : à pleine force, une bande sur deux est assombrie au
    // quart, l'autre garde la couleur d'origine, jusqu'au bas du cadre.
    const tv = photo({ adjust: { scanlines: 100 } });
    expect(pixel(tv, 32, 1)).toEqual([51, 12, 8]);
    expect(pixel(tv, 32, 3)).toEqual([204, 51, 34]);
    expect(pixel(tv, 32, 41)).toEqual([51, 12, 8]);
    expect(pixel(tv, 32, 43)).toEqual([204, 51, 34]);
    // Sans réglage, la photo reste unie.
    expect(pixel(photo(), 32, 1)).toEqual([204, 51, 34]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(tv)).success).toBe(true);
    for (const adjust of [{ scanlines: 101 }, { scanlines: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ scanlines: 0 })).toBe(true);
    expect(isNeutral({ scanlines: 10 })).toBe(false);
  });

  it('trame de points : le point grandit avec l’obscurité', () => {
    expect(halftoneCell(1000)).toBeCloseTo(28);
    expect(halftoneCell(64)).toBe(6);
    // Photo grise unie : centre de cellule noir, coin blanc, répété partout.
    const gray = photo({ src: solid('#808080'), adjust: { halftone: 100 } });
    expect(pixel(gray, 3, 3)).toEqual([0, 0, 0]);
    expect(pixel(gray, 0, 0)).toEqual([255, 255, 255]);
    expect(pixel(gray, 27, 27)).toEqual([0, 0, 0]);
    expect(pixel(gray, 24, 24)).toEqual([255, 255, 255]);
    // Noir plein sans trou blanc, blanc plein sans point.
    const black = photo({ src: solid('#000000'), adjust: { halftone: 100 } });
    expect(pixel(black, 0, 0)).toEqual([0, 0, 0]);
    const white = photo({ src: solid('#ffffff'), adjust: { halftone: 100 } });
    expect(pixel(white, 3, 3)).toEqual([255, 255, 255]);
    // Sans réglage, la photo reste unie.
    expect(pixel(photo({ src: solid('#808080') }), 3, 3)).toEqual([128, 128, 128]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(gray)).success).toBe(true);
    for (const adjust of [{ halftone: 101 }, { halftone: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ halftone: 0 })).toBe(true);
    expect(isNeutral({ halftone: 10 })).toBe(false);
  });

  it('ondulation : la frontière ondule des deux côtés, coins pleins', () => {
    expect(warpScale(1000, 100)).toBeCloseTo(180);
    expect(warpScale(1000, 50)).toBeCloseTo(90);
    expect(warpFrequency(64)).toBeCloseTo(0.0344, 3);
    // Gauche rouge, droite bleue, frontière franche au milieu. À pleine
    // force le rouge déborde à droite sur certaines lignes et le bleu
    // rentre à gauche sur d'autres, sans trou aux coins.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#ff0000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#0000ff"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const warped = photo({ src, adjust: { warp: 100 } });
    expect(pixel(warped, 33, 1)).toEqual([255, 0, 0]);
    expect(pixel(warped, 31, 8)).toEqual([0, 0, 255]);
    expect(pixel(warped, 0, 0)).toEqual([255, 0, 0]);
    expect(pixel(warped, W - 1, H - 1)).toEqual([0, 0, 255]);
    // Sans réglage, la frontière reste droite.
    expect(pixel(photo({ src }), 33, 1)).toEqual([0, 0, 255]);
    expect(pixel(photo({ src }), 31, 8)).toEqual([255, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(warped)).success).toBe(true);
    for (const adjust of [{ warp: 101 }, { warp: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ warp: 0 })).toBe(true);
    expect(isNeutral({ warp: 10 })).toBe(false);
  });

  it("peinture à l'huile : aplats francs et frontière en coups de pinceau", () => {
    expect(oilLevels(0)).toBe(12);
    expect(oilLevels(100)).toBe(6);
    expect(oilBrush(1000, 100)).toBeCloseTo(45);
    expect(oilBrush(1000, 50)).toBeCloseTo(22.5);
    expect(oilFrequency(64)).toBeCloseTo(0.2188, 3);
    // Couleur franche : à pleine force chaque canal tombe sur un aplat
    // exact de la table à six niveaux, sans couleur inventée.
    const solidOil = photo({ adjust: { oilPaint: 100 } });
    expect(pixel(solidOil)).toEqual([204, 51, 0]);
    // Gauche rouge, droite bleue : la frontière tremble en tons francs
    // intermédiaires au lieu de rester une ligne droite, coins pleins.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#ff0000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#0000ff"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const painted = photo({ src, adjust: { oilPaint: 100 } });
    expect(pixel(painted, 32, 8)).toEqual([255, 0, 0]);
    expect(pixel(painted, 0, 0)).toEqual([255, 0, 0]);
    expect(pixel(painted, W - 1, H - 1)).toEqual([0, 0, 255]);
    // Sans réglage, la frontière reste droite et franche.
    expect(pixel(photo({ src }), 32, 8)).toEqual([0, 0, 255]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(painted)).success).toBe(true);
    for (const adjust of [{ oilPaint: 101 }, { oilPaint: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ oilPaint: 0 })).toBe(true);
    expect(isNeutral({ oilPaint: 10 })).toBe(false);
  });

  it('aquarelle : lavis qui bave et tons remontés vers le papier', () => {
    expect(watercolorBleed(1000, 100)).toBeCloseTo(60);
    expect(watercolorBleed(1000, 50)).toBeCloseTo(30);
    expect(watercolorFrequency(64)).toBeCloseTo(0.0938, 3);
    const table = watercolorTable(100);
    expect(table[0]).toBe(0);
    expect(table[8]).toBe(1);
    expect(table[4]).toBeGreaterThan(0.6);
    // Couleur franche : à pleine force les tons remontent vers le papier
    // clair, chaque canal relevé depuis #cc3322, aucune couleur inventée.
    const [r, g, b] = pixel(photo({ adjust: { watercolor: 100 } }));
    expect(r).toBeGreaterThan(204);
    expect(g).toBeGreaterThan(51);
    expect(b).toBeGreaterThan(34);
    // Gauche rouge, droite bleue : le rouge bave au-delà de la frontière
    // droite, coins pleins ; sans réglage la frontière reste franche.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#ff0000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#0000ff"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const painted = photo({ src, adjust: { watercolor: 100 } });
    const bled = Array.from({ length: H }, (_, y) =>
      Array.from({ length: W / 2 }, (_, i) => pixel(painted, W / 2 + i, y)),
    )
      .flat()
      .some(([pr, , pb]) => pr > 150 && pb < 100);
    expect(bled).toBe(true);
    expect(pixel(painted, 0, 0)).toEqual([255, 0, 0]);
    expect(pixel(painted, W - 1, H - 1)).toEqual([0, 0, 255]);
    const plain = photo({ src });
    expect(pixel(plain, W / 2, 8)).toEqual([0, 0, 255]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(painted)).success).toBe(true);
    for (const adjust of [{ watercolor: 101 }, { watercolor: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ watercolor: 0 })).toBe(true);
    expect(isNeutral({ watercolor: 10 })).toBe(false);
  });

  it('flou de mouvement : traînée horizontale, lignes horizontales franches', () => {
    expect(motionRadius(1000, 100)).toBeCloseTo(70);
    expect(motionRadius(1000, 50)).toBeCloseTo(35);
    // Gauche rouge, droite bleue : la frontière verticale traîne, le rouge
    // entre dans la moitié bleue près de la frontière, les coins restent
    // pleins ; sans réglage la frontière reste franche.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W / 2}" height="${H}" fill="#ff0000"/>` +
      `<rect x="${W / 2}" width="${W / 2}" height="${H}" fill="#0000ff"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const moved = photo({ src, adjust: { motionBlur: 100 } });
    const [r, , b] = pixel(moved, W / 2 + 2, 8);
    expect(r).toBeGreaterThan(40);
    expect(b).toBeGreaterThan(40);
    expect(pixel(moved, 0, 0)).toEqual([255, 0, 0]);
    expect(pixel(moved, W - 1, H - 1)).toEqual([0, 0, 255]);
    // Haut rouge, bas bleu : la frontière horizontale reste franche, le
    // flou ne traîne qu'à l'horizontale.
    const svgH =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W}" height="${H / 2}" fill="#ff0000"/>` +
      `<rect y="${H / 2}" width="${W}" height="${H / 2}" fill="#0000ff"/></svg>`;
    const srcH = `data:image/png;base64,${svgToPng(svgH, { size: W }).toString('base64')}`;
    const movedH = photo({ src: srcH, adjust: { motionBlur: 100 } });
    expect(pixel(movedH, 8, H / 2 - 1)).toEqual([255, 0, 0]);
    expect(pixel(movedH, 8, H / 2)).toEqual([0, 0, 255]);
    expect(pixel(photo({ src }), W / 2, 8)).toEqual([0, 0, 255]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(moved)).success).toBe(true);
    for (const adjust of [{ motionBlur: 101 }, { motionBlur: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ motionBlur: 0 })).toBe(true);
    expect(isNeutral({ motionBlur: 10 })).toBe(false);
  });

  it('halo lumineux : les tons clairs rayonnent, les ombres restent en place', () => {
    expect(glowRadius(1000, 100)).toBeCloseTo(45);
    expect(glowRadius(1000, 50)).toBeCloseTo(22.5);
    expect(glowAmount(100)).toBeCloseTo(0.85);
    expect(glowAmount(0)).toBe(0);
    // Carré rouge vif sur fond noir : le halo teinte le noir près du bord,
    // le fond lointain reste noir, le centre reste rouge ; sans réglage le
    // bord reste franc et le noir intact.
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
      `<rect width="${W}" height="${H}" fill="#000000"/>` +
      `<rect x="24" y="16" width="16" height="16" fill="#ff0000"/></svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const lit = photo({ src, adjust: { glow: 100 } });
    const [haloR, haloG, haloB] = pixel(lit, 21, 24);
    expect(haloR).toBeGreaterThan(30);
    expect(haloG).toBeLessThan(20);
    expect(haloB).toBeLessThan(20);
    expect(pixel(lit, 2, 2)).toEqual([0, 0, 0]);
    expect(pixel(lit, 32, 24)).toEqual([255, 0, 0]);
    expect(pixel(photo({ src }), 21, 24)).toEqual([0, 0, 0]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(lit)).success).toBe(true);
    for (const adjust of [{ glow: 101 }, { glow: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ glow: 0 })).toBe(true);
    expect(isNeutral({ glow: 10 })).toBe(false);
  });

  it('thermique : la luminance traverse la palette vert profond, vert, ambre, crème', () => {
    expect(thermalTable(0)).toHaveLength(17);
    expect(thermalTable(1)[0]).toBeCloseTo(35 / 255, 3);
    expect(thermalTable(0)[16]).toBe(1);
    // Quatre bandes grises : noir, gris moyen, gris clair, blanc. À pleine
    // force, noir en vert profond, gris moyen en vert dominant, gris clair
    // en ambre, blanc en crème ; sans réglage le gris reste gris.
    const bands = ['#000000', '#808080', '#d2d2d2', '#ffffff']
      .map((fill, i) => `<rect x="${i * 16}" width="16" height="${H}" fill="${fill}"/>`)
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bands}</svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const hot = photo({ src, adjust: { thermal: 100 } });
    const dark = pixel(hot, 8, 24);
    expect(dark[1]).toBeGreaterThan(dark[0]);
    expect(Math.max(...dark)).toBeLessThan(60);
    const mid = pixel(hot, 24, 24);
    expect(mid[1]).toBeGreaterThan(140);
    expect(mid[1]).toBeGreaterThan(mid[0] + 60);
    const amber = pixel(hot, 40, 24);
    expect(amber[0]).toBeGreaterThan(220);
    expect(amber[1]).toBeGreaterThan(140);
    expect(amber[1]).toBeLessThan(210);
    expect(amber[2]).toBeLessThan(90);
    const cream = pixel(hot, 56, 24);
    expect(cream[0]).toBeGreaterThan(240);
    expect(cream[2]).toBeGreaterThan(200);
    expect(pixel(photo({ src }), 24, 24)).toEqual([128, 128, 128]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(hot)).success).toBe(true);
    for (const adjust of [{ thermal: 101 }, { thermal: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ thermal: 0 })).toBe(true);
    expect(isNeutral({ thermal: 10 })).toBe(false);
  });

  it('infrarouge : le feuillage vire au rouge ambre, le ciel au turquoise, les rouges au bleu violet', () => {
    expect(infraredMatrix(0)[0]).toBe(1);
    expect(infraredMatrix(100)[1]).toBeCloseTo(1.15, 5);
    // Trois bandes : feuillage vert, ciel bleu, tissu rouge. À pleine force,
    // le vert devient rouge dominant, le bleu glisse au turquoise (vert et
    // bleu devant, rouge derrière), le rouge passe au bleu violet ; sans
    // réglage les couleurs restent intactes.
    const bands = ['#228b22', '#468cdc', '#c81e1e']
      .map((fill, i) => `<rect x="${i * 21}" width="21" height="${H}" fill="${fill}"/>`)
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bands}</svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const ir = photo({ src, adjust: { infrared: 100 } });
    const foliage = pixel(ir, 10, 24);
    expect(foliage[0]).toBeGreaterThan(130);
    expect(foliage[0]).toBeGreaterThan(foliage[1] + 50);
    expect(foliage[0]).toBeGreaterThan(foliage[2] + 60);
    const sky = pixel(ir, 31, 24);
    expect(sky[1]).toBeGreaterThan(sky[0]);
    expect(sky[2]).toBeGreaterThan(sky[0]);
    const cloth = pixel(ir, 52, 24);
    expect(cloth[2]).toBeGreaterThan(100);
    expect(cloth[2]).toBeGreaterThan(cloth[0] + 60);
    expect(pixel(photo({ src }), 10, 24)).toEqual([34, 139, 34]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(ir)).success).toBe(true);
    for (const adjust of [{ infrared: 101 }, { infrared: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ infrared: 0 })).toBe(true);
    expect(isNeutral({ infrared: 10 })).toBe(false);
  });

  it('nuit américaine : le jour devient une nuit bleutée, les tons chauds reculent', () => {
    expect(nightMatrix(0)[0]).toBe(1);
    expect(nightMatrix(100)[12]).toBeCloseTo(0.65, 5);
    // Trois bandes : ciel clair, mur chaud, feuillage. À pleine force, le
    // ciel devient bleu dominant et plus sombre, le mur chaud perd son
    // rouge, le feuillage glisse au bleu vert ; sans réglage rien ne bouge.
    const bands = ['#d9e6f2', '#c86a3a', '#3a7d44']
      .map((fill, i) => `<rect x="${i * 21}" width="21" height="${H}" fill="${fill}"/>`)
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${bands}</svg>`;
    const src = `data:image/png;base64,${svgToPng(svg, { size: W }).toString('base64')}`;
    const night = photo({ src, adjust: { night: 100 } });
    const sky = pixel(night, 10, 24);
    expect(sky[2]).toBeGreaterThan(sky[0] + 80);
    expect(sky[0]).toBeLessThan(130);
    const wall = pixel(night, 31, 24);
    expect(wall[0]).toBeLessThan(100);
    expect(wall[2]).toBeGreaterThanOrEqual(wall[0]);
    const foliage = pixel(night, 52, 24);
    expect(foliage[2]).toBeGreaterThan(foliage[1]);
    expect(foliage[1]).toBeGreaterThan(foliage[0]);
    expect(pixel(photo({ src }), 31, 24)).toEqual([200, 106, 58]);
    // Bornes du contrat serveur (plage partagée 0 à 100).
    expect(designDocSchema.safeParse(page(night)).success).toBe(true);
    for (const adjust of [{ night: 101 }, { night: -1 }]) {
      expect(designDocSchema.safeParse(page(photo({ adjust }))).success).toBe(false);
    }
    expect(isNeutral({ night: 0 })).toBe(true);
    expect(isNeutral({ night: 10 })).toBe(false);
  });

  it('détourage : masque appliqué, contour autour de la forme visible', () => {
    const mask = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><rect x="16" y="12" width="32" height="24" fill="#fff"/></svg>`;
    const cutout = `data:image/png;base64,${svgToPng(mask, { size: W, background: '#000000' }).toString('base64')}`;
    expect(pixel(photo({ cutout }), 4, 4)).toEqual([255, 255, 255]);
    expect(pixel(photo({ cutout }))).toEqual([204, 51, 34]);
    const outlined = photo({ cutout, outline: { color: '#0000ff', width: 3 } });
    const edge = pixel(outlined, 14, 24);
    expect(edge[2]).toBeGreaterThan(200);
    expect(edge[0]).toBeLessThan(60);
  });

  it('recadrage et redressement : le cadre reste couvert', () => {
    const cropped = photoPlacement({
      width: 100,
      height: 100,
      naturalWidth: 400,
      naturalHeight: 200,
      fit: 'cover',
      crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
    });
    expect(cropped.region).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(cropped.image.x).toBe(-100);
    expect(cropped.image.width).toBe(200);

    const tilted = photoPlacement({
      width: 300,
      height: 200,
      naturalWidth: 300,
      naturalHeight: 200,
      fit: 'cover',
      straighten: 10,
    });
    // Agrandissement minimal pour une image aux proportions du cadre : cos θ + sin θ × rapport.
    const a = (10 * Math.PI) / 180;
    expect(tilted.zoom).toBeCloseTo(Math.cos(a) + Math.sin(a) * 1.5, 3);
  });

  it('effets : région de filtre explicite autour de la forme', () => {
    const filter = effectsFilter(
      'fx',
      { color: '#fff', width: 6 },
      { color: '#f00', size: 10, opacity: 0.5 },
      {
        width: 200,
        height: 100,
      },
    )!;
    expect(filter).toContain('filterUnits="userSpaceOnUse"');
    expect(filter).toContain('feMorphology');
    expect(effectsFilter('fx', null, null, { width: 1, height: 1 })).toBeNull();
  });

  it('préréglages : tous valides et tous rendus', () => {
    for (const preset of PHOTO_PRESETS) {
      const el = photo({ adjust: preset.adjust });
      expect(designDocSchema.safeParse(page(el)).success).toBe(true);
      expect(() => renderDesignPage(page(el), 0)).not.toThrow();
    }
  });

  it('schéma : bornes, recadrage dans l’image, masque PNG', () => {
    const ok = photo({
      adjust: {
        exposure: 1.5,
        curves: { rgb: [{ x: 0.5, y: 0.6 }] },
        duotone: ['#000000', '#ffffff'],
      },
      crop: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      straighten: -12,
      blend: 'luminosity',
      outline: { color: '#ffffff', width: 4 },
    });
    expect(designDocSchema.safeParse(page(ok)).success).toBe(true);
    const bad = [
      photo({ adjust: { exposure: 5 } }),
      photo({ crop: { x: 0.5, y: 0, width: 0.8, height: 1 } }),
      photo({ straighten: 60 }),
      photo({ cutout: solid('#000').replace('image/png', 'image/jpeg') }),
    ];
    for (const el of bad) expect(designDocSchema.safeParse(page(el)).success).toBe(false);
  });

  it('PDF : une photo retouchée fait tramer la page', () => {
    expect(pageNeedsRaster(page(photo()).pages[0])).toBe(false);
    expect(pageNeedsRaster(page(photo({ adjust: { contrast: 10 } })).pages[0])).toBe(true);
    expect(
      pageNeedsRaster(page(photo({ crop: { x: 0, y: 0, width: 0.5, height: 1 } })).pages[0]),
    ).toBe(false);
  });
});
