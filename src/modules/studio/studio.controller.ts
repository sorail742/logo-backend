import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import type { AuthUser, WorkspaceContext } from '../../common/auth-user';
import { CurrentUser, CurrentWorkspace, WorkspaceAccess } from '../../common/decorators';
import { AuditService } from '../audit/audit.service';
import { projectEvent } from '../projects/project-activity';
import {
  CreateStudioDesignDto,
  CutoutStudioImageDto,
  ExportStudioDesignDto,
  FavoriteStudioDesignDto,
  GenerateStudioImagesDto,
  ListStudioDesignsDto,
  StudioTranslateDto,
  StudioWritingDto,
  UpdateStudioDesignDto,
} from './studio.dto';
import { StudioCutoutService } from './studio-cutout.service';
import { StudioImagesService } from './studio-images.service';
import { toStudioCutoutDto, toStudioTranslateDto, toStudioWritingDto } from './studio.presenter';
import { StudioService } from './studio.service';
import { StudioTranslateService } from './studio-translate.service';
import { StudioWritingService } from './studio-writing.service';

/** Studio de création : documents de pages et d'éléments, exports d'impression. */
@ApiTags('studio')
@ApiBearerAuth()
@Controller()
export class StudioController {
  constructor(
    private readonly studio: StudioService,
    private readonly images: StudioImagesService,
    private readonly cutouts: StudioCutoutService,
    private readonly writing: StudioWritingService,
    private readonly translate: StudioTranslateService,
    private readonly audit: AuditService,
  ) {}

  @Get('projects/:pid/studio-designs')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  list(@Param('pid', ParseUUIDPipe) pid: string, @Query() q: ListStudioDesignsDto) {
    return this.studio.list(pid, q.trash ?? false);
  }

  @Post('projects/:pid/studio-designs')
  @WorkspaceAccess('EDITOR')
  async create(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body() dto: CreateStudioDesignDto,
    @CurrentUser() user: AuthUser,
    @CurrentWorkspace() ws: WorkspaceContext,
  ) {
    const design = await this.studio.create(
      { projectId: pid, workspaceId: ws.workspaceId, actorId: user.id },
      dto,
    );
    await this.audit.log(projectEvent(pid, user.id, 'studio.create', { name: design.name }));
    return design;
  }

  /** Lot de 4 images (1 crédit, quota gratuit quotidien), produit par le worker. */
  @Post('projects/:pid/studio-images')
  @WorkspaceAccess('EDITOR')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async generateImages(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body() dto: GenerateStudioImagesDto,
    @CurrentUser() user: AuthUser,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const job = await this.images.request(
      { projectId: pid, workspaceId: ws.workspaceId, actorId: user.id },
      dto,
      idempotencyKey,
    );
    await this.audit.log(
      projectEvent(pid, user.id, 'studio.images', { style: dto.style, jobId: job.jobId }),
    );
    return job;
  }

  /** Détourage d'une photo par IA (1 crédit, remboursé en cas d'échec du fournisseur). */
  @Post('projects/:pid/studio-cutout')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async cutout(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body() dto: CutoutStudioImageDto,
    @CurrentUser() user: AuthUser,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.cutouts.cutout(
      { projectId: pid, workspaceId: ws.workspaceId, actorId: user.id },
      dto.image,
      idempotencyKey,
    );
    await this.audit.log(projectEvent(pid, user.id, 'studio.cutout'));
    return toStudioCutoutDto(result);
  }

  /** « Écriture magique » : réécrire / raccourcir / allonger / titrer (Groq ou repli local étiqueté). */
  @Post('projects/:pid/studio-writing')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async writeText(@Param('pid', ParseUUIDPipe) pid: string, @Body() dto: StudioWritingDto, @CurrentUser() user: AuthUser) {
    const result = await this.writing.write(dto);
    await this.audit.log(projectEvent(pid, user.id, 'studio.writing', { action: dto.action, provider: result.provider }));
    return toStudioWritingDto(result, dto.text);
  }

  /** Traduction FR ↔ EN des textes d'une création (Groq ou repli local étiqueté). */
  @Post('projects/:pid/studio-translate')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async translateTexts(@Param('pid', ParseUUIDPipe) pid: string, @Body() dto: StudioTranslateDto, @CurrentUser() user: AuthUser) {
    const result = await this.translate.translate(dto);
    await this.audit.log(projectEvent(pid, user.id, 'studio.translate', { target: dto.target, count: dto.texts.length, provider: result.provider }));
    return toStudioTranslateDto(result, dto.texts);
  }

  @Get('studio-designs/:sdid')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  get(@Param('sdid', ParseUUIDPipe) sdid: string) {
    return this.studio.get(sdid);
  }

  /** Sauvegarde automatique de l'éditeur : débit plus large que la limite générale. */
  @Put('studio-designs/:sdid')
  @WorkspaceAccess('EDITOR')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  update(@Param('sdid', ParseUUIDPipe) sdid: string, @Body() dto: UpdateStudioDesignDto) {
    return this.studio.update(sdid, dto);
  }

  @Post('studio-designs/:sdid/duplicate')
  @WorkspaceAccess('EDITOR')
  duplicate(@Param('sdid', ParseUUIDPipe) sdid: string, @CurrentUser() user: AuthUser) {
    return this.studio.duplicate(sdid, user.id);
  }

  /** Favori / non-favori. */
  @Patch('studio-designs/:sdid/favorite')
  @WorkspaceAccess('EDITOR')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  favorite(@Param('sdid', ParseUUIDPipe) sdid: string, @Body() dto: FavoriteStudioDesignDto) {
    return this.studio.setFavorite(sdid, dto.isFavorite);
  }

  /** Suppression douce : corbeille, restaurable par undelete. */
  @Delete('studio-designs/:sdid')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('sdid', ParseUUIDPipe) sdid: string) {
    return this.studio.remove(sdid);
  }

  /** Sortie de corbeille. */
  @Post('studio-designs/:sdid/undelete')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  undelete(@Param('sdid', ParseUUIDPipe) sdid: string) {
    return this.studio.undelete(sdid);
  }

  /** Historique des versions (instantanés, du plus récent au plus ancien). */
  @Get('studio-designs/:sdid/versions')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  listVersions(@Param('sdid', ParseUUIDPipe) sdid: string) {
    return this.studio.listVersions(sdid);
  }

  /** Restaure un instantané (l'état courant part d'abord dans l'historique). */
  @Post('studio-designs/:sdid/versions/:vid/restore')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  restoreVersion(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Param('vid', ParseUUIDPipe) vid: string,
  ) {
    return this.studio.restoreVersion(sdid, vid);
  }

  /** Duplique un instantané en nouvelle création du même projet. */
  @Post('studio-designs/:sdid/versions/:vid/duplicate')
  @WorkspaceAccess('EDITOR')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  duplicateVersion(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Param('vid', ParseUUIDPipe) vid: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.studio.duplicateVersion(sdid, vid, user.id);
  }

  @Post('studio-designs/:sdid/export')
  @WorkspaceAccess('EDITOR', { download: true })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Générée si absente' })
  async export(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Body() dto: ExportStudioDesignDto,
    @CurrentUser() user: AuthUser,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const job = await this.studio.requestExport(
      { projectId: ws.projectId!, workspaceId: ws.workspaceId, actorId: user.id },
      sdid,
      dto,
      idempotencyKey ?? randomUUID(),
    );
    await this.audit.log(
      projectEvent(ws.projectId!, user.id, 'studio.export', {
        format: dto.format,
        jobId: job.jobId,
      }),
    );
    return job;
  }
}
