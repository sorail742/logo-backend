import { WebsitesController } from './websites.controller';

/**
 * Écritures du site bornées et jamais en cache partagé : les réponses
 * portent le contenu privé, les médias signés et les messages reçus.
 * La sauvegarde automatique de l'éditeur garde 60/min.
 */
describe('WebsitesController écritures bornées', () => {
  it.each([
    ['création', WebsitesController.prototype.create, 20],
    ['sauvegarde', WebsitesController.prototype.update, 60],
    ['publication', WebsitesController.prototype.publish, 20],
    ['dépublication', WebsitesController.prototype.unpublish, 20],
    ['suppression', WebsitesController.prototype.remove, 10],
    ['ajout média', WebsitesController.prototype.addMedia, 30],
    ['retrait média', WebsitesController.prototype.removeMedia, 30],
    ['message lu', WebsitesController.prototype.markMessage, 60],
    ['message supprimé', WebsitesController.prototype.removeMessage, 60],
    ['export ZIP', WebsitesController.prototype.export, 10],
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
