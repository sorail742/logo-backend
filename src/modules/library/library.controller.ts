import { Controller, Get, Header, Param, ParseIntPipe, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { FONTS } from '../../render/fonts';
import { searchIcons } from '../../render/icons';
import { AiProvider } from '../ai/ai-provider';
import { StudioCutoutService } from '../studio/studio-cutout.service';
import {
  toCapabilitiesDto,
  toFontDto,
  toIconDto,
  toTemplateDto,
} from './library.presenter';
import { PhotosService, type PhotoOrientation } from './photos.service';

/** Recherche collée : blancs réduits, espaces seuls = recherche absente. */
const normalizeOptionalSearch = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().replace(/\s+/g, ' ');
  return normalized === '' ? undefined : normalized;
};

/** Énumération facultative collée (« stamp », « Portrait », « FR ») : casse canonique, espaces seuls = absent. */
const normalizeOptionalUpper = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toUpperCase();
  return normalized === '' ? undefined : normalized;
};
const normalizeOptionalLower = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  return normalized === '' ? undefined : normalized;
};

/** Langue régionale collée (« fr-FR », « en_US ») : sous-tag primaire, espaces seuls = absent. */
const normalizeOptionalLanguage = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase().split(/[-_]/)[0];
  return normalized === '' ? undefined : normalized;
};

/** Page collée (« 2 ») ; vide = première page, texte illisible refusé par IsInt. */
const normalizeOptionalPage = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  return normalized === '' ? undefined : Number(normalized);
};

export class SearchIconsDto {
  @ApiPropertyOptional({ example: 'école' })
  @IsOptional()
  @Transform(normalizeOptionalSearch)
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class ListTemplatesDto {
  @ApiPropertyOptional({ enum: ['EMAIL_SIGNATURE', 'STAMP', 'BRAND_GUIDE'] })
  @IsOptional()
  @Transform(normalizeOptionalUpper)
  @IsIn(['EMAIL_SIGNATURE', 'STAMP', 'BRAND_GUIDE'])
  kind?: string;
}

export class SearchPhotosDto {
  @ApiPropertyOptional({ example: 'marché coloré', description: 'Vide : sélection du moment' })
  @IsOptional()
  @Transform(normalizeOptionalSearch)
  @IsString()
  @MaxLength(80)
  q?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(normalizeOptionalPage)
  @IsInt()
  @Min(1)
  @Max(50)
  page?: number;

  @ApiPropertyOptional({ enum: ['landscape', 'portrait', 'square'] })
  @IsOptional()
  @Transform(normalizeOptionalLower)
  @IsIn(['landscape', 'portrait', 'square'])
  orientation?: PhotoOrientation;

  @ApiPropertyOptional({ enum: ['fr', 'en'], description: 'Langue de la recherche' })
  @IsOptional()
  @Transform(normalizeOptionalLanguage)
  @IsIn(['fr', 'en'])
  locale?: 'fr' | 'en';
}

/**
 * Bibliothèque graphique interne (§5.5, §13.7) : icônes et polices sous licence libre, modèles.
 * Seuls ces éléments entrent dans la composition des logos.
 */
@ApiTags('library')
@ApiBearerAuth()
@Controller('library')
export class LibraryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: PhotosService,
    private readonly ai: AiProvider,
    private readonly cutouts: StudioCutoutService,
  ) {}

  /** Ressources activées sur cette plateforme (le front adapte le Studio en conséquence). */
  @Get('capabilities')
  capabilities() {
    return toCapabilitiesDto({
      aiImages: { provider: this.ai.name, demo: this.ai.demo },
      photos: this.photos.enabled,
      cutout: this.cutouts.enabled,
    });
  }

  /** Banque de photos (Pexels) : 501 NOT_AVAILABLE tant qu'aucune clé n'est configurée. */
  @Get('photos')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  searchPhotos(@Query() dto: SearchPhotosDto) {
    return this.photos.search(dto);
  }

  @Get('photos/:id/file')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  async photoFile(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const file = await this.photos.file(id);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.type(file.contentType).send(file.data);
  }

  @Get('icons')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Header('Cache-Control', 'private, max-age=60')
  icons(@Query() dto: SearchIconsDto) {
    return searchIcons(dto.q ?? '').map(toIconDto);
  }

  @Get('fonts')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Header('Cache-Control', 'private, max-age=60')
  fonts() {
    return FONTS.map(toFontDto);
  }

  @Get('templates')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Header('Cache-Control', 'private, max-age=60')
  async templates(@Query() dto: ListTemplatesDto) {
    const rows = await this.prisma.template.findMany({
      where: { isActive: true, ...(dto.kind && { kind: dto.kind }) },
      orderBy: { name: 'asc' },
      take: 100,
    });
    return rows.map(toTemplateDto);
  }
}
