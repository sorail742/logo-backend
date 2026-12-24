import { parseKitContent, parseKitFonts, parseKitPalette } from './brand-kit.presenter';

describe('palette et polices du kit relues en base', () => {
  it('garde les entrées valides et recalcule rgb/cmyk depuis le hex', () => {
    expect(
      parseKitPalette([
        { hex: '#0f766e', rgb: 'faux', cmyk: 'faux', role: 'primary' },
        { hex: '#fff', rgb: '', cmyk: '', role: 'background' },
      ]),
    ).toEqual([
      { hex: '#0F766E', rgb: '15, 118, 110', cmyk: '87, 0, 7, 54', role: 'primary' },
      { hex: '#FFFFFF', rgb: '255, 255, 255', cmyk: '0, 0, 0, 0', role: 'background' },
    ]);
  });

  it('écarte les entrées hors forme et borne la liste', () => {
    expect(parseKitPalette(null)).toEqual([]);
    expect(parseKitPalette({ hex: '#0f766e', role: 'primary' })).toEqual([]);
    expect(
      parseKitPalette([
        null,
        'rouge',
        { hex: 'pas-un-hex', role: 'primary' },
        { hex: '#0f766e', role: 'inconnu' },
        { role: 'text' },
      ]),
    ).toEqual([]);
    const many = Array.from({ length: 20 }, () => ({ hex: '#0f766e', role: 'primary' }));
    expect(parseKitPalette(many)).toHaveLength(16);
  });

  it('polices : entrées valides gardées, hors forme écartées, liste bornée', () => {
    expect(parseKitFonts(null)).toEqual([]);
    expect(
      parseKitFonts([
        { id: 'inter', name: 'Inter', license: 'SIL Open Font License 1.1' },
        null,
        { id: '', name: 'Sans id', license: 'OFL' },
        { id: 'x', name: 'n'.repeat(121), license: 'OFL' },
        { id: 'y', name: 'Sans licence' },
      ]),
    ).toEqual([{ id: 'inter', name: 'Inter', license: 'SIL Open Font License 1.1' }]);
    const many = Array.from({ length: 12 }, (_, i) => ({
      id: `f${i}`,
      name: 'Police',
      license: 'OFL',
    }));
    expect(parseKitFonts(many)).toHaveLength(8);
  });

  it('contenu figé valide gardé tel quel, nulls préservés', () => {
    const content = {
      name: 'Saveurs de Conakry',
      acronym: 'SDC',
      meaning: null,
      entityType: 'COMPANY',
      slogan: 'Le goût du pays',
      devise: null,
      mission: 'Nourrir Conakry',
    };
    expect(parseKitContent(content)).toEqual(content);
    expect(parseKitContent({})).toEqual({});
    expect(parseKitContent(null)).toEqual({});
    expect(parseKitContent(['Saveurs'])).toEqual({});
  });

  it('contenu figé hors forme écarté champ par champ', () => {
    expect(
      parseKitContent({
        name: 42,
        acronym: 'a'.repeat(61),
        meaning: { texte: 'x' },
        entityType: 'INCONNU',
        slogan: 's'.repeat(501),
        devise: '  ',
        mission: 'Mission valide',
        champInconnu: 'ignoré',
      }),
    ).toEqual({ mission: 'Mission valide' });
  });
});
