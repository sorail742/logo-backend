import { pageNeedsRaster, renderDesignPage, textLines } from './design';
import { designDocSchema, type DesignDoc, type TextElement } from './design-doc';
import { designToPdf } from './design-pdf';
import { svgToPng } from './raster';

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function text(patch: Partial<TextElement> = {}): TextElement {
  return {
    id: 'title',
    type: 'text',
    x: 80,
    y: 120,
    width: 900,
    height: 120,
    rotation: 0,
    opacity: 1,
    text: 'Journée portes ouvertes',
    fontId: 'anton',
    fontWeight: 400,
    fontSize: 96,
    letterSpacing: 0.02,
    lineHeight: 1.1,
    align: 'center',
    uppercase: true,
    fill: {
      type: 'linear',
      angle: 0,
      stops: [
        { offset: 0, color: '#0b3d91' },
        { offset: 1, color: '#ce1126' },
      ],
    },
    lines: ['JOURNÉE PORTES', 'OUVERTES'],
    ...patch,
  };
}

function doc(patch: Partial<DesignDoc> = {}): DesignDoc {
  return {
    version: 1,
    width: 1080,
    height: 1080,
    pages: [
      {
        id: 'p1',
        background: { type: 'solid', color: '#fdf6ec' },
        elements: [
          {
            id: 'bg',
            type: 'shape',
            shape: 'blob',
            seed: 4,
            x: -100,
            y: 600,
            width: 700,
            height: 600,
            rotation: 12,
            opacity: 0.9,
            fill: { type: 'solid', color: '#f4b400' },
          },
          text(),
          text({
            id: 'arc',
            text: 'Kaloum · Conakry',
            y: 420,
            height: 160,
            curve: 40,
            lines: undefined,
            fontId: 'montserrat',
            fontWeight: 700,
            fontSize: 48,
            uppercase: false,
            fill: { type: 'solid', color: '#111827' },
          }),
          {
            id: 'icon',
            type: 'icon',
            iconId: 'heart',
            node: [
              [
                'path',
                {
                  d: 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5',
                },
              ],
            ],
            x: 480,
            y: 640,
            width: 120,
            height: 120,
            rotation: 0,
            opacity: 1,
            color: '#ce1126',
            strokeWidth: 2,
          },
          {
            id: 'photo',
            type: 'image',
            src: PNG_1PX,
            naturalWidth: 1,
            naturalHeight: 1,
            x: 760,
            y: 700,
            width: 240,
            height: 240,
            rotation: 0,
            opacity: 1,
            fit: 'cover',
            mask: 'circle',
          },
        ],
      },
    ],
    ...patch,
  };
}

