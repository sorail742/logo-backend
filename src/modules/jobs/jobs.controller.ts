import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  MessageEvent,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  Sse,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  concat,
  defer,
  distinctUntilChanged,
  from,
  interval,
  map,
  merge,
  Observable,
  of,
  switchMap,
  takeWhile,
} from 'rxjs';
import type { Response } from 'express';
import type { WorkspaceContext } from '../../common/auth-user';
import { CurrentWorkspace, WorkspaceAccess } from '../../common/decorators';
import { JobEventsService } from './job-events.service';
import { IMAGE_ASPECTS, IMAGE_STYLES } from '../../shared/ai-schemas';
import { JobsService } from './jobs.service';


/** Paramètre de requête collé (« TRUE », « Recent », espaces) ramené à sa forme canonique ; vide = absent. */
function normalizeQueryValue(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : undefined;
}

@ApiTags('jobs')
@ApiBearerAuth()
@Controller()
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly events: JobEventsService,
  ) {}

  // Lecture d'état sondée pendant les générations (toutes les 1 à 2 s) :
  // le plafond global de 60/min la couperait en pleine génération.
  @Get('jobs/:jid')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  get(@Param('jid', ParseUUIDPipe) jid: string, @CurrentWorkspace() ws: WorkspaceContext) {
    return this.jobs.get(jid, { canDownload: ws.canDownload });
  }

  /** Images générées récemment dans ce projet, pour les retrouver après un rechargement. */
  @Get('projects/:pid/jobs/recent-images')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  // URL signées + idées privées : jamais en cache partagé ni navigateur.
  @Header('Cache-Control', 'private, no-store')
  recentImages(
    @Param('pid', ParseUUIDPipe) pid: string,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query('limit') limit?: string,
    @Query('sort') sort?: string,
    @Query('style') style?: string,
    @Query('q') q?: string,
    @Query('favorite') favorite?: string,
    @Query('aspect') aspect?: string,
    @Query('provider') provider?: string,
    @Query('period') period?: string,
    @Query('withPalette') withPalette?: string,
    @Query('palette') palette?: string,
    @Query('cost') cost?: string,
    @Query('withTitle') withTitle?: string,
    @Query('withoutFavorite') withoutFavorite?: string,
    @Query('withoutTitle') withoutTitle?: string,
    @Query('withoutPalette') withoutPalette?: string,
    @Query('withStyle') withStyle?: string,
    @Query('withoutStyle') withoutStyle?: string,
    @Query('multipleImages') multipleImages?: string,
    @Query('singleImage') singleImage?: string,
    @Query('allFavorites') allFavorites?: string,
    @Query('allTitled') allTitled?: string,
    @Query('partiallyFavorites') partiallyFavorites?: string,
    @Query('partiallyTitled') partiallyTitled?: string,
    @Query('nonSquare') nonSquare?: string,
    @Query('nonPortrait') nonPortrait?: string,
    @Query('nonLandscape') nonLandscape?: string,
    @Query('richPalette') richPalette?: string,
    @Query('simplePalette') simplePalette?: string,
    @Query('detailedPrompt') detailedPrompt?: string,
    @Query('concisePrompt') concisePrompt?: string,
    @Query('withoutPrompt') withoutPrompt?: string,
    @Query('withPrompt') withPrompt?: string,
    @Query('withAspect') withAspect?: string,
    @Query('withoutAspect') withoutAspect?: string,
    @Query('withDimensions') withDimensions?: string,
    @Query('withoutDimensions') withoutDimensions?: string,
    @Query('withDuration') withDuration?: string,
    @Query('withoutDuration') withoutDuration?: string,
    @Query('withProvider') withProvider?: string,
    @Query('withoutProvider') withoutProvider?: string,
    @Query('withSize') withSize?: string,
    @Query('withoutSize') withoutSize?: string,
    @Query('withFinishedAt') withFinishedAt?: string,
    @Query('withoutFinishedAt') withoutFinishedAt?: string,
    @Query('withStartedAt') withStartedAt?: string,
    @Query('withoutStartedAt') withoutStartedAt?: string,
    @Query('withCreatedAt') withCreatedAt?: string,
    @Query('withoutCreatedAt') withoutCreatedAt?: string,
    @Query('withCost') withCost?: string,
    @Query('withoutCost') withoutCost?: string,
    @Query('incoherentDates') incoherentDates?: string,
    @Query('coherentDates') coherentDates?: string,
    @Query('withMimeType') withMimeType?: string,
  ) {
    // Valeurs collées (majuscules, espaces, vide) normalisées avant validation, comme les DTO.
    limit = limit?.trim() ? limit.trim() : undefined;
    sort = normalizeQueryValue(sort);
    style = normalizeQueryValue(style);
    aspect = normalizeQueryValue(aspect);
    provider = normalizeQueryValue(provider);
    period = normalizeQueryValue(period);
    cost = normalizeQueryValue(cost);
    favorite = normalizeQueryValue(favorite);
    withPalette = normalizeQueryValue(withPalette);
    withTitle = normalizeQueryValue(withTitle);
    withoutFavorite = normalizeQueryValue(withoutFavorite);
    withoutTitle = normalizeQueryValue(withoutTitle);
    withoutPalette = normalizeQueryValue(withoutPalette);
    withStyle = normalizeQueryValue(withStyle);
    withoutStyle = normalizeQueryValue(withoutStyle);
    multipleImages = normalizeQueryValue(multipleImages);
    singleImage = normalizeQueryValue(singleImage);
    allFavorites = normalizeQueryValue(allFavorites);
    allTitled = normalizeQueryValue(allTitled);
    partiallyFavorites = normalizeQueryValue(partiallyFavorites);
    partiallyTitled = normalizeQueryValue(partiallyTitled);
    nonSquare = normalizeQueryValue(nonSquare);
    nonPortrait = normalizeQueryValue(nonPortrait);
    nonLandscape = normalizeQueryValue(nonLandscape);
    richPalette = normalizeQueryValue(richPalette);
    simplePalette = normalizeQueryValue(simplePalette);
    detailedPrompt = normalizeQueryValue(detailedPrompt);
    concisePrompt = normalizeQueryValue(concisePrompt);
    withoutPrompt = normalizeQueryValue(withoutPrompt);
    withPrompt = normalizeQueryValue(withPrompt);
    withAspect = normalizeQueryValue(withAspect);
    withoutAspect = normalizeQueryValue(withoutAspect);
    withDimensions = normalizeQueryValue(withDimensions);
    withoutDimensions = normalizeQueryValue(withoutDimensions);
    withDuration = normalizeQueryValue(withDuration);
    withoutDuration = normalizeQueryValue(withoutDuration);
    withProvider = normalizeQueryValue(withProvider);
    withoutProvider = normalizeQueryValue(withoutProvider);
    withSize = normalizeQueryValue(withSize);
    withoutSize = normalizeQueryValue(withoutSize);
    withFinishedAt = normalizeQueryValue(withFinishedAt);
    withoutFinishedAt = normalizeQueryValue(withoutFinishedAt);
    withStartedAt = normalizeQueryValue(withStartedAt);
    withoutStartedAt = normalizeQueryValue(withoutStartedAt);
    withCreatedAt = normalizeQueryValue(withCreatedAt);
    withoutCreatedAt = normalizeQueryValue(withoutCreatedAt);
    withCost = normalizeQueryValue(withCost);
    withoutCost = normalizeQueryValue(withoutCost);
    incoherentDates = normalizeQueryValue(incoherentDates);
    coherentDates = normalizeQueryValue(coherentDates);
    withMimeType = normalizeQueryValue(withMimeType);
    palette = palette?.trim() ? palette.split(',').map((c) => c.trim().toLowerCase()).join(',') : undefined;
    q = q?.replace(/\s+/g, ' ').trim() || undefined;
    const parsed = limit === undefined ? undefined : Number(limit);
    if (parsed !== undefined && (!Number.isInteger(parsed) || parsed < 1 || parsed > 24)) {
      throw new BadRequestException('limit doit être un entier entre 1 et 24');
    }
    if (sort !== undefined && sort !== 'recent' && sort !== 'oldest' && sort !== 'favorites' && sort !== 'fastest' && sort !== 'slowest' && sort !== 'cheapest' && sort !== 'priciest' && sort !== 'largest' && sort !== 'smallest' && sort !== 'resolution' && sort !== 'title' && sort !== 'title-desc' && sort !== 'most-images' && sort !== 'fewest-images' && sort !== 'most-favorites' && sort !== 'fewest-favorites' && sort !== 'most-titled' && sort !== 'fewest-titled' && sort !== 'low-resolution' && sort !== 'most-colors' && sort !== 'fewest-colors' && sort !== 'widest' && sort !== 'tallest' && sort !== 'narrowest' && sort !== 'shortest' && sort !== 'most-square' && sort !== 'least-square' && sort !== 'longest-prompt' && sort !== 'shortest-prompt') {
      throw new BadRequestException('sort doit valoir recent, oldest, favorites, fastest, slowest, cheapest, priciest, largest, smallest, resolution, title, title-desc, most-images, fewest-images, most-favorites, fewest-favorites, most-titled, fewest-titled, low-resolution, most-colors, fewest-colors, widest, tallest, narrowest, shortest, most-square, least-square, longest-prompt ou shortest-prompt');
    }
    if (
      style !== undefined &&
      style !== 'auto' &&
      !(IMAGE_STYLES as readonly string[]).includes(style)
    ) {
      throw new BadRequestException('style inconnu');
    }
    if (aspect !== undefined && !(IMAGE_ASPECTS as readonly string[]).includes(aspect)) {
      throw new BadRequestException('aspect inconnu');
    }
    if (provider !== undefined && provider !== 'mock' && provider !== 'cloudflare-flux') {
      throw new BadRequestException('provider inconnu');
    }
    if (period !== undefined && period !== 'today' && period !== 'week' && period !== 'month') {
      throw new BadRequestException('period doit valoir today, week ou month');
    }
    if (withPalette !== undefined && withPalette !== 'true' && withPalette !== 'false') {
      throw new BadRequestException('withPalette doit valoir true ou false');
    }
    // Palette exacte : 2 à 6 couleurs #rrggbb séparées par des virgules.
    const paletteColors = palette === undefined ? undefined : palette.split(',');
    if (
      paletteColors !== undefined &&
      (paletteColors.length < 2 ||
        paletteColors.length > 6 ||
        paletteColors.some((color) => !/^#[0-9a-fA-F]{6}$/.test(color)))
    ) {
      throw new BadRequestException('palette doit contenir 2 à 6 couleurs #rrggbb');
    }
    if (cost !== undefined && cost !== 'free' && cost !== 'paid') {
      throw new BadRequestException('cost doit valoir free ou paid');
    }
    if (withTitle !== undefined && withTitle !== 'true' && withTitle !== 'false') {
      throw new BadRequestException('withTitle doit valoir true ou false');
    }
    if (favorite !== undefined && favorite !== 'true' && favorite !== 'false') {
      throw new BadRequestException('favorite doit valoir true ou false');
    }
    if (withoutFavorite !== undefined && withoutFavorite !== 'true' && withoutFavorite !== 'false') {
      throw new BadRequestException('withoutFavorite doit valoir true ou false');
    }
    if (withoutTitle !== undefined && withoutTitle !== 'true' && withoutTitle !== 'false') {
      throw new BadRequestException('withoutTitle doit valoir true ou false');
    }
    if (withoutPalette !== undefined && withoutPalette !== 'true' && withoutPalette !== 'false') {
      throw new BadRequestException('withoutPalette doit valoir true ou false');
    }
    if (withStyle !== undefined && withStyle !== 'true' && withStyle !== 'false') {
      throw new BadRequestException('withStyle doit valoir true ou false');
    }
    if (withoutStyle !== undefined && withoutStyle !== 'true' && withoutStyle !== 'false') {
      throw new BadRequestException('withoutStyle doit valoir true ou false');
    }
    if (multipleImages !== undefined && multipleImages !== 'true' && multipleImages !== 'false') {
      throw new BadRequestException('multipleImages doit valoir true ou false');
    }
    if (singleImage !== undefined && singleImage !== 'true' && singleImage !== 'false') {
      throw new BadRequestException('singleImage doit valoir true ou false');
    }
    if (allFavorites !== undefined && allFavorites !== 'true' && allFavorites !== 'false') {
      throw new BadRequestException('allFavorites doit valoir true ou false');
    }
    if (allTitled !== undefined && allTitled !== 'true' && allTitled !== 'false') {
      throw new BadRequestException('allTitled doit valoir true ou false');
    }
    if (partiallyFavorites !== undefined && partiallyFavorites !== 'true' && partiallyFavorites !== 'false') {
      throw new BadRequestException('partiallyFavorites doit valoir true ou false');
    }
    if (partiallyTitled !== undefined && partiallyTitled !== 'true' && partiallyTitled !== 'false') {
      throw new BadRequestException('partiallyTitled doit valoir true ou false');
    }
    if (nonSquare !== undefined && nonSquare !== 'true' && nonSquare !== 'false') {
      throw new BadRequestException('nonSquare doit valoir true ou false');
    }
    if (nonPortrait !== undefined && nonPortrait !== 'true' && nonPortrait !== 'false') {
      throw new BadRequestException('nonPortrait doit valoir true ou false');
    }
    if (nonLandscape !== undefined && nonLandscape !== 'true' && nonLandscape !== 'false') {
      throw new BadRequestException('nonLandscape doit valoir true ou false');
    }
    if (richPalette !== undefined && richPalette !== 'true' && richPalette !== 'false') {
      throw new BadRequestException('richPalette doit valoir true ou false');
    }
    if (simplePalette !== undefined && simplePalette !== 'true' && simplePalette !== 'false') {
      throw new BadRequestException('simplePalette doit valoir true ou false');
    }
    if (detailedPrompt !== undefined && detailedPrompt !== 'true' && detailedPrompt !== 'false') {
      throw new BadRequestException('detailedPrompt doit valoir true ou false');
    }
    if (concisePrompt !== undefined && concisePrompt !== 'true' && concisePrompt !== 'false') {
      throw new BadRequestException('concisePrompt doit valoir true ou false');
    }
    if (withoutPrompt !== undefined && withoutPrompt !== 'true' && withoutPrompt !== 'false') {
      throw new BadRequestException('withoutPrompt doit valoir true ou false');
    }
    if (withPrompt !== undefined && withPrompt !== 'true' && withPrompt !== 'false') {
      throw new BadRequestException('withPrompt doit valoir true ou false');
    }
    if (withAspect !== undefined && withAspect !== 'true' && withAspect !== 'false') {
      throw new BadRequestException('withAspect doit valoir true ou false');
    }
    if (withoutAspect !== undefined && withoutAspect !== 'true' && withoutAspect !== 'false') {
      throw new BadRequestException('withoutAspect doit valoir true ou false');
    }
    if (withDimensions !== undefined && withDimensions !== 'true' && withDimensions !== 'false') {
      throw new BadRequestException('withDimensions doit valoir true ou false');
    }
    if (withoutDimensions !== undefined && withoutDimensions !== 'true' && withoutDimensions !== 'false') {
      throw new BadRequestException('withoutDimensions doit valoir true ou false');
    }
    if (withDuration !== undefined && withDuration !== 'true' && withDuration !== 'false') {
      throw new BadRequestException('withDuration doit valoir true ou false');
    }
    if (withoutDuration !== undefined && withoutDuration !== 'true' && withoutDuration !== 'false') {
      throw new BadRequestException('withoutDuration doit valoir true ou false');
    }
    if (withProvider !== undefined && withProvider !== 'true' && withProvider !== 'false') {
      throw new BadRequestException('withProvider doit valoir true ou false');
    }
    if (withoutProvider !== undefined && withoutProvider !== 'true' && withoutProvider !== 'false') {
      throw new BadRequestException('withoutProvider doit valoir true ou false');
    }
    if (withSize !== undefined && withSize !== 'true' && withSize !== 'false') {
      throw new BadRequestException('withSize doit valoir true ou false');
    }
    if (withoutSize !== undefined && withoutSize !== 'true' && withoutSize !== 'false') {
      throw new BadRequestException('withoutSize doit valoir true ou false');
    }
    if (withFinishedAt !== undefined && withFinishedAt !== 'true' && withFinishedAt !== 'false') {
      throw new BadRequestException('withFinishedAt doit valoir true ou false');
    }
    if (withoutFinishedAt !== undefined && withoutFinishedAt !== 'true' && withoutFinishedAt !== 'false') {
      throw new BadRequestException('withoutFinishedAt doit valoir true ou false');
    }
    if (withStartedAt !== undefined && withStartedAt !== 'true' && withStartedAt !== 'false') {
      throw new BadRequestException('withStartedAt doit valoir true ou false');
    }
    if (withoutStartedAt !== undefined && withoutStartedAt !== 'true' && withoutStartedAt !== 'false') {
      throw new BadRequestException('withoutStartedAt doit valoir true ou false');
    }
    if (withCreatedAt !== undefined && withCreatedAt !== 'true' && withCreatedAt !== 'false') {
      throw new BadRequestException('withCreatedAt doit valoir true ou false');
    }
    if (withoutCreatedAt !== undefined && withoutCreatedAt !== 'true' && withoutCreatedAt !== 'false') {
      throw new BadRequestException('withoutCreatedAt doit valoir true ou false');
    }
    if (withCost !== undefined && withCost !== 'true' && withCost !== 'false') {
      throw new BadRequestException('withCost doit valoir true ou false');
    }
    if (withoutCost !== undefined && withoutCost !== 'true' && withoutCost !== 'false') {
      throw new BadRequestException('withoutCost doit valoir true ou false');
    }
    if (incoherentDates !== undefined && incoherentDates !== 'true' && incoherentDates !== 'false') {
      throw new BadRequestException('incoherentDates doit valoir true ou false');
    }
    if (coherentDates !== undefined && coherentDates !== 'true' && coherentDates !== 'false') {
      throw new BadRequestException('coherentDates doit valoir true ou false');
    }
    if (withMimeType !== undefined && withMimeType !== 'true' && withMimeType !== 'false') {
      throw new BadRequestException('withMimeType doit valoir true ou false');
    }
    const search = q?.trim();
    if (search !== undefined && search.length > 80) {
      throw new BadRequestException('q doit faire 80 caractères au plus');
    }
    return this.jobs.recentImages(pid, {
      canDownload: ws.canDownload,
      limit: parsed,
      sort,
      style,
      q: search || undefined,
      favorite: favorite === 'true',
      aspect,
      provider,
      period,
      withPalette: withPalette === 'true',
      palette: paletteColors,
      cost,
      withTitle: withTitle === 'true',
      withoutFavorite: withoutFavorite === 'true',
      withoutTitle: withoutTitle === 'true',
      withoutPalette: withoutPalette === 'true',
      withStyle: withStyle === 'true',
      withoutStyle: withoutStyle === 'true',
      multipleImages: multipleImages === 'true',
      singleImage: singleImage === 'true',
      allFavorites: allFavorites === 'true',
      allTitled: allTitled === 'true',
      partiallyFavorites: partiallyFavorites === 'true',
      partiallyTitled: partiallyTitled === 'true',
      nonSquare: nonSquare === 'true',
      nonPortrait: nonPortrait === 'true',
      nonLandscape: nonLandscape === 'true',
      richPalette: richPalette === 'true',
      simplePalette: simplePalette === 'true',
      detailedPrompt: detailedPrompt === 'true',
      concisePrompt: concisePrompt === 'true',
      withoutPrompt: withoutPrompt === 'true',
      withPrompt: withPrompt === 'true',
      withAspect: withAspect === 'true',
      withoutAspect: withoutAspect === 'true',
      withDimensions: withDimensions === 'true',
      withoutDimensions: withoutDimensions === 'true',
      withDuration: withDuration === 'true',
      withoutDuration: withoutDuration === 'true',
      withProvider: withProvider === 'true',
      withoutProvider: withoutProvider === 'true',
      withSize: withSize === 'true',
      withoutSize: withoutSize === 'true',
      withFinishedAt: withFinishedAt === 'true',
      withoutFinishedAt: withoutFinishedAt === 'true',
      withStartedAt: withStartedAt === 'true',
      withoutStartedAt: withoutStartedAt === 'true',
      withCreatedAt: withCreatedAt === 'true',
      withoutCreatedAt: withoutCreatedAt === 'true',
      withCost: withCost === 'true',
      withoutCost: withoutCost === 'true',
      incoherentDates: incoherentDates === 'true',
      coherentDates: coherentDates === 'true',
      withMimeType: withMimeType === 'true',
    });
  }

  /** Idées déjà générées dans ce projet, pour les relancer en un toucher depuis le main IA. */
  @Get('projects/:pid/jobs/recent-prompts')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  @Header('Cache-Control', 'private, no-store')
  recentPrompts(@Param('pid', ParseUUIDPipe) pid: string, @Query('limit') limit?: string) {
    limit = limit?.trim() ? limit.trim() : undefined;
    const parsed = limit === undefined ? undefined : Number(limit);
    if (parsed !== undefined && (!Number.isInteger(parsed) || parsed < 1 || parsed > 12)) {
      throw new BadRequestException('limit doit être un entier entre 1 et 12');
    }
    return this.jobs.recentPrompts(pid, { limit: parsed });
  }

  /** Compteurs réels du projet (générations, images, favoris) pour le main IA. */
  @Get('projects/:pid/jobs/image-stats')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  @Header('Cache-Control', 'private, no-store')
  imageStats(@Param('pid', ParseUUIDPipe) pid: string) {
    return this.jobs.imageStats(pid);
  }

  /** Export CSV de l'historique d'images du projet (métadonnées, aucune URL signée). */
  @Get('projects/:pid/jobs/images-export.csv')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  async exportImagesCsv(@Param('pid', ParseUUIDPipe) pid: string, @Res() res: Response) {
    const csv = await this.jobs.exportImagesCsv(pid);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="marka-images.csv"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(csv);
  }

  /** Détail d'une image générée (aperçu plein écran) : URL signée fraîche + métadonnées assainies. */
  @Get('projects/:pid/jobs/images/:assetId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  @Header('Cache-Control', 'private, no-store')
  imageDetail(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @CurrentWorkspace() ws: WorkspaceContext,
  ) {
    return this.jobs.imageDetail(pid, assetId, { canDownload: ws.canDownload });
  }

  /**
   * Octets d'une image générée du projet, via l'API authentifiée (le fetch
   * navigateur de l'URL signée S3 est bloqué par CORS : feuille blanche dans
   * le Studio). Référence par assetId seulement, jamais d'URL cliente.
   */
  @Get('projects/:pid/jobs/images/:assetId/content')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  async imageContent(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Query('download') download: string | undefined,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Res() res: Response,
  ) {
    download = normalizeQueryValue(download);
    if (download !== undefined && download !== 'true' && download !== 'false') {
      throw new BadRequestException('Paramètre download invalide (true ou false)');
    }
    const { data, contentType, name } = await this.jobs.imageContent(pid, assetId, {
      canDownload: ws.canDownload,
    });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(data.length));
    // inline pour l'aperçu/Studio, attachment quand l'utilisateur télécharge :
    // le navigateur enregistre alors le fichier sous son nom parlant.
    const disposition = download === 'true' ? 'attachment' : 'inline';
    res.setHeader('Content-Disposition', `${disposition}; filename="${name.replace(/["\\]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(data);
  }

  /** Suppression d'une image générée du projet (historique du main IA). */
  @Delete('projects/:pid/jobs/images/:assetId')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @WorkspaceAccess('EDITOR')
  deleteImage(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
  ) {
    return this.jobs.deleteImage(pid, assetId);
  }

  /** Favori d'une image générée : étoile persistée, retrouvée dans l'historique. */
  @Post('projects/:pid/jobs/images/:assetId/favorite')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @WorkspaceAccess('EDITOR')
  setFavorite(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Body() body: { favorite?: unknown },
  ) {
    if (typeof body?.favorite !== 'boolean') {
      throw new BadRequestException('favorite doit être un booléen');
    }
    return this.jobs.setFavorite(pid, assetId, body.favorite);
  }

  /** Titre personnalisé d'une image générée (null pour le retirer). */
  @Post('projects/:pid/jobs/images/:assetId/title')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @WorkspaceAccess('EDITOR')
  setTitle(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Body() body: { title?: unknown },
  ) {
    if (body?.title !== null && typeof body?.title !== 'string') {
      throw new BadRequestException('title doit être un texte ou null');
    }
    // Blancs internes (tabulations, retours ligne collés) réduits à un
    // espace : le titre stocké est celui relu dans la grille, pas un refus.
    const title =
      typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : null;
    if (
      title !== null &&
      (title.length < 1 || title.length > 60 || [...title].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
    ) {
      throw new BadRequestException('title doit faire entre 1 et 60 caractères');
    }
    return this.jobs.setTitle(pid, assetId, title);
  }

  /** Annulation d'une génération encore en file (remboursement automatique). */
  @Post('jobs/:jid/cancel')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @WorkspaceAccess('EDITOR')
  cancel(@Param('jid', ParseUUIDPipe) jid: string) {
    return this.jobs.cancel(jid);
  }

  /**
   * Flux SSE : état courant, puis chaque changement jusqu'à un état final. Une tâche peut se
   * terminer entre la lecture de son état et l'abonnement Redis : l'état est donc aussi relu
   * toutes les 2 s, pour ne jamais manquer la fin.
   */
  @Sse('jobs/:jid/events')
  @WorkspaceAccess('VIEWER')
  events$(@Param('jid', ParseUUIDPipe) jid: string): Observable<MessageEvent> {
    const read = () =>
      from(this.jobs.get(jid, { canDownload: false })).pipe(
        map((job) => ({ jobId: job.id, status: job.status, error: job.error ?? undefined })),
      );
    const live$ = this.events.stream(jid);
    const poll$ = interval(2000).pipe(switchMap(read));
    return defer(read).pipe(
      switchMap((initial) => {
        if (this.jobs.isTerminal(initial.status)) return of(initial);
        return concat(of(initial), merge(live$, poll$)).pipe(
          distinctUntilChanged((a, b) => a.status === b.status),
          takeWhile((e) => !this.jobs.isTerminal(e.status), true),
        );
      }),
      map((data) => ({ type: 'job', data })),
    );
  }
}
