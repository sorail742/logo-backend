import type { ConfigService } from '@nestjs/config';
import { localTranslate, StudioTranslateService } from './studio-translate.service';

function service(env: Record<string, string | undefined>) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new StudioTranslateService(config);
}

function mockFetch(content: unknown, ok = true) {
  const fetchMock = jest.fn(
    async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(content) } }],
        }),
        { status: ok ? 200 : 429 },
      ),
  );
  const original = global.fetch;
  global.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, restore: () => (global.fetch = original) };
}

describe('Traduction Studio — repli local', () => {
  it('mots courants traduits, chiffres et noms propres intacts', () => {
    expect(localTranslate(['Bienvenue chez Projekta, livraison gratuite !'], 'en')).toEqual([
      'Welcome at Projekta, delivery free !',
    ]);
    expect(localTranslate(['Ouverture samedi à 9h, 50 produits'], 'en')).toEqual([
      'Opening saturday à 9h, 50 products',
    ]);
    expect(localTranslate(['Welcome to our shop'], 'fr')).toEqual(['Bienvenue to notre boutique']);
  });

  it('sans Groq configuré : provider local étiqueté démo, même longueur', async () => {
    const result = await service({ AI_PROVIDER: 'mock' }).translate({
      texts: ['Bonjour', 'Merci'],
      target: 'en',
    });
    expect(result).toEqual({ texts: ['Hello', 'Thank you'], provider: 'local', demo: true });
  });
});

describe('Traduction Studio — Groq', () => {
  it('réponse du modèle, consigne stricte anti-invention', async () => {
    const { fetchMock, restore } = mockFetch({ texts: ['Welcome', 'Open Saturday'] });
    try {
      const result = await service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'cle-test' }).translate({
        texts: ['Bienvenue', 'Ouvert samedi'],
        target: 'en',
      });
      expect(result).toEqual({
        texts: ['Welcome', 'Open Saturday'],
        provider: 'groq',
        demo: false,
      });
      const body = JSON.parse(
        (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body,
      ) as { messages: { role: string; content: string }[] };
      expect(body.messages[0].content).toContain('N’invente jamais');
      expect(body.messages[0].content).toContain('exactement 2 texte(s)');
      expect(body.messages[1].content).toContain('Bienvenue');
    } finally {
      restore();
    }
  });

  it('longueur invalide : repli local étiqueté, jamais de correspondance fausse', async () => {
    const { restore } = mockFetch({ texts: ['Welcome'] });
    try {
      const result = await service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'cle-test' }).translate({
        texts: ['Bienvenue', 'Merci'],
        target: 'en',
      });
      expect(result).toEqual({ texts: ['Welcome', 'Thank you'], provider: 'local', demo: true });
    } finally {
      restore();
    }
  });

  it('Groq en échec HTTP : repli local étiqueté, pas d’erreur', async () => {
    const { restore } = mockFetch({}, false);
    try {
      const result = await service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'cle-test' }).translate({
        texts: ['Bonjour'],
        target: 'en',
      });
      expect(result).toEqual({ texts: ['Hello'], provider: 'local', demo: true });
    } finally {
      restore();
    }
  });
});
