/**
 * Réponses 2FA relues avant envoi : le secret d'activation ne sort que dans
 * sa forme base32 bornée avec son URL otpauth Marka, et les codes de secours
 * (affichés une seule fois) dans leur forme exacte — jamais un champ de plus.
 */
export function toTotpSetupDto(secret: string, otpauthUrl: string) {
  const cleanSecret = /^[A-Z2-7]{16,64}$/.test(secret) ? secret : '';
  const cleanUrl =
    otpauthUrl.length <= 512 &&
    otpauthUrl.startsWith('otpauth://totp/') &&
    otpauthUrl.includes('issuer=Marka')
      ? otpauthUrl
      : '';
  return { secret: cleanSecret, otpauthUrl: cleanUrl };
}

/** Codes de secours : forme `xxxx-xxxx` de l'alphabet de génération, 20 max. */
export function cleanBackupCodes(codes: unknown): string[] {
  if (!Array.isArray(codes)) return [];
  return codes
    .filter(
      (code): code is string =>
        typeof code === 'string' && /^[0-9a-z]{4}-[0-9a-z]{4}$/.test(code),
    )
    .slice(0, 20);
}

/**
 * Session relue avant envoi : le jeton d'accès ne sort que dans sa forme JWT
 * bornée (trois segments base64url), avec le profil déjà passé par
 * toUserDto — jamais le jeton de rafraîchissement ni un champ de plus.
 * Un jeton hors forme sort vide : le front le dit en clair au lieu de
 * stocker une session inutilisable.
 */
export function toSessionDto(accessToken: string, user: unknown) {
  const cleanToken =
    accessToken.length <= 4096 &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)
      ? accessToken
      : '';
  return { accessToken: cleanToken, tokenType: 'Bearer', user };
}
