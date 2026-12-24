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

/**
 * Enregistrer le brief renvoie le projet complet (données privées de la
 * marque) : jamais en cache partagé, et borne anti-rafale contre les
 * enregistrements en boucle.
 */
describe('ProjectsController brief', () => {
  it('sert une réponse privée jamais mise en cache', () => {
    const headers = Reflect.getMetadata(
      '__headers__',
      ProjectsController.prototype.brief,
    ) as { name: string; value: string }[] | undefined;
    expect(headers).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });
  });

  it('reste borné contre les rafales d’enregistrement', () => {
    expect(
      Reflect.getMetadata('THROTTLER:LIMITdefault', ProjectsController.prototype.brief),
    ).toBe(30);
    expect(
      Reflect.getMetadata('THROTTLER:TTLdefault', ProjectsController.prototype.brief),
    ).toBe(60_000);
  });
});
