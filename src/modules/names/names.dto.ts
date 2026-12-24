import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntityType, NameStyle } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';

/** Texte relu = texte envoyé au fournisseur : blancs réduits partout. */
const normalizeText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Texte optionnel : espaces seuls = champ absent. */
const normalizeOptionalText = ({ value }: { value: unknown }) => {
  const normalized = normalizeText({ value });
  return normalized === '' ? undefined : normalized;
};

/** Listes de l'essai public : entrées normalisées, vides et doublons (casse ignorée) retirés. */
const normalizeTags = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;
  const seen = new Set<string>();
  return value
    .map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : item))
    .filter((item) => {
      if (typeof item !== 'string' || item === '') return typeof item !== 'string';
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

/** Énumération collée (« association », « descriptive ») : forme canonique. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Styles collés : forme canonique, entrées vides et doublons retirés. */
const normalizeStyles = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;
  const seen = new Set<string>();
  return value
    .map((item) => (typeof item === 'string' ? item.trim().toUpperCase() : item))
    .filter((item) => {
      if (typeof item !== 'string' || item === '') return typeof item !== 'string';
      if (seen.has(item)) return false;
      seen.add(item);
      return true;
    });
};

/** Langue collée (« FR », « fr-FR ») : sous-tag primaire, espaces seuls = absente. */
const normalizeLanguage = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase().split(/[-_]/)[0];
  return normalized === '' ? undefined : normalized;
};

/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Identifiant facultatif : espaces seuls = absent ; `null` explicite conservé. */
const normalizeOptionalUuid = ({ value }: { value: unknown }) => {
  const normalized = normalizeUuid({ value });
  return normalized === '' ? undefined : normalized;
};

export class GenerateNamesDto {
  @ApiPropertyOptional({ example: 'plus court', description: 'Retour pour relancer (NOM-13)' })
  // Retour de relance relu = retour envoyé au fournisseur : blancs
  // réduits, espaces seuls = aucun retour (pas d'instruction vide).
  @Transform(normalizeOptionalText)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  feedback?: string;

  @ApiPropertyOptional({
    description: '« Plus proche de celui-ci » : identifiant d’un nom du projet',
  })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  referenceNameId?: string;
}


/** Booléen de requête collé (« TRUE », « false ») ; autre texte refusé par IsBoolean. */
const normalizeBooleanQuery = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return undefined;
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return value;
};

export class ListNamesDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeBooleanQuery)
  @IsBoolean()
  favorites?: boolean;

  @ApiPropertyOptional({ description: 'Inclure les noms rejetés (exclus par défaut)' })
  @IsOptional()
  @Transform(normalizeBooleanQuery)
  @IsBoolean()
  rejected?: boolean;
}

export class UpdateNameDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFavorite?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isRejected?: boolean;
}

export class RunChecksDto {
  @ApiPropertyOptional({ description: 'Ignorer le cache de 24 h' })
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

export class VoteDto {
  @ApiProperty({ enum: [1, -1] })
  @Type(() => Number)
  @IsIn([1, -1])
  value: 1 | -1;
}

export class ChooseNameDto {
  @ApiProperty()
  @Transform(normalizeUuid)
  @IsUUID()
  nameId: string;
}

/** Essai sans compte : brief minimal (§13.4). */
export class PublicNameTryDto {
  @ApiProperty({ enum: EntityType })
  @Transform(normalizeEnum)
  @IsEnum(EntityType)
  entityType: EntityType;

  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @Length(1, 120)
  sector: string;

  @ApiPropertyOptional({ description: 'Mission en une phrase ; à défaut, les mots-clés' })
  @Transform(normalizeOptionalText)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  mission?: string;

  @ApiPropertyOptional({ type: [String] })
  @Transform(normalizeTags)
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  values?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Mots-clés du formulaire d’essai' })
  @Transform(normalizeTags)
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  keywords?: string[];

  @ApiPropertyOptional({ enum: NameStyle, isArray: true })
  @Transform(normalizeStyles)
  @IsOptional()
  @IsArray()
  @IsEnum(NameStyle, { each: true })
  nameStyles?: NameStyle[];

  @ApiPropertyOptional({ enum: ['fr', 'en'] })
  @Transform(normalizeLanguage)
  @IsOptional()
  @IsIn(['fr', 'en'])
  language?: string;
}
