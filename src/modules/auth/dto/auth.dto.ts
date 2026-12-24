import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';

/** Nom relu partout (accueil, initiales, espace personnel) = nom stocké : blancs réduits. */
const normalizeName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** E-mail collé avec espaces/majuscules : forme canonique stockée et recherchée. */
const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Code TOTP (6 chiffres) ou code de secours (8 caractères, tiret facultatif). */
/** Code collé depuis l'application d'authentification (« 123 456 ») : espaces retirés. */
const normalizeCode = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\s/g, '') : value;

/** Téléphone collé avec espaces/tirets/points (« +224 624-28-48-74 ») : forme E.164. */
const normalizePhone = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/[\s.()-]/g, '') : value;

/** Locale collée (« FR », « fr-FR », « en_US ») : sous-tag primaire en minuscules, espaces seuls = absente. */
const normalizeLocale = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const locale = value.trim().toLowerCase().split(/[-_]/)[0];
  return locale === '' ? undefined : locale;
};

const TOTP_OR_BACKUP_CODE = /^(\d{6}|[0-9a-z]{4}-?[0-9a-z]{4})$/;

/** Code de connexion collé (« 123 456 », « ABCD EFGH ») : blancs retirés, minuscules ; vide = absent (déclenche MFA_REQUIRED, pas un 400). */
const normalizeTotpCode = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const code = value.replace(/\s/g, '').toLowerCase();
  return code === '' ? undefined : code;
};

/** Jeton collé depuis un e-mail ou un lien, blancs aux bords : trimé, vide refusé par MinLength. */
const normalizeToken = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RegisterDto {
  @ApiProperty({ example: 'aissatou@example.org' })
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiProperty({ example: 'Aïssatou Diallo' })
  @Transform(normalizeName)
  @IsString()
  @Length(2, 120)
  fullName: string;

  @ApiPropertyOptional({ default: 'fr', enum: ['fr', 'en'] })
  @Transform(normalizeLocale)
  @IsOptional()
  @Matches(/^(fr|en)$/)
  locale?: string;
}

export class LoginDto {
  @ApiProperty()
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @ApiProperty()
  @IsString()
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({
    description: 'Code TOTP à 6 chiffres, ou code de secours xxxx-xxxx, si la double authentification est active',
  })
  @Transform(normalizeTotpCode)
  @IsOptional()
  @Matches(TOTP_OR_BACKUP_CODE)
  totpCode?: string;
}

export class GoogleLoginDto {
  @ApiProperty({ description: 'ID token renvoyé par Google Identity Services' })
  @Transform(normalizeToken)
  @IsString()
  @MinLength(1)
  // Un jeton Google réel fait ~1–2 Ko ; au-delà, refus propre avant
  // toute vérification (le corps JSON accepte jusqu'à 16 Mo).
  @MaxLength(8192)
  idToken: string;

  @ApiPropertyOptional()
  @Transform(normalizeTotpCode)
  @IsOptional()
  @Matches(TOTP_OR_BACKUP_CODE)
  totpCode?: string;
}

export class TokenDto {
  @ApiProperty()
  @Transform(normalizeToken)
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  token: string;
}

export class ForgotPasswordDto {
  @ApiProperty()
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty()
  @Transform(normalizeToken)
  @IsString()
  @MinLength(1)
  @MaxLength(8192)
  token: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;
}

export class TotpCodeDto {
  @ApiProperty({ example: '123456' })
  @Transform(normalizeCode)
  @Matches(/^\d{6}$/)
  code: string;
}

export class OtpRequestDto {
  @ApiProperty({ example: '+224620000000' })
  @Transform(normalizePhone)
  @Matches(/^\+\d{8,15}$/)
  phone: string;
}

export class OtpVerifyDto extends OtpRequestDto {
  @ApiProperty()
  @Transform(normalizeCode)
  @Matches(/^\d{6}$/)
  code: string;
}
