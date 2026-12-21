import { maskSensitiveUrl } from './log-url.util';

describe('masquage des URL journalisées', () => {
  it('masque le jeton d’un kit partagé et d’un BAT', () => {
    expect(maskSensitiveUrl('/api/v1/public/kits/abc123DEF-_')).toBe(
      '/api/v1/public/kits/[redacted]',
    );
    expect(maskSensitiveUrl('/api/v1/public/proofs/abc123?x=1')).toBe(
      '/api/v1/public/proofs/[redacted]?x=1',
    );
  });

  it('masque la signature d’un fichier signé sans toucher au reste', () => {
    expect(
      maskSensitiveUrl('/api/v1/files?key=logos%2Fa.png&exp=123&name=a.png&d=inline&sig=xyz'),
    ).toBe('/api/v1/files?key=logos%2Fa.png&exp=123&name=a.png&d=inline&sig=[redacted]');
  });

  it('laisse les URL ordinaires inchangées', () => {
    expect(maskSensitiveUrl('/api/v1/projects/123/logos?limit=8')).toBe(
      '/api/v1/projects/123/logos?limit=8',
    );
  });
});
