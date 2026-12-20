import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SignatureKind } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

/** Clé de modèle canonique : trimée, minuscules, espaces seuls = modèle par défaut. */
const normalizeTemplateId = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  return normalized === '' ? undefined : normalized;
};

export class CreateSignatureDto {
  @ApiProperty({ enum: SignatureKind })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsEnum(SignatureKind)
  kind: SignatureKind;

  @ApiPropertyOptional({ description: 'Modèle de signature e-mail (classic, sidebar…)' })
  @IsOptional()
  @Transform(normalizeTemplateId)
  @IsString()
  @MaxLength(40)
  templateId?: string;

  @ApiProperty({ description: 'Champs de la signature, selon son type' })
  @IsObject()
  data: Record<string, unknown>;

  @ApiPropertyOptional({
    description: 'Habilitation certifiée, obligatoire pour un paraphe ou un cachet (§6.4)',
  })
  @IsOptional()
  @IsBoolean()
  attested?: boolean;
}

export class UpdateSignatureDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeTemplateId)
  @IsString()
  @MaxLength(40)
  templateId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  data?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  attested?: boolean;
}

export class BatchSignaturesDto {
  @ApiProperty({ description: 'CSV : nom, fonction, e-mail, téléphone (séparateur , ou ;)' })
  @IsString()
  @MaxLength(500_000)
  csv: string;

  @ApiPropertyOptional({ description: 'Modèle ; à défaut celui de la signature e-mail du projet' })
  @IsOptional()
  @Transform(normalizeTemplateId)
  @IsString()
  @MaxLength(40)
  templateId?: string;
}

export class PublicEmailSignatureDto {
  @ApiPropertyOptional({ default: 'classic' })
  @IsOptional()
  @Transform(normalizeTemplateId)
  @IsString()
  @MaxLength(40)
  templateId?: string;

  @ApiProperty()
  @IsObject()
  data: Record<string, unknown>;

  @ApiProperty({ description: 'Nom, slogan, couleurs et logo (URL HTTPS) de la structure' })
  @IsObject()
  brand: Record<string, unknown>;
}
