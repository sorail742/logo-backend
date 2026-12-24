import type { ConfigService } from '@nestjs/config';
import { localWriting, StudioWritingService } from './studio-writing.service';

function service(env: Record<string, string | undefined>) {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new StudioWritingService(config);
}

describe('Écriture magique — repli local', () => {
  it('titre : premiers mots, sans rien inventer', () => {
    expect(
      localWriting({ action: 'title', text: 'Grande ouverture de notre boutique samedi matin à Conakry' }),
    ).toBe('Grande ouverture de notre boutique samedi matin à');
  });

  it('raccourcir : garde la première moitié des phrases', () => {
    const text = 'Première phrase importante. Deuxième phrase. Troisième phrase. Quatrième phrase.';
    expect(localWriting({ action: 'shorten', text })).toBe(
      'Première phrase importante. Deuxième phrase.',
    );
  });

  it('réécrire : ponctuation et majuscule, même contenu', () => {
    expect(localWriting({ action: 'rewrite', text: '  venez découvrir nos nouveautés  ' })).toBe(
      'Venez découvrir nos nouveautés.',
    );
  });

  it('allonger : enchaînements seulement, aucun fait ajouté', () => {
    const out = localWriting({
      action: 'lengthen',
      text: 'Notre boutique ouvre samedi. Les nouveautés sont arrivées.',
    });
    expect(out).toContain('Notre boutique ouvre samedi.');
    expect(out).toContain('les nouveautés sont arrivées.');
    expect(out).not.toMatch(/\d/);
  });

  it('sans Groq configuré : provider local étiqueté démo', async () => {
    const result = await service({ AI_PROVIDER: 'mock' }).write({
      action: 'rewrite',
      text: 'bonjour à tous',
    });
    expect(result).toEqual({ text: 'Bonjour à tous.', provider: 'local', demo: true });
  });

  it('Groq configuré : réponse du modèle, provider groq', async () => {
    const fetchMock = jest.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ text: 'Texte réécrit.' }) } }],
          }),
        ),
    );
    const original = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      const result = await service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'cle-test' }).write({
        action: 'rewrite',
        text: 'texte de départ',
      });
      expect(result).toEqual({ text: 'Texte réécrit.', provider: 'groq', demo: false });
      const body = JSON.parse(
        (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body,
      ) as { messages: { role: string; content: string }[] };
      // Consigne anti-invention présente, texte transmis comme donnée.
      expect(body.messages[0].content).toContain('N\u2019invente jamais');
      expect(body.messages[1].content).toContain('texte de départ');
    } finally {
      global.fetch = original;
    }
  });

  it('Groq en échec : repli local étiqueté, pas d\u2019erreur', async () => {
    const original = global.fetch;
    global.fetch = (async () => new Response(null, { status: 429 })) as unknown as typeof fetch;
    try {
      const result = await service({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'cle-test' }).write({
        action: 'title',
        text: 'Ouverture samedi',
      });
      expect(result.provider).toBe('local');
      expect(result.demo).toBe(true);
      expect(result.text).toBe('Ouverture samedi');
    } finally {
      global.fetch = original;
    }
  });
});
