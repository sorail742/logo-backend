import {
  toCapabilitiesDto,
  toFontDto,
  toIconDto,
  toTemplateDto,
} from './library.presenter';

describe('library.presenter', () => {
  it('borne une police et écarte les graisses hors forme', () => {
    expect(
      toFontDto({
        id: 'montserrat',
        name: 'Montserrat',
        category: 'inconnue',
        license: 'autre',
        weights: [400, '700', 50, 700, 5000],
        files: { '400': ['secret.woff'] },
        ascent: 1,
      }),
    ).toEqual({
      id: 'montserrat',
      name: 'Montserrat',
      category: 'sans',
      license: 'OFL',
      weights: [400, 700],
      isActive: true,
    });
  });

  it('capacités restrictives sans preuve du contraire', () => {
    expect(toCapabilitiesDto({ aiImages: { provider: 'groq', demo: false }, photos: true, cutout: 'oui', cle: 'x' })).toEqual({
      aiImages: { provider: 'groq', demo: false },
      photos: true,
      cutout: false,
    });
    expect(toCapabilitiesDto(null)).toEqual({
      aiImages: { provider: '', demo: true },
      photos: false,
      cutout: false,
    });
  });

  it('borne une icône et écarte les tracés hors forme', () => {
    const dto = toIconDto({
      id: 'leaf',
      tags: ['nature', 42],
      license: 'autre',
      node: [
        ['path', { d: 'M2 21', onclick: 'alert(1)', 'bad key': 'x' }],
        ['script', { d: 'x' }],
        'junk',
      ],
    });
    // Élément actif, gestionnaire d'événement et entrée non paire écartés.
    expect(dto).toEqual({
      id: 'leaf',
      tags: ['nature'],
      license: 'ISC',
      node: [['path', { d: 'M2 21' }]],
    });
  });

  it('borne un modèle et vide un contenu démesuré', () => {
    expect(
      toTemplateDto({
        id: 't1',
        key: 'classic',
        kind: 'STAMP',
        name: 'Rond',
        content: { shape: 'round' },
        isActive: true,
        signatures: [{ id: 's1' }],
      }),
    ).toEqual({
      id: 't1',
      key: 'classic',
      kind: 'STAMP',
      name: 'Rond',
      content: { shape: 'round' },
      isActive: true,
    });
    const huge = toTemplateDto({
      id: 't2',
      key: 42,
      kind: 'inconnu',
      name: 'X',
      content: { blob: 'x'.repeat(20_000) },
      isActive: 'oui',
    });
    expect(huge).toEqual({
      id: 't2',
      key: null,
      kind: 'EMAIL_SIGNATURE',
      name: 'X',
      content: {},
      isActive: false,
    });
  });
});
