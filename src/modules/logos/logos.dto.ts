import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { EXPORT_FORMATS, PNG_SIZES, type ExportFormat } from '../../render/logo-assets';
import { LOGO_STYLES, LOGO_TYPES, type LogoType } from '../../render/logo-spec';
import type { LogoStyle } from '../../render/color';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Couleur collée (« 0F766E », « #F59E0B ») : forme canonique #rrggbb. */
const normalizeHex = (value: unknown) => {
  if (typeof value !== 'string') return value;
  const color = value.trim().toLowerCase();
  return /^[0-9a-f]{6}$/.test(color) ? `#${color}` : color;
};

/** Palette : couleurs canoniques, doublons (casse incluse) retirés. */
const normalizePalette = ({ value }: { value: unknown }) =>
  Array.isArray(value) ? [...new Set(value.map(normalizeHex))] : value;

/** Énumération collée (« wordmark », « Modern ») : forme canonique majuscule. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
/** Idem, mais espaces seuls = champ absent (moteur optionnel). */
const normalizeOptionalEnum = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toUpperCase();
  return normalized === '' ? undefined : normalized;
};
/** Formats d'export collés (« PDF », « png ») : minuscules, doublons retirés. */
const normalizeFormats = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [...new Set(value.map((f) => (typeof f === 'string' ? f.trim().toLowerCase() : f)).filter((f) => f !== ''))]
    : value;
/** Tailles collées en texte (« 512 ») : nombres, doublons retirés. */
const normalizeSizes = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [...new Set(value.map((n) => (typeof n === 'string' ? Number(n.trim()) : n)))]
    : value;

/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Identifiant facultatif : espaces seuls = absent ; `null` explicite conservé. */
const normalizeOptionalUuid = ({ value }: { value: unknown }) => {
  const normalized = normalizeUuid({ value });
  return normalized === '' ? undefined : normalized;
};

export class GenerateLogosDto {
  @ApiProperty({ enum: LOGO_TYPES, description: 'LOGO-01' })
  @Transform(normalizeEnum)
  @IsIn(LOGO_TYPES)
  type: LogoType;

  @ApiProperty({ enum: LOGO_STYLES, description: 'LOGO-02' })
  @Transform(normalizeEnum)
  @IsIn(LOGO_STYLES)
  style: LogoStyle;

  @ApiPropertyOptional({ enum: ['SVG_COMPOSER', 'IMAGE_VECTORIZE'], default: 'SVG_COMPOSER' })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsIn(['SVG_COMPOSER', 'IMAGE_VECTORIZE'])
  engine?: 'SVG_COMPOSER' | 'IMAGE_VECTORIZE';

  @ApiPropertyOptional({
    example: ['#0f766e', '#f59e0b'],
    description: '2 à 4 couleurs ; sinon palette proposée selon le style (LOGO-03)',
  })
  @Transform(normalizePalette)
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @Matches(HEX, { each: true })
  palette?: string[];

  @ApiPropertyOptional({ example: 'plus simple', description: 'Retour pour relancer (LOGO-06)' })
  // Retour de relance relu = retour envoyé au fournisseur : blancs
  // réduits, espaces seuls = aucun retour (pas d'instruction vide).
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const text = value.trim().replace(/\s+/g, ' ');
    return text === '' ? undefined : text;
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  feedback?: string;

  @ApiPropertyOptional({ description: 'Logo du projet servant de référence à la relance' })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  referenceLogoId?: string;
}

export class ImportLogoDto {
  @ApiPropertyOptional({ description: 'Source SVG (1 Mo au plus), nettoyée côté serveur' })
  @IsOptional()
  @IsString()
  @MaxLength(1_000_000)
  svg?: string;

  @ApiPropertyOptional({ description: 'Image PNG en data URL (2 Mo au plus)' })
  @IsOptional()
  @IsString()
  @MaxLength(2_800_000)
  @Matches(/^data:image\/png;base64,/)
  pngDataUrl?: string;

  @ApiPropertyOptional({
    description: 'Palette extraite par le front ; sinon extraite ici (LOGO-07)',
  })
  @Transform(normalizePalette)
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @Matches(HEX, { each: true })
  palette?: string[];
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

export class ListLogosDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeBooleanQuery)
  @IsBoolean()
  favorites?: boolean;
}

export class UpdateLogoDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isFavorite?: boolean;
}

export class SaveVersionDto {
  @ApiProperty({ description: 'Spécification du logo (LogoSpec), validée côté serveur' })
  @IsObject()
  spec: Record<string, unknown>;

  @ApiPropertyOptional({ example: 'Version validée par le bureau', description: 'LOGO-13' })
  // Étiquette relue dans la liste des versions : blancs réduits,
  // espaces seuls = aucune étiquette (pas un libellé vide affiché).
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const text = value.trim().replace(/\s+/g, ' ');
    return text === '' ? undefined : text;
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;
}

export class VariantsDto {
  @ApiPropertyOptional({ description: 'Version à décliner (par défaut : la dernière)' })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  versionId?: string;
}

export class LogoVariantsDto extends VariantsDto {
  @ApiPropertyOptional({
    description: 'Version blanche sans fond (pose sur une création du Studio)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  transparent?: boolean;
}

export class ExportLogoDto extends VariantsDto {
  @ApiPropertyOptional({ enum: EXPORT_FORMATS, isArray: true, default: EXPORT_FORMATS })
  @Transform(normalizeFormats)
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsIn(EXPORT_FORMATS, { each: true })
  formats?: ExportFormat[];

  @ApiPropertyOptional({ enum: PNG_SIZES, isArray: true, default: PNG_SIZES })
  @Transform(normalizeSizes)
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @Type(() => Number)
  @IsIn(PNG_SIZES, { each: true })
  sizes?: number[];

  @ApiPropertyOptional({ default: true, description: 'Pack icônes d’app (LOGO-22)' })
  @IsOptional()
  @IsBoolean()
  iconPack?: boolean;

  @ApiPropertyOptional({ default: true, description: 'Formats réseaux sociaux (LOGO-23)' })
  @IsOptional()
  @IsBoolean()
  social?: boolean;
}
