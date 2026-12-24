import type { Slogan } from '@prisma/client';
import { SLOGAN_KINDS, SLOGAN_TONES } from '../../shared/ai-schemas';

/**
 * Slogan relu pour l'affichage : champs du contrat front seulement — le
 * champ interne `similarTo` (slogan connu trop proche, SIG-04) ne sort
 * jamais — et bornes de la génération/retouche (texte 300). Un type ou un
 * ton inconnu en base retombe sur SLOGAN / null au lieu de casser l'écran.
 */
export function toSloganDto(slogan: Slogan) {
  const fields = slogan as unknown as Record<string, unknown>;
  const text = (value: unknown, max: number) =>
    typeof value === 'string' && value.length <= max ? value : '';
  return {
    id: text(fields.id, 80),
    projectId: text(fields.projectId, 80),
    // Texte essentiel à l'écran : borné par troncature, jamais démesuré.
    text: typeof fields.text === 'string' ? fields.text.slice(0, 300) : '',
    kind: (SLOGAN_KINDS as readonly string[]).includes(fields.kind as string)
      ? (fields.kind as (typeof SLOGAN_KINDS)[number])
      : 'SLOGAN',
    tone: (SLOGAN_TONES as readonly string[]).includes(fields.tone as string)
      ? (fields.tone as (typeof SLOGAN_TONES)[number])
      : null,
    isFavorite: fields.isFavorite === true,
    isChosen: fields.isChosen === true,
    createdAt: slogan.createdAt,
  };
}
