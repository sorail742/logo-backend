import { UsersController } from './users.controller';

/**
 * La politique de confidentialité promet accès, rectification, suppression et
 * export depuis le profil : aucune de ces réponses personnelles ne doit être
 * servie depuis un cache, partagé ou non.
 */
describe('UsersController cache privé', () => {
  it.each(['me', 'update', 'remove', 'export'] as const)(
    '%s sert une réponse privée jamais mise en cache',
    (method) => {
      const headers = Reflect.getMetadata(
        '__headers__',
        UsersController.prototype[method],
      ) as { name: string; value: string }[] | undefined;
      expect(headers).toContainEqual({
        name: 'Cache-Control',
        value: 'private, no-store',
      });
    },
  );
});
