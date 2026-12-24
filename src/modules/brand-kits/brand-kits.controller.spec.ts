import { BrandKitsController, PublicKitController } from './brand-kits.controller';

/** Kit partagé par jeton ou mot de passe : jamais servi depuis un cache. */
describe('Cache-Control des kits de marque', () => {
  it.each([
    ['liste des kits', BrandKitsController.prototype.list],
    ['fiche kit', BrandKitsController.prototype.get],
    ['kit public partagé', PublicKitController.prototype.get],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
