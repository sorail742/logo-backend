import {
  JERSEY_MARGIN_MM,
  JERSEY_STYLE_IDS,
  layoutJerseySheet,
  type JerseySheetInput,
} from './jersey-sheet';

const base: JerseySheetInput = {
  players: [{ name: 'KEITA', number: '10' }],
  styleId: 'contour-double-bloc',
  fillColor: '#ffffff',
  outlineColor: '#0b3d91',
  numberHeightCm: 25,
  sheet: 'A4',
  mirror: true,
  nameArc: true,
};

describe('layoutJerseySheet — planches maillots', () => {
  it('catalogue : 12 styles distincts', () => {
    expect(new Set(JERSEY_STYLE_IDS).size).toBe(12);
  });

  it('un numéro de 15 cm avec nom tient en A4 à taille réelle, dans les marges', () => {
    const result = layoutJerseySheet({ ...base, numberHeightCm: 15, players: [{ name: 'KEITA', number: '7' }] });
    expect(result.totals).toEqual({ players: 1, pages: 1 });
    const [p] = result.pages[0].placements;
    expect(p.numberHeightMm).toBe(150);
    expect(p.scale).toBe(1);
    expect(p.xMm).toBeGreaterThanOrEqual(JERSEY_MARGIN_MM);
    expect(p.yMm).toBeGreaterThanOrEqual(JERSEY_MARGIN_MM);
    expect(p.xMm + p.widthMm).toBeLessThanOrEqual(210 - JERSEY_MARGIN_MM + 0.01);
    expect(p.yMm + p.heightMm).toBeLessThanOrEqual(297 - JERSEY_MARGIN_MM + 0.01);
    expect(result.warnings).toEqual([]);
  });

  it('un numéro de 20 cm deux chiffres avec nom tient en A3 à taille réelle', () => {
    const result = layoutJerseySheet({ ...base, sheet: 'A3', numberHeightCm: 20 });
    const [p] = result.pages[0].placements;
    expect(p.numberHeightMm).toBe(200);
    expect(p.scale).toBe(1);
    expect(result.warnings).toEqual([]);
  });

  it('équipe entière : plusieurs pages, aucun motif hors zone imprimable', () => {
    const players = Array.from({ length: 22 }, (_, i) => ({
      name: `JOUEUR${i + 1}`,
      number: String(i + 1),
    }));
    const result = layoutJerseySheet({ ...base, players, numberHeightCm: 20 });
    expect(result.totals.players).toBe(22);
    expect(result.totals.pages).toBeGreaterThan(1);
    for (const page of result.pages) {
      for (const p of page.placements) {
        expect(p.xMm).toBeGreaterThanOrEqual(JERSEY_MARGIN_MM - 0.01);
        expect(p.yMm).toBeGreaterThanOrEqual(JERSEY_MARGIN_MM - 0.01);
        expect(p.xMm + p.widthMm).toBeLessThanOrEqual(210 - JERSEY_MARGIN_MM + 0.01);
        expect(p.yMm + p.heightMm).toBeLessThanOrEqual(297 - JERSEY_MARGIN_MM + 0.01);
      }
    }
  });

  it('petits numéros : plusieurs joueurs sur une même planche A3', () => {
    const players = Array.from({ length: 6 }, (_, i) => ({ name: '', number: String(i + 1) }));
    const result = layoutJerseySheet({ ...base, players, numberHeightCm: 10, sheet: 'A3' });
    expect(result.totals.pages).toBe(1);
    expect(result.pages[0].placements).toHaveLength(6);
  });

  it('motif trop grand : réduit, signalé, hauteur réelle annoncée', () => {
    const result = layoutJerseySheet({ ...base, numberHeightCm: 35 });
    const [p] = result.pages[0].placements;
    expect(p.scale).toBeLessThan(1);
    expect(p.numberHeightMm).toBeLessThan(350);
    expect(result.warnings.some((w) => w.code === 'SCALED_TO_FIT')).toBe(true);
  });

  it('alertes : doublon, miroir coupé, blanc sur blanc', () => {
    const result = layoutJerseySheet({
      ...base,
      players: [
        { name: 'A', number: '7' },
        { name: 'B', number: '7' },
      ],
      mirror: false,
      fillColor: '#ffffff',
      outlineColor: '#fefefe',
    });
    const codes = result.warnings.map((w) => w.code);
    expect(codes).toContain('DUPLICATE_NUMBER');
    expect(codes).toContain('MIRROR_OFF');
    expect(codes).toContain('LIGHT_ON_WHITE');
  });

  it('nom très long : réduit et signalé, jamais hors feuille', () => {
    const result = layoutJerseySheet({
      ...base,
      players: [{ name: 'ABCDEFGHIJKLMNOPQRSTUVWX', number: '99' }],
      numberHeightCm: 30,
    });
    expect(result.warnings.some((w) => w.code === 'NAME_SHRUNK')).toBe(true);
    const [p] = result.pages[0].placements;
    expect(p.xMm + p.widthMm).toBeLessThanOrEqual(210 - JERSEY_MARGIN_MM + 0.01);
  });
});
