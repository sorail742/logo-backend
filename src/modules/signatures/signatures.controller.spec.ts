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

/**
 * Écritures signatures : coordonnées personnelles et fichiers privés, donc
 * bornées (le lot ZIP surtout) et jamais servies depuis un cache partagé.
 */
describe('SignaturesController écritures bornées et cache privé', () => {
  it.each([
    ['création', SignaturesController.prototype.create, 30],
    ['lot équipe', SignaturesController.prototype.batch, 10],
    ['mise à jour', SignaturesController.prototype.update, 30],
  ])('%s : throttle %i/min et private, no-store', (_label, handler, limite) => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(limite);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
