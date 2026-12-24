import { BrandKitsController, PublicKitController } from './brand-kits.controller';

/** Kit partagé par jeton ou mot de passe : jamais servi depuis un cache. */
describe('Cache-Control des kits de marque', () => {
  it.each([
    ['liste des kits', BrandKitsController.prototype.list],
    ['fiche kit', BrandKitsController.prototype.get],
    ['kit public partagé', PublicKitController.prototype.get],
    ['création', BrandKitsController.prototype.create],
    ['restauration', BrandKitsController.prototype.restore],
    ['charte', BrandKitsController.prototype.guide],
    ['archive', BrandKitsController.prototype.zip],
    ['partage', BrandKitsController.prototype.share],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});

/**
 * Écritures bornées : assemblage et partage à 30/min, charte et archive
 * (travaux lourds en arrière-plan) à 10/min.
 */
describe('BrandKitsController écritures bornées', () => {
  it.each([
    ['création', BrandKitsController.prototype.create, 30],
    ['restauration', BrandKitsController.prototype.restore, 30],
    ['charte', BrandKitsController.prototype.guide, 10],
    ['archive', BrandKitsController.prototype.zip, 10],
    ['partage', BrandKitsController.prototype.share, 30],
  ])('%s : throttle %i/min', (_label, handler, limite) => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(limite);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });
});
