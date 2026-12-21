import { normalizeIdempotencyKey } from './idempotency.util';

describe('clé d’idempotence', () => {
  it('trim les bords et garde la forme canonique', () => {
    expect(normalizeIdempotencyKey('  cle-1234_AB  ')).toBe('cle-1234_AB');
  });

  it('refuse absent, espaces seuls, trop court, trop long ou caractère interdit', () => {
    for (const bad of [undefined, '        ', 'k1', 'a'.repeat(129), 'cle avec espaces', 'clé-12345']) {
      expect(() => normalizeIdempotencyKey(bad)).toThrow(/Idempotency-Key/);
    }
  });
});
