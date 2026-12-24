import { SignaturesController } from './signatures.controller';

/**
 * La signature publique contient nom, fonction et coordonnées saisis sans
 * compte : sa réponse ne doit jamais être mise en cache par un CDN ou un
 * navigateur partagé.
 */
describe('SignaturesController.publicEmail', () => {
  it('sert une réponse privée jamais mise en cache', () => {
    const headers = Reflect.getMetadata(
      '__headers__',
      SignaturesController.prototype.publicEmail,
    ) as { name: string; value: string }[] | undefined;
    expect(headers).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });
  });
});
