import { AuthController } from './auth.controller';

/** Réponses d'authentification (session, jetons, codes) : jamais en cache. */
describe('Cache-Control des réponses auth', () => {
  it.each([
    ['inscription', AuthController.prototype.register],
    ['connexion', AuthController.prototype.login],
    ['connexion Google', AuthController.prototype.google],
    ['rafraîchissement', AuthController.prototype.refresh],
    ['déconnexion', AuthController.prototype.logout],
    ['vérification e-mail', AuthController.prototype.verifyEmail],
    ['mot de passe oublié', AuthController.prototype.forgot],
    ['réinitialisation', AuthController.prototype.reset],
    ['double authentification', AuthController.prototype.setupTotp],
    ['code par téléphone', AuthController.prototype.otpVerify],
  ])('%s : private, no-store', (_label, handler) => {
    const headers = Reflect.getMetadata('__headers__', handler) as {
      name: string;
      value: string;
    }[];
    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'private, no-store' });
  });
});
