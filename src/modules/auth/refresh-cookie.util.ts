/** Chemin du cookie de rafraîchissement : limité aux routes d'authentification. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export type RefreshCookieSameSite = 'strict' | 'lax' | 'none';

/**
 * Attributs du cookie de rafraîchissement, partagés entre la pose et
 * l'effacement : un navigateur peut ignorer un effacement dont les attributs
 * (SameSite, Secure, chemin) diffèrent de ceux du cookie posé, ce qui
 * laisserait le jeton de session en place après la déconnexion.
 */
export function refreshCookieOptions(sameSite: RefreshCookieSameSite, nodeEnv: string | undefined) {
  return {
    httpOnly: true,
    // SameSite=None (front et API sur deux sites distincts) impose un cookie sécurisé.
    secure: nodeEnv === 'production' || sameSite === 'none',
    sameSite,
    path: REFRESH_COOKIE_PATH,
  };
}
