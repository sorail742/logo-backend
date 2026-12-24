import { LogosController } from './logos.controller';

/**
 * Écritures logos : bornées (imports de fichiers, rendus serveur, favoris en
 * boucle) et réponses privées jamais servies depuis un cache partagé.
 */
describe('LogosController bornes et cache privé', () => {
  it.each([
    ['génération', LogosController.prototype.generate, 10],
    ['import', LogosController.prototype.importLogo, 20],
    ['favori', LogosController.prototype.update, 60],
    ['version', LogosController.prototype.saveVersion, 30],
    ['variantes', LogosController.prototype.variants, 30],
  ])('%s : throttle %i/min et private, no-store', (_label, handler, limite) => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(limite);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });

  it('export : private, no-store', () => {
    const headers = Reflect.getMetadata(
      '__headers__',
      LogosController.prototype.export,
    ) as { name: string; value: string }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
