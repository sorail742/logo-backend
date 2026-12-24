import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUrl, Length, Matches, MaxLength } from 'class-validator';

/** Même règle qu'à l'inscription : blancs du nom réduits avant stockage. */
const normalizeName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Même règle qu'à l'inscription : « FR »/« fr-FR » acceptés, espaces seuls = champ absent. */
const normalizeLocale = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const locale = value.trim().toLowerCase().split(/[-_]/)[0];
  return locale === '' ? undefined : locale;
};

/** Code pays collé en minuscules (« gn ») : forme ISO majuscule, espaces seuls = champ absent. */
const normalizeCountry = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const country = value.trim().toUpperCase();
  return country === '' ? undefined : country;
};
/**
 * URL d'avatar collée : blancs des bords retirés, espaces seuls = champ absent
 * (avatar conservé, comme locale/pays), schéma et hôte en forme canonique
 * (« HTTPS://CDN.Exemple.GN/Photo.PNG » → « https://cdn.exemple.gn/Photo.PNG »,
 * casse du chemin conservée). Illisible ou non-https : renvoyée trimée,
 * @IsUrl la refuse — jamais de passage silencieux en https.
 */
const normalizeAvatarUrl = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' ? url.href : trimmed;
  } catch {
    return trimmed;
  }
};

import type { AuthUser } from '../../common/auth-user';
import { CurrentUser } from '../../common/decorators';
import { UsersService } from './users.service';

export class UpdateMeDto {
  @ApiPropertyOptional()
  @Transform(normalizeName)
  @IsOptional()
  @IsString()
  @Length(2, 120)
  fullName?: string;

  @ApiPropertyOptional()
  @Transform(normalizeAvatarUrl)
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  // URL signée réelle bien en deçà ; au-delà, refus propre au lieu d'une
  // valeur démesurée stockée puis renvoyée à chaque profil (corps 16 Mo).
  @MaxLength(2048)
  avatarUrl?: string;

  @ApiPropertyOptional({ enum: ['fr', 'en'] })
  @Transform(normalizeLocale)
  @IsOptional()
  @Matches(/^(fr|en)$/)
  locale?: string;

  @ApiPropertyOptional({ example: 'GN', description: 'Code pays ISO 3166-1 alpha-2' })
  @Transform(normalizeCountry)
  @IsOptional()
  @Matches(/^[A-Z]{2}$/)
  country?: string;
}

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  me(@CurrentUser() user: AuthUser) {
    return this.users.profile(user.id);
  }

  @Patch()
  @Header('Cache-Control', 'private, no-store')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    return this.users.update(user.id, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', 'private, no-store')
  remove(@CurrentUser() user: AuthUser) {
    return this.users.softDelete(user.id);
  }

  /** Export des données personnelles (§14.3). */
  @Get('export')
  @Header('Cache-Control', 'private, no-store')
  export(@CurrentUser() user: AuthUser) {
    return this.users.exportData(user.id);
  }
}
