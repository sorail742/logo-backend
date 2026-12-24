import { AdminController } from './admin.controller';

/** Back-office : chaque route est bornée et sa réponse ne passe jamais par un cache. */
describe('AdminController, limites et cache', () => {
  it.each([
    ['stats', AdminController.prototype.stats, 30],
    ['utilisateurs', AdminController.prototype.users, 60],
    ['fiche utilisateur', AdminController.prototype.user, 60],
    ['mise à jour utilisateur', AdminController.prototype.updateUser, 20],
    ['ajustement de crédits', AdminController.prototype.adjust, 10],
    ['proposition d’ajustement', AdminController.prototype.requestCredits, 20],
    ['demandes de crédits', AdminController.prototype.creditRequests, 60],
    ['décision de crédits', AdminController.prototype.decideCredits, 10],
    ['termes bloqués', AdminController.prototype.blockedTerms, 60],
    ['ajout de terme bloqué', AdminController.prototype.addBlockedTerm, 20],
    ['retrait de terme bloqué', AdminController.prototype.removeBlockedTerm, 10],
    ['file de modération', AdminController.prototype.moderation, 60],
    ['revue de signature', AdminController.prototype.reviewSignature, 20],
    ['journal d’audit', AdminController.prototype.auditLogs, 30],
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
