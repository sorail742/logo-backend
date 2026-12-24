import { ProjectsController } from './projects.controller';

/**
 * Créer ou dupliquer un projet écrit en base et renvoie le projet complet :
 * réponse jamais mise en cache, et borne anti-rafale pour qu'un compte ne
 * remplisse pas un espace de projets vides en boucle.
 */
describe('ProjectsController création', () => {
  it.each(['create', 'duplicate'] as const)(
    '%s sert une réponse privée jamais mise en cache',
    (method) => {
      const headers = Reflect.getMetadata(
        '__headers__',
        ProjectsController.prototype[method],
      ) as { name: string; value: string }[] | undefined;
      expect(headers).toContainEqual({
        name: 'Cache-Control',
        value: 'private, no-store',
      });
    },
  );

  it.each(['create', 'duplicate'] as const)(
    '%s reste borné contre les rafales de création',
    (method) => {
      const limit = Reflect.getMetadata(
        'THROTTLER:LIMITdefault',
        ProjectsController.prototype[method],
      ) as number | undefined;
      const ttl = Reflect.getMetadata(
        'THROTTLER:TTLdefault',
        ProjectsController.prototype[method],
      ) as number | undefined;
      expect(limit).toBe(20);
      expect(ttl).toBe(60_000);
    },
  );
});
