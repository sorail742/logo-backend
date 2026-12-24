import helmet from 'helmet';
import {
  API_HELMET_OPTIONS,
  PERMISSIONS_POLICY,
  permissionsPolicyMiddleware,
} from './security-headers.util';

describe('permissionsPolicyMiddleware', () => {
  it('refuse les fonctionnalités sensibles du navigateur et laisse passer la requête', () => {
    const setHeader = jest.fn();
    const next = jest.fn();
    permissionsPolicyMiddleware({} as never, { setHeader } as never, next);
    expect(setHeader).toHaveBeenCalledWith('Permissions-Policy', PERMISSIONS_POLICY);
    expect(setHeader).toHaveBeenCalledWith('X-Permitted-Cross-Domain-Policies', 'none');
    expect(PERMISSIONS_POLICY).toContain('camera=()');
    expect(PERMISSIONS_POLICY).toContain('payment=()');
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe('API_HELMET_OPTIONS', () => {
  it("interdit tout encadrement de l'API (CSP et en-tête historique)", () => {
    const headers: Record<string, string> = {};
    const middleware = helmet(API_HELMET_OPTIONS);
    middleware(
      { headers: {} } as never,
      {
        setHeader: (name: string, value: string) => {
          headers[name] = value;
        },
        removeHeader: () => undefined,
      } as never,
      () => undefined,
    );
    expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'");
    expect(headers['Content-Security-Policy']).toContain("object-src 'none'");
    expect(headers['X-Frame-Options']).toBe('DENY');
    // HSTS explicite : un an, sous-domaines, jamais de preload irréversible.
    expect(headers['Strict-Transport-Security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
    // Ressources de l'API non lisibles depuis un autre site, sauf relèvement
    // explicite des contrôleurs de fichiers publics.
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
    // Aucun Referer : un jeton public présent dans l'URL ne repart jamais.
    expect(headers['Referrer-Policy']).toBe('no-referrer');
  });
});
