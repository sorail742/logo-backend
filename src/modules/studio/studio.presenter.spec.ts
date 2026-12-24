import { toStudioCutoutDto, toStudioTranslateDto, toStudioWritingDto } from './studio.presenter';

describe('studio presenter (aides IA)', () => {
  it('traduction : nombre exact, texte manquant = original, badge honnête', () => {
    expect(
      toStudioTranslateDto({ texts: ['Hello'], provider: 'groq', demo: false, secret: 'x' }, ['Bonjour', 'Merci']),
    ).toEqual({ texts: ['Hello', 'Merci'], provider: 'groq', demo: false });
    expect(toStudioTranslateDto({ texts: 'non', provider: 'groq', demo: 'non' }, ['Bonjour'])).toEqual({
      texts: ['Bonjour'],
      provider: 'local',
      demo: true,
    });
    expect(toStudioTranslateDto(null, ['A'.repeat(1500)]).texts[0]).toHaveLength(1000);
  });

  it('écriture : vide = original, borne 2000, fournisseur inconnu = démo', () => {
    expect(toStudioWritingDto({ text: '  ', provider: 'autre', demo: false }, 'Texte')).toEqual({
      text: 'Texte',
      provider: 'local',
      demo: true,
    });
    expect(toStudioWritingDto({ text: 'B'.repeat(2500), provider: 'groq', demo: false }, 'x').text).toHaveLength(2000);
  });

  it('détourage : masque PNG borné seulement, coût entier borné', () => {
    const mask = 'data:image/png;base64,iVBORw0KGgo=';
    expect(toStudioCutoutDto({ mask, costCredits: 1, storageKey: 'k' })).toEqual({ mask, costCredits: 1 });
    expect(toStudioCutoutDto({ mask: 'https://exemple.test/x.png', costCredits: 1.5 })).toEqual({
      mask: '',
      costCredits: 0,
    });
    expect(toStudioCutoutDto({ mask: `data:image/png;base64,${'A'.repeat(6_000_000)}`, costCredits: 101 })).toEqual({
      mask: '',
      costCredits: 0,
    });
  });
});
