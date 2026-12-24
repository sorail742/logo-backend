import { LogoEngine } from '@prisma/client';
import { DEFAULT_SPEC } from '../../render/logo-spec';
import { presentSpec, toLogoDto } from './logo-source';

describe('spec de logo relue pour l’affichage', () => {
  it('ramène une spec corrompue à la spec par défaut', () => {
    expect(presentSpec(null)).toEqual(DEFAULT_SPEC);
    expect(presentSpec({ text: 'X', colors: null })).toEqual(DEFAULT_SPEC);
    expect(presentSpec('pas un objet')).toEqual(DEFAULT_SPEC);
  });

  it('conserve une spec valide, couleurs normalisées', () => {
    const spec = presentSpec({
      ...DEFAULT_SPEC,
      text: '  Projekta  ',
      colors: { ...DEFAULT_SPEC.colors, primary: '#0F766E' },
    });
    expect(spec.text).toBe('Projekta');
    expect(spec.colors.primary).toBe('#0f766e');
  });

  it('une version corrompue ne casse pas le DTO de liste', () => {
    const dto = toLogoDto({
      id: 'logo-1',
      engine: LogoEngine.SVG_COMPOSER,
      phash: 'abc',
      versions: [{ id: 'v1', number: 2, label: null, spec: null, svg: '<svg/>', createdAt: new Date(0) }],
    });
    expect(dto.current?.spec).toEqual(DEFAULT_SPEC);
    expect(dto.current).not.toHaveProperty('svg');
    expect(dto).not.toHaveProperty('phash');
  });
});
