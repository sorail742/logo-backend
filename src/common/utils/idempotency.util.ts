import { BadRequestException } from '@nestjs/common';

/**
 * Clé d'idempotence canonique, même règle pour les jobs et le détourage :
 * bords trimés (copier-coller), puis 8 à 128 caractères alphanumériques,
 * `-` ou `_`. Une clé d'espaces ou démesurée ne doit ni passer pour une
 * vraie clé ni gonfler les clés Redis.
 */
export function normalizeIdempotencyKey(key: string | undefined): string {
  const normalized = typeof key === 'string' ? key.trim() : '';
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(normalized)) {
    throw new BadRequestException(
      'En-tête Idempotency-Key obligatoire (8 à 128 caractères alphanumériques, - ou _)',
    );
  }
  return normalized;
}
