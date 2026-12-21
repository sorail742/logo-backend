import { BillingController } from '../billing/billing.controller';
import { NotificationsController } from '../notifications/notifications.controller';
import { UsersController } from '../users/users.controller';
import { AdminController } from './admin.controller';

/** Réponses personnelles ou de back-office : jamais servies depuis un cache. */
describe('Cache-Control des réponses sensibles', () => {
  it.each([
    ['stats admin', AdminController.prototype.stats],
    ['utilisateurs admin', AdminController.prototype.users],
    ['fiche utilisateur admin', AdminController.prototype.user],
    ['demandes de crédits', AdminController.prototype.creditRequests],
    ['termes bloqués', AdminController.prototype.blockedTerms],
    ['file de modération', AdminController.prototype.moderation],
    ['journal d’audit', AdminController.prototype.auditLogs],
    ['profil personnel', UsersController.prototype.me],
    ['export des données personnelles', UsersController.prototype.export],
    ['notifications', NotificationsController.prototype.list],
    ['grand livre de crédits', BillingController.prototype.ledger],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
