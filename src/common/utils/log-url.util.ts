/**
 * Masque les secrets portés par une URL avant journalisation ou renvoi
 * dans une erreur : jeton d'un kit partagé ou d'un BAT (segment de chemin)
 * et signature d'un fichier signé (paramètre `sig`). Le reste de l'URL
 * reste lisible pour le diagnostic.
 */
export function maskSensitiveUrl(url: string): string {
  return url
    .replace(/(public\/(?:kits|proofs)\/)[^/?#]+/g, '$1[redacted]')
    .replace(/([?&](?:sig|token|password)=)[^&#]*/gi, '$1[redacted]');
}
