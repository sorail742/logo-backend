import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/** Activation, modification ou révocation du lien de partage (KIT-05). */
export class ShareKitDto {
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional({ description: 'Mot de passe facultatif (4 à 100 caractères)' })
  // Révocation (enabled=false) : les champs du formulaire sont ignorés,
  // un mot de passe périmé ne doit jamais empêcher de couper le lien.
  @ValidateIf((o: ShareKitDto) => o.enabled)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(100)
  password?: string;

  @ApiPropertyOptional({ description: 'Date d’expiration ISO 8601, null pour un lien permanent' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsOptional()
  @ValidateIf((o: ShareKitDto, value) => o.enabled && value !== null)
  @IsISO8601()
  expiresAt?: string | null;
}
