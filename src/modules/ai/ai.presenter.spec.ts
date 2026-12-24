import { toAiStatusDto } from './ai.presenter';

describe('toAiStatusDto', () => {
  it('laisse passer un diagnostic cohérent, sans champ de plus', () => {
    expect(
      toAiStatusDto({
        provider: 'groq',
        groq: { configured: true, apiKey: 'ne-doit-pas-sortir' },
        cloudflare: { configured: false },
        extra: 'non',
      }),
    ).toEqual({
      provider: 'groq',
      groq: { configured: true },
      cloudflare: { configured: false },
    });
  });

  it('fournisseur inconnu ou illisible : démonstration, rien de configuré', () => {
    const demo = {
      provider: 'mock',
      groq: { configured: false },
      cloudflare: { configured: false },
    };
    expect(
      toAiStatusDto({
        provider: 'autre',
        groq: { configured: true },
        cloudflare: { configured: true },
      }),
    ).toEqual(demo);
    expect(toAiStatusDto(null)).toEqual(demo);
    expect(toAiStatusDto('groq')).toEqual(demo);
  });

  it('« configuré » exige un vrai booléen, pas une valeur approchante', () => {
    expect(
      toAiStatusDto({
        provider: 'groq',
        groq: { configured: 'true' },
        cloudflare: { configured: 1 },
      }),
    ).toEqual({
      provider: 'groq',
      groq: { configured: false },
      cloudflare: { configured: false },
    });
  });
});
