import { PublicProofController } from '../apparel/apparel.controller';
import { PublicKitController } from '../brand-kits/brand-kits.controller';
import { WorkspacesController } from './workspaces.controller';

/** Réponses porteuses de jetons : jamais servies depuis un cache. */
describe('Cache-Control des réponses à jeton', () => {
  it.each([
    ['liste des invitations', WorkspacesController.prototype.invitations],
    ['création d\'invitation', WorkspacesController.prototype.invite],
    ['acceptation d\'invitation', WorkspacesController.prototype.accept],
    ['kit public', PublicKitController.prototype.get],
    ['BAT public', PublicProofController.prototype.get],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
