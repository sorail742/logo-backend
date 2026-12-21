import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/** Adresse publique canonique : accents retirés, séparateurs en tirets simples. */
export function normalizeSiteSlug(value: unknown): unknown {
  return typeof value === 'string'
    ? value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    : value;
}

/** Modification du site : contenu (validé par le schéma partagé avec le rendu), adresse, logo. */
/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Identifiant facultatif : espaces seuls = absent ; `null` explicite conservé. */
const normalizeOptionalUuid = ({ value }: { value: unknown }) => {
  const normalized = normalizeUuid({ value });
  return normalized === '' ? undefined : normalized;
};

export class UpdateWebsiteDto {
  @ApiPropertyOptional({ description: 'Contenu complet du site (sections, couleurs, polices…)' })
  @IsOptional()
  @IsObject()
  content?: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Adresse publique : /site/<slug>' })
  @IsOptional()
  @Transform(({ value }) => normalizeSiteSlug(value))
  @IsString()
  @MaxLength(48)
  slug?: string;

  @ApiPropertyOptional({ description: 'Logo affiché ; null : favori ou plus récent du projet' })
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  logoId?: string | null;
}

/** Image téléversée (JPEG, PNG ou WebP, 4 Mo au plus). */
export class AddWebsiteMediaDto {
  @IsString()
  @MaxLength(5_600_000)
  @Matches(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
  dataUrl!: string;

  // Texte alternatif relu par les lecteurs d'écran : blancs réduits,
  // espaces seuls = image décorative (alt vide), jamais de blancs stockés.
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MaxLength(160)
  alt?: string;
}

export class MarkMessageDto {
  @IsBoolean()
  read!: boolean;
}

/**
 * Message du formulaire de contact d'un site publié (corps JSON ou formulaire encodé).
 * `website` est un champ piège invisible : rempli, le message est ignoré.
 */
export class SiteMessageDto {
  // Nom relu dans l'onglet Messages et la notification : blancs réduits,
  // espaces seuls refusés avant le service.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  // E-mail canonique comme l'authentification et les invitations :
  // trim + minuscules, espaces seuls = absent (ValidateIf ci-dessous).
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @ValidateIf((_o, value) => value !== '')
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MaxLength(40)
  phone?: string;

  // Bords trimés, paragraphes internes conservés (affichage pre-line).
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  message!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}