describe('rendu serveur des créations du Studio', () => {
  it('valide le document partagé avec l’éditeur', () => {
    expect(designDocSchema.safeParse(doc()).success).toBe(true);
    const bad = doc();
    (bad.pages[0].elements[1] as TextElement).fontId = 'comic-sans';
    expect(designDocSchema.safeParse(bad).success).toBe(false);
  });

  it('conserve la provenance PDF d’une page importée, bornée', () => {
    const imported = doc();
    imported.pages[0].source = { kind: 'pdf', name: 'Flyer boutique', page: 2 };
    const parsed = designDocSchema.safeParse(imported);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.pages[0].source).toEqual({ kind: 'pdf', name: 'Flyer boutique', page: 2 });
    const badPage = doc();
    badPage.pages[0].source = { kind: 'pdf', name: 'Flyer', page: 0 };
    expect(designDocSchema.safeParse(badPage).success).toBe(false);
    const badName = doc();
    badName.pages[0].source = { kind: 'pdf', name: 'x'.repeat(161), page: 1 };
    expect(designDocSchema.safeParse(badName).success).toBe(false);
  });

  it('conserve le groupId des éléments groupés (Studio)', () => {
    const grouped = doc();
    (grouped.pages[0].elements[1] as TextElement).groupId = 'a1b2c3d4e5f6';
    (grouped.pages[0].elements[2] as TextElement).groupId = 'a1b2c3d4e5f6';
    const parsed = designDocSchema.safeParse(grouped);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.pages[0].elements[1].groupId).toBe('a1b2c3d4e5f6');
      expect(parsed.data.pages[0].elements[2].groupId).toBe('a1b2c3d4e5f6');
    }
    const bad = doc();
    (bad.pages[0].elements[1] as TextElement).groupId = 'x'.repeat(41);
    expect(designDocSchema.safeParse(bad).success).toBe(false);
  });

  it('transparence et fusion importées du PDF : bornées, rendues, page tramée', () => {
    const imported = doc();
    imported.pages[0].elements = [
      {
        id: 'veil', type: 'shape', shape: 'rect', x: 0, y: 0, width: 1080, height: 400,
        rotation: 0, opacity: 0.4, blend: 'multiply', fill: { type: 'solid', color: '#0f766e' },
      },
      text({ opacity: 0.5, blend: 'multiply' }),
    ];
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain('opacity="0.4"');
    expect(svg).toContain('opacity="0.5"');
    expect(svg).toContain('style="mix-blend-mode:multiply"');
    // Le PDF vectoriel ne reproduit pas la fusion : la page est tramée.
    expect(pageNeedsRaster(imported.pages[0])).toBe(true);
    const badOpacity = doc();
    badOpacity.pages[0].elements[0].opacity = 1.4;
    expect(designDocSchema.safeParse(badOpacity).success).toBe(false);
    const badBlend = doc();
    (badBlend.pages[0].elements[0] as { blend?: string }).blend = 'vivid';
    expect(designDocSchema.safeParse(badBlend).success).toBe(false);
  });

  it('motif tuilé importé du PDF : borné, rendu en tuile, page tramée', () => {
    const imported = doc();
    imported.pages[0].background = {
      type: 'pattern', tileWidth: 108, tileHeight: 108,
      shapes: [
        { kind: 'rect', x: 0, y: 0, width: 108, height: 108, color: '#faf5e6', opacity: 1 },
        { kind: 'rect', x: 32.4, y: 32.4, width: 43.2, height: 43.2, color: '#0f756e', opacity: 1 },
        { kind: 'polygon', x: 0, y: 0, width: 108, height: 108, points: [[0, 0], [108, 108]], color: null, strokeColor: '#f59e00', strokeWidth: 8.1 },
      ],
    };
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain('<pattern id=');
    expect(svg).toContain('patternUnits="userSpaceOnUse"');
    expect(svg).toContain('fill="#0f756e"');
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
    // Le PDF vectoriel ne reproduit pas la tuile : la page est tramée.
    expect(pageNeedsRaster(imported.pages[0])).toBe(true);
    const tooMany = doc();
    tooMany.pages[0].background = {
      type: 'pattern', tileWidth: 10, tileHeight: 10,
      shapes: Array.from({ length: 257 }, () => ({ kind: 'rect' as const, x: 0, y: 0, width: 2, height: 2, color: '#000000' })),
    };
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
    // Tuile riche importée du PDF : 256 formes acceptées et rendues.
    const rich = doc();
    rich.pages[0].background = {
      type: 'pattern', tileWidth: 80, tileHeight: 80,
      shapes: Array.from({ length: 256 }, (_, i) => ({
        kind: 'rect' as const, x: (i % 16) * 5, y: Math.floor(i / 16) * 5,
        width: 4, height: 4, color: i % 2 ? '#f2bf4d' : '#0d734d',
      })),
    };
    expect(designDocSchema.safeParse(rich).success).toBe(true);
    expect(renderDesignPage(rich, 0).match(/<rect/g)?.length).toBeGreaterThanOrEqual(256);
    // Budget de sommets dépassé : refusé même sous les 256 formes.
    const tooRich = doc();
    tooRich.pages[0].background = {
      type: 'pattern', tileWidth: 80, tileHeight: 80,
      shapes: Array.from({ length: 200 }, () => ({
        kind: 'polygon' as const, x: 0, y: 0, width: 10, height: 10,
        points: Array.from({ length: 24 }, (_, i) => [i, i] as [number, number]),
        color: '#0d734d',
      })),
    };
    expect(designDocSchema.safeParse(tooRich).success).toBe(false);
    const badColor = doc();
    badColor.pages[0].background = {
      type: 'pattern', tileWidth: 10, tileHeight: 10,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 2, height: 2, color: 'rouge' }],
    };
    expect(designDocSchema.safeParse(badColor).success).toBe(false);
    // Motif tourné et en miroir, repris d'une matrice PDF tournée.
    const rotated = doc();
    rotated.pages[0].background = {
      type: 'pattern', tileWidth: 60, tileHeight: 40, rotation: -30, flip: true,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 20, height: 10, color: '#0f756e' }],
    };
    expect(designDocSchema.safeParse(rotated).success).toBe(true);
    expect(renderDesignPage(rotated, 0)).toContain('patternTransform="rotate(-30) scale(1 -1)"');
    const badRotation = doc();
    badRotation.pages[0].background = {
      type: 'pattern', tileWidth: 10, tileHeight: 10, rotation: 181,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 2, height: 2, color: '#000000' }],
    };
    expect(designDocSchema.safeParse(badRotation).success).toBe(false);
    // Motif cisaillé, repris d'une matrice PDF aux axes non orthogonaux.
    const sheared = doc();
    sheared.pages[0].background = {
      type: 'pattern', tileWidth: 80, tileHeight: 40, skew: -0.5,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 20, height: 10, color: '#0f756e' }],
    };
    expect(designDocSchema.safeParse(sheared).success).toBe(true);
    expect(renderDesignPage(sheared, 0)).toContain(
      'patternTransform="rotate(0) matrix(1 0 -0.5 1 0 0)"',
    );
    expect(pageNeedsRaster(sheared.pages[0])).toBe(true);
    // Motif aux axes presque parallèles importé du PDF : tuile fine et
    // inclinaison forte, rendus et tramés comme les autres motifs.
    const nearParallel = doc();
    nearParallel.pages[0].background = {
      type: 'pattern', tileWidth: 80, tileHeight: 0.5, skew: 14,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 20, height: 0.4, color: '#0f756e' }],
    };
    expect(designDocSchema.safeParse(nearParallel).success).toBe(true);
    expect(renderDesignPage(nearParallel, 0)).toContain(
      'patternTransform="rotate(0) matrix(1 0 14 1 0 0)"',
    );
    expect(svgToPng(renderDesignPage(nearParallel, 0), { size: 270 }).subarray(1, 4).toString()).toBe('PNG');
    const badSkew = doc();
    badSkew.pages[0].background = {
      type: 'pattern', tileWidth: 10, tileHeight: 10, skew: 20.5,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 2, height: 2, color: '#000000' }],
    };
    expect(designDocSchema.safeParse(badSkew).success).toBe(false);
    const badTile = doc();
    badTile.pages[0].background = {
      type: 'pattern', tileWidth: 80, tileHeight: 0.05,
      shapes: [{ kind: 'rect', x: 0, y: 0, width: 2, height: 2, color: '#000000' }],
    };
    expect(designDocSchema.safeParse(badTile).success).toBe(false);
  });

