import { ConfigService } from '@nestjs/config';
import { EntityType, NameStyle } from '@prisma/client';
import type { NameGenerationInput, SloganGenerationInput } from '../../../shared/ai-schemas';
import { GroqAiProvider } from './groq.provider';
import { MockAiProvider } from './mock.provider';

const nameInput: NameGenerationInput = {
  entityType: EntityType.COMPANY,
  brief: {
    sector: 'commerce',
    mission: 'vendre des produits locaux',
    values: ['confiance'],
    languages: ['fr'],
    nameStyles: [NameStyle.INVENTED],
    mustInclude: [],
    mustAvoid: [],
  },
  count: 3,
  exclude: [],
};

const sloganInput: SloganGenerationInput = {
  entityType: EntityType.COMPANY,
  name: 'Baobab Vert',
  brief: null,
  kind: 'SLOGAN',
  tone: 'CATCHY',
  maxWords: 8,
  language: 'fr',
  count: 3,
  exclude: [],
};

function provider(apiKey?: string): GroqAiProvider {
  const config = {
    get: (key: string) => (key === 'GROQ_API_KEY' ? apiKey : undefined),
  } as unknown as ConfigService;
  return new GroqAiProvider(config, new MockAiProvider());
}

describe('GroqAiProvider', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('sans clé : repli sur le fournisseur de démonstration', async () => {
    const result = await provider().generateNames(nameInput);
    expect(result.provider).toBe('mock');
  });

  it('avec clé : appelle Groq et renvoie le JSON parsé', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                names: [{ value: 'Siraka', meaning: 'chemin', style: 'INVENTED' }],
              }),
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider('gsk_test').generateNames(nameInput);
    expect(result.provider).toBe('groq');
    expect(result.raw).toEqual({
      names: [{ value: 'Siraka', meaning: 'chemin', style: 'INVENTED' }],
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gsk_test');
    const body = JSON.parse(init.body as string) as { model: string };
    expect(body.model).toBe('openai/gpt-oss-120b');
  });

  it('erreur Groq (limite atteinte) : repli démonstration', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: false, status: 429 }) as unknown as typeof fetch;
    const result = await provider('gsk_test').generateSlogans(sloganInput);
    expect(result.provider).toBe('mock');
  });
});
