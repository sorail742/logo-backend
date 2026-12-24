import {
  parseLimitedJsonText,
  readLimitedBytes,
  readLimitedJson,
  readLimitedTextPrefix,
} from './limited-body.util';

describe('lecture bornée des corps tiers', () => {
  it('lit un corps sous la borne', async () => {
    const bytes = await readLimitedBytes(new Response('bonjour'), 100);
    expect(bytes?.toString('utf8')).toBe('bonjour');
  });

  it('refuse sur content-length annoncé au-delà de la borne', async () => {
    const response = new Response('x'.repeat(50), {
      headers: { 'content-length': '5000' },
    });
    await expect(readLimitedBytes(response, 100)).resolves.toBeNull();
  });

  it('refuse un flux qui dépasse la borne sans longueur annoncée', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(60));
        controller.enqueue(new Uint8Array(60));
        controller.close();
      },
    });
    await expect(readLimitedBytes(new Response(stream), 100)).resolves.toBeNull();
  });

  it('JSON : valeur parsée, null si trop lourd ou illisible', async () => {
    await expect(readLimitedJson(new Response('{"a":1}'), 100)).resolves.toEqual({ a: 1 });
    await expect(readLimitedJson(new Response(`{"a":"${'x'.repeat(200)}"}`), 100)).resolves.toBeNull();
    await expect(readLimitedJson(new Response('pas du json'), 100)).resolves.toBeNull();
  });

  it('JSON en cache : valeur parsée, null si absent, trop long ou illisible', () => {
    expect(parseLimitedJsonText('{"a":1}', 100)).toEqual({ a: 1 });
    expect(parseLimitedJsonText(null, 100)).toBeNull();
    expect(parseLimitedJsonText(undefined, 100)).toBeNull();
    expect(parseLimitedJsonText(`{"a":"${'x'.repeat(200)}"}`, 100)).toBeNull();
    expect(parseLimitedJsonText('pas du json', 100)).toBeNull();
  });

  it('préfixe texte : tronque sans charger tout le corps', async () => {
    await expect(readLimitedTextPrefix(new Response('x'.repeat(5000)), 100)).resolves.toBe(
      'x'.repeat(100),
    );
    await expect(readLimitedTextPrefix(new Response('court'), 100)).resolves.toBe('court');
    await expect(readLimitedTextPrefix(new Response(null), 100)).resolves.toBe('');
  });
});
