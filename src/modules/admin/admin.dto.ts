import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlatformRole } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  NotEquals,
} from 'class-validator';
import { CursorPaginationDto } from '../../common/dto/pagination.dto';

/** Motif/note relu dans l'audit : blancs réduits, espaces seuls refusés. */
const normalizeText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Note facultative : espaces seuls = champ absent. */
const normalizeOptionalText = ({ value }: { value: unknown }) => {
  const normalized = normalizeText({ value });
  return normalized === '' ? undefined : normalized;
};

/** Code langue canonique : trimé et en minuscules. */
const normalizeLanguage = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Énumération collée (« admin », « Pending ») : forme canonique en majuscules. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Énumération facultative : espaces seuls = filtre/champ absent. */
const normalizeOptionalEnum = ({ value }: { value: unknown }) => {
  const normalized = normalizeEnum({ value });
  return normalized === '' ? undefined : normalized;
};

/** Booléen de requête collé (« TRUE », « false ») ; autre texte refusé par IsBoolean. */
const normalizeBooleanQuery = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return undefined;
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return value;
};

/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;


export class AdminListUsersDto extends CursorPaginationDto {
  @ApiPropertyOptional({ description: 'Recherche par e-mail, téléphone ou nom' })
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: PlatformRole })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(PlatformRole)
  role?: PlatformRole;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeBooleanQuery)
  @IsBoolean()
  suspended?: boolean;
}

export class AdminUpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  suspended?: boolean;

  @ApiPropertyOptional({ description: 'Réinitialise la double authentification' })
  @IsOptional()
  @IsBoolean()
  resetTwoFactor?: boolean;

  @ApiPropertyOptional({ enum: PlatformRole, description: 'Réservé au super admin' })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsEnum(PlatformRole)
  role?: PlatformRole;
}

export class AdjustCreditsDto {
  @ApiProperty()
  @Transform(normalizeUuid)
  @IsUUID()
  workspaceId: string;

  @ApiProperty({ description: 'Positif pour créditer, négatif pour débiter' })
  // Borné à l'Int32 de la base : un delta démesuré donnait un 500 Prisma
  // au lieu d'un 400 propre.
  @Type(() => Number)
  @IsInt()
  @NotEquals(0)
  @Min(-2_147_483_647)
  @Max(2_147_483_647)
  delta: number;

  @ApiProperty({ description: 'Motif obligatoire (ADM-06)' })
  @Transform(normalizeText)
  @IsString()
  @Length(5, 500)
  reason: string;
}

export class CreditRequestDecisionDto {
  @ApiProperty({ description: 'true : appliquer l’ajustement ; false : le refuser' })
  @IsBoolean()
  approve: boolean;

  @ApiPropertyOptional({ description: 'Note de décision (motif d’un refus)' })
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListCreditRequestsDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'APPROVED', 'REJECTED'] })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED'])
  status?: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export class BlockedTermDto {
  @ApiProperty()
  @Transform(normalizeText)
  @IsString()
  @Length(2, 80)
  term: string;

  @ApiProperty({ example: 'fr' })
  @Transform(normalizeLanguage)
  @IsString()
  @Length(2, 10)
  language: string;

  @ApiProperty({ enum: ['NAME', 'SLOGAN', 'STAMP'] })
  @Transform(normalizeEnum)
  @IsIn(['NAME', 'SLOGAN', 'STAMP'])
  scope: string;
}

export class AuditQueryDto extends CursorPaginationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(80)
  action?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(80)
  entityType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(80)
  entityId?: string;
}

export class ReviewSignatureDto {
  @ApiProperty({ enum: ['APPROVE', 'REJECT'] })
  @Transform(normalizeEnum)
  @IsIn(['APPROVE', 'REJECT'])
  decision: 'APPROVE' | 'REJECT';

  @ApiPropertyOptional({ description: 'Motif transmis à l’espace (obligatoire en pratique pour un refus)' })
  @IsOptional()
  @Transform(normalizeOptionalText)
  @IsString()
  @MaxLength(500)
  note?: string;
}
