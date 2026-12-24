import { NamesController } from './names.controller';

/**
 * L'essai public de noms, mis en avant sur l'accueil, répond par IP avec
 * son quota du jour : sa réponse ne doit jamais être mise en cache par un
 * CDN ou un navigateur partagé.
 */
describe('NamesController.publicTry', () => {
  it('sert une réponse privée jamais mise en cache', () => {
    const headers = Reflect.getMetadata(
      '__headers__',
      NamesController.prototype.publicTry,
    ) as { name: string; value: string }[] | undefined;
    expect(headers).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });
  });
});
