import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Texte relu tel quel dans le fil : bords retirés, paragraphes internes conservés. */
const trimBody = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Type collé en minuscules (« logo ») : forme canonique majuscule. */
const normalizeTarget = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Filtre facultatif : espaces seuls = aucun filtre. */
const normalizeOptionalTarget = ({ value }: { value: unknown }) => {
  const normalized = normalizeTarget({ value });
  return normalized === '' ? undefined : normalized;
};

/**
 * Éléments commentables (COL-02) ; PROJECT et KIT pour les échanges généraux, DESIGN pour une
 * création du Studio (commentaire épinglé sur la page).
 */
export const COMMENT_TARGETS = [
  'PROJECT',
  'NAME',
  'LOGO',
  'SIGNATURE',
  'SLOGAN',
  'KIT',
  'DESIGN',
] as const;
export type CommentTarget = (typeof COMMENT_TARGETS)[number];

/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Identifiant facultatif : espaces seuls = absent ; `null` explicite conservé. */
const normalizeOptionalUuid = ({ value }: { value: unknown }) => {
  const normalized = normalizeUuid({ value });
  return normalized === '' ? undefined : normalized;
};

/** Épingle d'un commentaire sur une page du Studio, en proportion de la page. */
export class CommentAnchorDto {
  @Transform(trimBody)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  pageId!: string;

  @IsNumber()
  @Min(0)
  @Max(1)
  x!: number;

  @IsNumber()
  @Min(0)
  @Max(1)
  y!: number;
}

export class CreateCommentDto {
  @Transform(normalizeTarget)
  @IsIn(COMMENT_TARGETS)
  targetType!: CommentTarget;

  @Transform(normalizeUuid)
  @IsUUID()
  targetId!: string;

  @Transform(trimBody)
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  body!: string;

  @ApiPropertyOptional({ description: 'Épingle sur une page (création du Studio)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CommentAnchorDto)
  anchor?: CommentAnchorDto;

  @ApiPropertyOptional({ description: 'Réponse dans le fil de ce commentaire' })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  parentId?: string;
}

export class UpdateCommentDto {
  @IsBoolean()
  resolved!: boolean;
}

export class ListCommentsDto {
  @ApiPropertyOptional({ enum: COMMENT_TARGETS })
  @IsOptional()
  @Transform(normalizeOptionalTarget)
  @IsIn(COMMENT_TARGETS)
  targetType?: CommentTarget;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  targetId?: string;
}