it('modèle 3D OBJ importé : source model3d bornée, rendue et tramée aux exports', () => {
    const imported = doc();
    imported.pages[0].elements = [{
      id: 'modele', type: 'svg', source: 'model3d', x: 140, y: 140, width: 800, height: 800,
      rotation: 0, opacity: 1,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800"><polygon points="100,700 400,100 700,700" fill="#0d6b5c" stroke="#0d6b5c" stroke-width="1" stroke-linejoin="round"/></svg>',
    }];
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain('<polygon');
    expect(svg).toContain('fill="#0d6b5c"');
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
    const badSource = doc();
    badSource.pages[0].elements = [{
      id: 'modele', type: 'svg', source: 'inconnu' as never, x: 0, y: 0, width: 10, height: 10,
      rotation: 0, opacity: 1, svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    }];
    expect(designDocSchema.safeParse(badSource).success).toBe(false);
  });

  it('bibliothèque 3D Marka : source library3d bornée, rendue et tramée aux exports', () => {
    const placed = doc();
    placed.pages[0].elements = [{
      id: 'sphere', type: 'svg', source: 'library3d', x: 140, y: 140, width: 800, height: 800,
      rotation: 0, opacity: 1,
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800"><polygon points="100,700 400,100 700,700" fill="#0d734d" stroke="#0d734d" stroke-width="1" stroke-linejoin="round"/><polygon points="100,700 700,700 400,100" fill="#e68c0d" stroke="#e68c0d" stroke-width="1" stroke-linejoin="round"/></svg>',
    }];
    expect(designDocSchema.safeParse(placed).success).toBe(true);
    const svg = renderDesignPage(placed, 0);
    expect(svg).toContain('fill="#0d734d"');
    expect(svg).toContain('fill="#e68c0d"');
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
  });

  it('découpe importée du PDF : bornée, rendue en clipPath côté serveur', () => {
    const imported = doc();
    imported.pages[0].elements = [{
      id: 'photo', type: 'shape', shape: 'rect', x: 100, y: 100, width: 400, height: 300,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' },
      clips: [
        { paths: [[[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]] },
        { paths: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]]], evenOdd: true },
      ],
    }];
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain('<clipPath id="sphoto-clip0"><path d="M200 0L400 150L200 300L0 150Z"/></clipPath>');
    expect(svg).toContain('clip-rule="evenodd"');
    expect(svg).toContain('clip-path="url(#sphoto-clip1)"');
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
    // Le PDF vectoriel ne reproduit pas la découpe : la page est tramée.
    expect(pageNeedsRaster(imported.pages[0])).toBe(true);
    const tooMany = doc();
    tooMany.pages[0].elements = [{
      id: 'photo', type: 'shape', shape: 'rect', x: 0, y: 0, width: 10, height: 10,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' },
      clips: Array.from({ length: 5 }, () => ({ paths: [[[0, 0], [1, 0], [1, 1]] as [number, number][]] })),
    }];
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
    const outside = doc();
    outside.pages[0].elements = [{
      id: 'photo', type: 'shape', shape: 'rect', x: 0, y: 0, width: 10, height: 10,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' },
      clips: [{ paths: [[[0, 0], [3.5, 0], [1, 1]]] }],
    }];
    expect(designDocSchema.safeParse(outside).success).toBe(false);
  });

  it('tracé libre importé du PDF : borné, rendu fermé et ouvert côté serveur', () => {
    const imported = doc();
    imported.pages[0].elements = [
      {
        id: 'blob', type: 'shape', shape: 'polygon', x: 100, y: 110, width: 200, height: 180,
        rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0f7359' },
        points: [[0, 0.5], [0.5, 0], [1, 0.5], [0.5, 1]],
      },
      {
        id: 'trait', type: 'shape', shape: 'polygon', x: 80, y: 451, width: 560, height: 49,
        rotation: 0, opacity: 1, fill: { type: 'none' }, open: true,
        stroke: { color: '#e68c00', width: 8, dash: 'solid' },
        points: [[0, 0.5963], [0.4464, 0.5448], [1, 0.1]],
      },
    ];
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain('<polygon points="0,90 100,0 200,90 100,180"');
    expect(svg).toContain('<polyline points="0,29.22 249.98,26.7 560,4.9"');
    expect(svg).toContain('stroke="#e68c00"');
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
    const tooMany = doc();
    tooMany.pages[0].elements = [{
      id: 'blob', type: 'shape', shape: 'polygon', x: 0, y: 0, width: 10, height: 10,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0f7359' },
      points: Array.from({ length: 241 }, () => [0, 0] as [number, number]),
    }];
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
    const outside = doc();
    outside.pages[0].elements = [{
      id: 'blob', type: 'shape', shape: 'polygon', x: 0, y: 0, width: 10, height: 10,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0f7359' },
      points: [[0, 0], [1.2, 0.5]],
    }];
    expect(designDocSchema.safeParse(outside).success).toBe(false);
  });

  it('image détourée par masque PDF (PNG alpha) : acceptée et rendue aux exports', () => {
    // PNG 2x1 RGBA : pixel rouge transparent, pixel vert opaque, comme le
    // compose l'import PDF depuis un masque SMask.
    const alphaPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGP4zwAE/xn+AwAL/QL+6O7ISQAAAABJRU5ErkJggg==';
    const imported = doc();
    const photo = imported.pages[0].elements.find((el) => el.type === 'image');
    if (!photo || photo.type !== 'image') throw new Error('photo absente');
    photo.src = alphaPng;
    photo.naturalWidth = 2;
    photo.naturalHeight = 1;
    photo.mask = 'none';
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain(alphaPng);
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
    const bad = doc();
    const badPhoto = bad.pages[0].elements.find((el) => el.type === 'image');
    if (!badPhoto || badPhoto.type !== 'image') throw new Error('photo absente');
    badPhoto.src = 'data:image/webp;base64,AAAA';
    expect(designDocSchema.safeParse(bad).success).toBe(false);
  });

  it('image masquée par couleur PDF (PNG alpha) : acceptée et rendue aux exports', () => {
    // PNG 4x1 RGBA : blancs transparents, rouge opaque, comme le compose
    // l'import PDF depuis un masque de couleur /Mask ou un masque explicite.
    const maskedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAYAAAD5PA/NAAAAF0lEQVR4nGP4//8/w69fvxj+MzD8B7EBYwgK5xm8k4cAAAAASUVORK5CYII=';
    const imported = doc();
    const photo = imported.pages[0].elements.find((el) => el.type === 'image');
    if (!photo || photo.type !== 'image') throw new Error('photo absente');
    photo.src = maskedPng;
    photo.naturalWidth = 4;
    photo.naturalHeight = 1;
    photo.mask = 'none';
    expect(designDocSchema.safeParse(imported).success).toBe(true);
    const svg = renderDesignPage(imported, 0);
    expect(svg).toContain(maskedPng);
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
  });

  it('convertit le texte en tracés, y compris en arc', () => {
    const svg = renderDesignPage(doc(), 0);
    expect(svg).not.toContain('<text');
    expect(svg.match(/<path transform="translate\([^)]+\) rotate\(/g)?.length).toBeGreaterThan(10);
    expect(svg).toContain('<linearGradient id="stitle-f"');
    expect(svg).toContain('clip-path="url(#sphoto-clip)"');
    // Le rendu se trame sans erreur.
    expect(svgToPng(svg, { size: 540 }).subarray(1, 4).toString()).toBe('PNG');
  });

  it('reprend les lignes de l’éditeur, ou coupe à la largeur sinon', () => {
    expect(textLines(text())).toEqual(['JOURNÉE PORTES', 'OUVERTES']);
    const wrapped = textLines(text({ lines: undefined, width: 300 }));
    expect(wrapped.length).toBeGreaterThan(1);
  });

  it('PDF d’impression : taille réelle, fond perdu, zone de coupe et traits de coupe', async () => {
    const a5 = doc({
      width: 874,
      height: 1240,
      print: { widthMm: 148, heightMm: 210, bleedMm: 3 },
    });
    const pdf = (await designToPdf(a5, { title: 'Flyer', cropMarks: true })).toString('latin1');
    const mm = 72 / 25.4;
    const width = (148 + 2 * 3 + 2 * 8) * mm;
    expect(pdf).toMatch(new RegExp(`/MediaBox \\[0 0 ${width.toFixed(2).slice(0, -1)}`));
    expect(pdf).toMatch(/\/TrimBox \[31\.18\d* 31\.18\d*/);
  });

  it('trame à 300 dpi seulement les pages avec des effets que le PDF ne rend pas', async () => {
    const plain = doc();
    expect(pageNeedsRaster(plain.pages[0])).toBe(false);
    const shadowed = doc();
    shadowed.pages[0].elements[1].shadow = { x: 0, y: 8, blur: 16, color: '#000000', opacity: 0.3 };
    expect(pageNeedsRaster(shadowed.pages[0])).toBe(true);
    const pdf = await designToPdf(shadowed, { title: 'Post' });
    expect(pdf.toString('latin1')).toContain('/Subtype /Image');
    // Tramage 300 dpi : plus lent que le délai Jest par défaut (5 s).
  }, 15_000);

  it('effets de texte écho, néon, levé, marqueurs et ancrage rendus côté serveur', () => {
    const echo = doc();
    echo.pages[0].elements = [
      text({ effect: { kind: 'echo', color: '#f59e0b', offset: 6, blur: 0, opacity: 0.9 } }),
    ];
    const echoSvg = renderDesignPage(echo, 0);
    // Trois copies décalées derrière le texte principal.
    expect(echoSvg).toContain('translate(18 18)');
    expect(echoSvg).toContain('fill="#f59e0b"');

    const neon = doc();
    neon.pages[0].elements = [
      text({ effect: { kind: 'neon', color: '#10b981', offset: 0, blur: 20, opacity: 0.95 } }),
    ];
    const neonSvg = renderDesignPage(neon, 0);
    expect(neonSvg).toContain('feGaussianBlur');
    expect(pageNeedsRaster(neon.pages[0])).toBe(true);

    // Splice : copie colorée derrière, texte coupé en deux tranches décalées.
    const splice = doc();
    splice.pages[0].elements = [
      text({ effect: { kind: 'splice', color: '#f59e0b', offset: 10, blur: 0, opacity: 1 } }),
    ];
    const spliceSvg = renderDesignPage(splice, 0);
    expect(spliceSvg).toContain('-slice0');
    expect(spliceSvg).toContain('-slice1');
    expect(spliceSvg).toContain('translate(-5.5 0)');
    expect(spliceSvg).toContain('translate(5.5 0)');
    expect(spliceSvg).toContain('fill="#f59e0b"');
    // Tranches clipées : PDF tramé à 300 dpi pour rester fidèle.
    expect(pageNeedsRaster(splice.pages[0])).toBe(true);
    expect(designDocSchema.safeParse(splice).success).toBe(true);

    // Glitch : deux canaux décalés (couleur choisie + ambre Marka), six tranches.
    const glitch = doc();
    glitch.pages[0].elements = [
      text({ effect: { kind: 'glitch', color: '#059669', offset: 6, blur: 0, opacity: 0.9 } }),
    ];
    const glitchSvg = renderDesignPage(glitch, 0);
    expect(glitchSvg).toContain('translate(-6 0)');
    expect(glitchSvg).toContain('translate(6 0)');
    expect(glitchSvg).toContain('fill="#059669"');
    expect(glitchSvg).toContain('fill="#f59e0b"');
    expect(glitchSvg.match(/-slice\d/g)).toHaveLength(12);
    expect(pageNeedsRaster(glitch.pages[0])).toBe(true);
    // Couleur ambre choisie : le second canal passe en vert, jamais deux fois la même.
    const glitchAmber = doc();
    glitchAmber.pages[0].elements = [
      text({ effect: { kind: 'glitch', color: '#f59e0b', offset: 6, blur: 0, opacity: 0.9 } }),
    ];
    expect(renderDesignPage(glitchAmber, 0)).toContain('fill="#059669"');

    // 3D : extrusion pleine en 14 couches diagonales, vectorielle au PDF.
    const depth = doc();
    depth.pages[0].elements = [
      text({ effect: { kind: 'depth', color: '#f59e0b', offset: 14, blur: 0, opacity: 1 } }),
    ];
    const depthSvg = renderDesignPage(depth, 0);
    expect(depthSvg).toContain('translate(14 10.08)');
    expect(depthSvg).toContain('translate(1 0.72)');
    expect(depthSvg).not.toContain('-slice');
    expect(pageNeedsRaster(depth.pages[0])).toBe(false);
    expect(designDocSchema.safeParse(depth).success).toBe(true);
    // Un effet inconnu reste refusé par le document borné.
    const unknown = doc();
    unknown.pages[0].elements = [
      text({
        effect: { kind: 'hologram', color: '#f59e0b', offset: 6, blur: 0, opacity: 0.9 } as never,
      }),
    ];
    expect(designDocSchema.safeParse(unknown).success).toBe(false);

    const list = doc();
    list.pages[0].elements = [
      text({
        text: 'Riz\nHuile',
        lines: ['Riz', 'Huile'],
        listMarker: 'check',
        verticalAlign: 'bottom',
        height: 400,
        uppercase: false,
      }),
    ];
    const listSvg = renderDesignPage(list, 0);
    expect(listSvg).toContain('translate(0 ');
    // Document borné : un effet démesuré est refusé.
    const bad = doc();
    bad.pages[0].elements = [
      text({ effect: { kind: 'echo', color: '#f59e0b', offset: 5000, blur: 0, opacity: 2 } }),
    ];
    expect(designDocSchema.safeParse(bad).success).toBe(false);
    const good = doc();
    good.pages[0].elements = [
      text({
        effect: { kind: 'lift', color: '#94a3b8', offset: 8, blur: 4, opacity: 0.9 },
        listMarker: 'number',
        verticalAlign: 'middle',
      }),
    ];
    expect(designDocSchema.safeParse(good).success).toBe(true);
  });

  it('éléments 3D : six volumes ombrés validés et rendus côté serveur', () => {
    const shapes = ['cube', 'sphere', 'cylinder', 'cone', 'pyramid', 'torus'] as const;
    const volumes = doc();
    volumes.pages[0].elements = shapes.map((shape, i) => ({
      id: `vol-${shape}`,
      type: 'shape' as const,
      shape,
      x: i * 160,
      y: 100,
      width: 140,
      height: 140,
      rotation: 0,
      opacity: 1,
      fill: { type: 'solid' as const, color: '#0f766e' },
    }));
    expect(designDocSchema.safeParse(volumes).success).toBe(true);
    const svg = renderDesignPage(volumes, 0);
    // Ombrage dérivé de la couleur : face claire et face sombre présentes, dégradés 3D définis.
    expect(svg).toContain('#0f766e');
    expect(svg).toContain('-3d');
    expect(svg).toContain('fill-rule="evenodd"');
    expect((svg.match(/<polygon/g) ?? []).length).toBeGreaterThanOrEqual(5);
    // Un volume inconnu reste refusé par le document borné.
    const unknown = doc();
    unknown.pages[0].elements = [
      { ...volumes.pages[0].elements[0], shape: 'dodecahedron' } as never,
    ];
    expect(designDocSchema.safeParse(unknown).success).toBe(false);
  });
});
