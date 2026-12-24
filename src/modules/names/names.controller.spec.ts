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

  it('reste borné contre les rafales anonymes', () => {
    // L'outil public est mis en avant sur le site : sans borne, une rafale
    // anonyme épuiserait le quota du fournisseur IA pour tout le monde.
    const limit = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      NamesController.prototype.publicTry,
    ) as number | undefined;
    const ttl = Reflect.getMetadata(
      'THROTTLER:TTLdefault',
      NamesController.prototype.publicTry,
    ) as number | undefined;
    expect(limit).toBe(10);
    expect(ttl).toBe(60_000);
  });
});

describe('NamesController actions sur un nom', () => {
  const bornes = [
    ['update', 60],
    ['checks', 20],
    ['vote', 60],
    ['choose', 20],
  ] as const;

  it.each(bornes)('%s est borné à %i par minute', (methode, limite) => {
    const handler = NamesController.prototype[methode];
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(limite);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });

  it.each(bornes)('%s répond en privé, jamais en cache partagé', (methode) => {
    const headers = Reflect.getMetadata(
      '__headers__',
      NamesController.prototype[methode],
    ) as { name: string; value: string }[] | undefined;
    expect(headers).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });
  });
});
