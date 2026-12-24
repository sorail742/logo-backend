import { ConfigService } from '@nestjs/config';
import { EntityType, NameStyle } from '@prisma/client';
import type {
  ImageGenerationInput,
  LogoGenerationInput,
  NameGenerationInput,
  SloganGenerationInput,
} from '../../../shared/ai-schemas';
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

const imageInput: ImageGenerationInput = {
  prompt: 'fond wax vert et ambre',
  style: 'wax',
  aspect: 'square',
  palette: ['#0B3D2E', '#E67E00'],
  count: 2,
};

function provider(apiKey?: string, cloudflare = false): GroqAiProvider {
  const values: Record<string, string | undefined> = {
    GROQ_API_KEY: apiKey,
    CLOUDFLARE_ACCOUNT_ID: cloudflare ? 'acc123' : undefined,
    CLOUDFLARE_API_TOKEN: cloudflare ? 'cf_token' : undefined,
  };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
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
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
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
      ),
    );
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
      .mockResolvedValue(new Response(null, { status: 429 })) as unknown as typeof fetch;
    const result = await provider('gsk_test').generateSlogans(sloganInput);
    expect(result.provider).toBe('mock');
  });

  it('images sans clés Cloudflare : repli démonstration', async () => {
    const result = await provider('gsk_test').generateImages(imageInput);
    expect(result.provider).toBe('mock');
    expect(result.demo).toBe(true);
  });

  it('erreur Cloudflare : cause journalisée sans secret, repli démonstration', async () => {
    const { Logger } = await import('@nestjs/common');
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    global.fetch = jest.fn(async (url: string) =>
      url.includes('api.groq.com')
        ? new Response('', { status: 500 })
        : new Response(
            JSON.stringify({
              errors: [{ code: 10000, message: 'Authentication error for account acc123 cf_token' }],
            }),
            { status: 403 },
          ),
    ) as unknown as typeof fetch;
    const result = await provider('gsk_test', true).generateImages(imageInput);
    expect(result.provider).toBe('mock');
    // Cause réelle remontée au badge : erreur fournisseur, pas quota.
    expect(result.demoReason).toBe('provider-error');
    const logged = warn.mock.calls.map((c) => String(c[0])).join(' ');
    expect(logged).toContain('Cloudflare HTTP 403');
    expect(logged).toContain('code 10000');
    expect(logged).toContain('Authentication error');
    expect(logged).not.toContain('acc123');
    expect(logged).not.toContain('cf_token');
  });

  it('images avec clés Cloudflare : FLUX renvoie les images décodées', async () => {
    const png = Buffer.from('fake-image-bytes').toString('base64');
    // 1er appel : expansion du prompt par Groq ; ensuite FLUX par image.
    const fetchMock = jest.fn(async (url: string) =>
      url.includes('api.groq.com')
        ? new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      prompt:
                        'African wax print fabric background, green and amber motifs, rich textile texture, ' +
                        'warm natural light, square composition, no text, no letters, no watermark, no logo',
                    }),
                  },
                },
              ],
            }),
          )
        : new Response(JSON.stringify({ result: { image: png } })),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await provider('gsk_test', true).generateImages(imageInput);
    expect(result.provider).toBe('cloudflare-flux');
    expect(result.demo).toBe(false);
    expect(result.images).toHaveLength(2);
    expect(result.images[0].data.toString()).toBe('fake-image-bytes');
    const fluxCall = fetchMock.mock.calls.find(([u]) => String(u).includes('cloudflare')) as
      | [string, RequestInit]
      | undefined;
    expect(fluxCall?.[0]).toContain('/accounts/acc123/ai/run/@cf/black-forest-labs/flux-1-schnell');
    // FLUX reçoit le brief étoffé, pas la description brute.
    const fluxBody = JSON.parse(fluxCall![1].body as string) as { prompt: string };
    expect(fluxBody.prompt).toContain('wax print fabric');
    expect(fluxBody.prompt).toContain('no text');
    // FLUX refuse toute propriété inconnue (code 5006 sur « seed » en prod).
    expect(Object.keys(fluxBody).sort()).toEqual(['prompt', 'steps']);
    // Et tout prompt de plus de 2048 caractères (repli démo du 2026-12-20).
    expect(fluxBody.prompt.length).toBeLessThanOrEqual(1900);
  });

  it('logos : Groq compose, les propositions hors catalogue sont écartées', async () => {
    const valid = {
      iconId: 'leaf',
      fontId: 'poppins',
      fontWeight: 700,
      letterSpacing: 0,
      uppercase: false,
      iconFrame: 'circle',
      layout: 'horizontal',
      colors: { primary: '#0B3D2E', secondary: '#E67E00', text: '#111111', background: '#FFFFFF' },
      withTagline: true,
      rationale: 'Feuille pour le naturel',
    };
    const invalid = { ...valid, iconId: 'icone-inexistante' };
    global.fetch = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            { message: { content: JSON.stringify({ compositions: [valid, invalid] }) } },
          ],
          usage: { prompt_tokens: 200, completion_tokens: 100 },
        }),
      ),
    ) as unknown as typeof fetch;

    const input: LogoGenerationInput = {
      entityType: EntityType.COMPANY,
      text: 'Baobab Vert',
      tagline: '',
      type: 'ICON_TEXT',
      style: 'AFRICAN',
      brief: null,
      count: 2,
    };
    const result = await provider('gsk_test').composeLogos(input);
    expect(result.provider).toBe('groq');
    const raw = result.raw as { compositions: unknown[] };
    expect(raw.compositions).toHaveLength(1);
  });

  it('réponse Groq démesurée annoncée : repli démonstration, rien parsé', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      new Response('{}', { headers: { 'content-length': String(50 * 1024 * 1024) } }),
    ) as unknown as typeof fetch;
    const result = await provider('gsk_test').generateNames(nameInput);
    expect(result.provider).toBe('mock');
  });
});
