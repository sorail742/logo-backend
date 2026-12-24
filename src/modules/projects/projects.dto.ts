import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EntityType, NameStyle, ProjectStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CursorPaginationDto } from '../../common/dto/pagination.dto';


/** Texte relu = texte stocké/envoyé : blancs réduits partout. */
const normalizeText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Nom existant optionnel : espaces seuls = champ absent. */
const normalizeOptionalText = ({ value }: { value: unknown }) => {
  const normalized = normalizeText({ value });
  return normalized === '' ? undefined : normalized;
};

/** Énumération collée (« association », « draft ») : forme canonique. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Énumération optionnelle : espaces seuls = champ absent / aucun filtre. */
const normalizeOptionalEnum = ({ value }: { value: unknown }) => {
  const normalized = normalizeEnum({ value });
  return normalized === '' ? undefined : normalized;
};

/** Langues collées (« FR », « fr-FR ») : sous-tag primaire, vides et doublons retirés. */
const normalizeLanguages = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;
  const seen = new Set<string>();
  return value
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase().split(/[-_]/)[0] : item))
    .filter((item) => {
      if (typeof item !== 'string' || item === '') return typeof item !== 'string';
      if (seen.has(item)) return false;
      seen.add(item);
      return true;
    });
};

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

export class CreateProjectDto {
  @ApiProperty({ enum: EntityType })
  @Transform(normalizeEnum)
  @IsEnum(EntityType)
  entityType: EntityType;

  @ApiProperty({ example: 'Projet association jeunesse' })
  @Transform(normalizeText)
  @IsString()
  @Length(1, 120)
  title: string;

  @ApiPropertyOptional({ description: 'Parcours « J’ai déjà un nom » (§2.2) : devient le nom retenu' })
  @Transform(normalizeOptionalText)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  existingName?: string;
}

export class UpdateProjectDto {
  @ApiPropertyOptional()
  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @Length(1, 120)
  title?: string;

  @ApiPropertyOptional({ enum: EntityType })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(EntityType)
  entityType?: EntityType;

  @ApiPropertyOptional({ enum: ProjectStatus })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;
}

export class ListProjectsDto extends CursorPaginationDto {
  @ApiPropertyOptional({ enum: EntityType })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(EntityType)
  type?: EntityType;

  @ApiPropertyOptional({ enum: ProjectStatus })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;

  @ApiPropertyOptional({ description: 'Recherche dans le titre' })
  // Titre stocké normalisé : la recherche l'est aussi, sinon un
  // copier-coller avec retours ligne ou blancs multiples ne trouve
  // rien ; une recherche d'espaces seuls = aucun filtre.
  @Transform(normalizeOptionalText)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: 'Afficher la corbeille' })
  // « TRUE » collé ne doit pas retomber silencieusement sur la liste
  // active ; autre texte refusé plutôt qu'interprété comme faux.
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase();
    if (normalized === '') return undefined;
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    return value;
  })
  @IsOptional()
  @IsBoolean()
  trash?: boolean;

  @ApiPropertyOptional({ enum: ['recent', 'name'], description: 'Tri de la liste projets' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() || undefined : value))
  @IsOptional()
  @IsEnum(['recent', 'name'])
  sort?: 'recent' | 'name';
}



/** Listes du brief : entrées normalisées, vides retirées, doublons (casse ignorée) retirés. */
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

/** Brief de nommage (NOM-01 à NOM-04). */
export class BriefDto {
  @ApiProperty({ example: 'Éducation' })
  @Transform(normalizeText)
  @IsString()
  @Length(1, 120)
  sector: string;

  @ApiProperty({ maxLength: 500 })
  @Transform(normalizeText)
  @IsString()
  @MaxLength(500)
  mission: string;

  @ApiProperty({ type: [String], example: ['solidarité', 'jeunesse'] })
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  values: string[];

  @ApiPropertyOptional()
  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  audience?: string;

  @ApiProperty({ type: [String], example: ['fr'] })
  @Transform(normalizeLanguages)
  @IsArray()
  @IsIn(['fr', 'en'], { each: true })
  languages: string[];

  @ApiProperty({ enum: NameStyle, isArray: true })
  @Transform(normalizeStyles)
  @IsArray()
  @IsEnum(NameStyle, { each: true })
  nameStyles: NameStyle[];

  @ApiPropertyOptional({ minimum: 3, maximum: 30 })
  @IsOptional()
  @IsInt()
  @Min(3)
  @Max(30)
  maxLength?: number;

  @ApiProperty({ type: [String] })
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  mustInclude: string[];

  @ApiProperty({ type: [String] })
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  mustAvoid: string[];

  @ApiPropertyOptional({ example: 'inspirant' })
  @Transform(normalizeText)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  tone?: string;
}
