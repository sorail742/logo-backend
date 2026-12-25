import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  type MessageEvent,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  Sse,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { defer, interval, map, merge, of, type Observable } from 'rxjs';
import type { AuthUser, WorkspaceContext } from '../../common/auth-user';
import type { Request, Response } from 'express';
import { CurrentUser, CurrentWorkspace, Public, WorkspaceAccess } from '../../common/decorators';
import { AuditService } from '../audit/audit.service';
import { projectEvent } from '../projects/project-activity';
import {
  CreateStudioDesignDto,
  CutoutStudioImageDto,
  ExportStudioDesignDto,
  FavoriteStudioDesignDto,
  GenerateStudioImagesDto,
  ListStudioDesignsDto,
  SetWebDomainDto,
  SetWebPasswordDto,
  StudioPresenceDto,
  StudioTranslateDto,
  VideoPlanStudioDesignDto,
  StudioWritingDto,
  UpdateStudioDesignDto,
} from './studio.dto';
import { StudioCutoutService } from './studio-cutout.service';
import { StudioImagesService } from './studio-images.service';
import { StudioPresenceService, type PresenceEvent } from './studio-presence.service';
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
    private readonly presence: StudioPresenceService,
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
  async update(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Body() dto: UpdateStudioDesignDto,
    @CurrentUser() user: AuthUser,
  ) {
    const design = await this.studio.update(sdid, dto);
    // Annonce aux autres sessions présentes, sans bloquer la réponse.
    void this.presence
      .announceSaved(sdid, user.id, dto.sessionId ?? null)
      .catch(() => undefined);
    return design;
  }

  /**
   * Battement de présence temps réel (page, curseur, sélection) : rend le
   * roster courant. Débit large, le curseur bouge souvent.
   */
  @Post('studio-designs/:sdid/presence')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  @Throttle({ default: { limit: 900, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  heartbeat(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Body() dto: StudioPresenceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.presence.heartbeat(sdid, user.id, dto);
  }

  /** Départ explicite de la session de présence (fermeture de l'éditeur). */
  @Delete('studio-designs/:sdid/presence')
  @WorkspaceAccess('VIEWER')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  async leavePresence(
    @Param('sdid', ParseUUIDPipe) sdid: string,
    @Query('sessionId') sessionId: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    if (!sessionId || !/^[A-Za-z0-9-]{8,64}$/.test(sessionId)) {
      throw new BadRequestException('sessionId invalide');
    }
    await this.presence.leave(sdid, user.id, sessionId);
  }

  /**
   * Flux de présence (SSE) : roster courant d'abord, puis événements en
   * direct (pair, départ, sauvegarde), plus un roster rafraîchi toutes les
   * 10 s qui sert de keepalive et fait expirer les sessions silencieuses.
   */
  @Sse('studio-designs/:sdid/presence/events')
  @WorkspaceAccess('VIEWER')
  presenceEvents$(@Param('sdid', ParseUUIDPipe) sdid: string): Observable<MessageEvent> {
    const roster = (): PresenceEvent => ({
      kind: 'roster',
      designId: sdid,
      peers: this.presence.roster(sdid),
    });
    return merge(
      defer(() => of(roster())),
      this.presence.stream(sdid),
      interval(10_000).pipe(map(roster)),
    ).pipe(map((data) => ({ type: 'presence', data })));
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

  /** Site web depuis le Studio : état, publication, dépublication (inclus, sans mur payant). */
  @Get('studio-designs/:sdid/website')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  webStatus(@Param('sdid', ParseUUIDPipe) sdid: string) {
    return this.studio.webStatus(sdid);
  }

  @Post('studio-designs/:sdid/website/publish')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async publishWeb(@Param('sdid', ParseUUIDPipe) sdid: string, @CurrentUser() user: AuthUser, @CurrentWorkspace() ws: WorkspaceContext) {
    const state = await this.studio.publishWeb(sdid);
    await this.audit.log(projectEvent(ws.projectId!, user.id, 'studio.website.publish', { slug: state.slug }));
    return state;
  }

  @Post('studio-designs/:sdid/website/unpublish')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async unpublishWeb(@Param('sdid', ParseUUIDPipe) sdid: string, @CurrentUser() user: AuthUser, @CurrentWorkspace() ws: WorkspaceContext) {
    const state = await this.studio.unpublishWeb(sdid);
    await this.audit.log(projectEvent(ws.projectId!, user.id, 'studio.website.unpublish', { slug: state.slug }));
    return state;
  }

  /** Mot de passe du site publié : posé, changé ou retiré (null), inclus. */
  @Post('studio-designs/:sdid/website/password')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async setWebPassword(@Param('sdid', ParseUUIDPipe) sdid: string, @Body() dto: SetWebPasswordDto, @CurrentUser() user: AuthUser, @CurrentWorkspace() ws: WorkspaceContext) {
    const state = await this.studio.setWebPassword(sdid, dto.password);
    await this.audit.log(projectEvent(ws.projectId!, user.id, 'studio.website.password', { protected: state.passwordProtected }));
    return state;
  }

  /** Domaine personnalisé du site publié : rattachement et preuve DNS, inclus. */
  @Post('studio-designs/:sdid/website/domain')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async setWebDomain(@Param('sdid', ParseUUIDPipe) sdid: string, @Body() dto: SetWebDomainDto, @CurrentUser() user: AuthUser, @CurrentWorkspace() ws: WorkspaceContext) {
    const state = await this.studio.setWebDomain(sdid, dto.domain);
    await this.audit.log(projectEvent(ws.projectId!, user.id, 'studio.website.domain', { domain: state.domain }));
    return state;
  }

  @Post('studio-designs/:sdid/website/domain/verify')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async verifyWebDomain(@Param('sdid', ParseUUIDPipe) sdid: string, @CurrentUser() user: AuthUser, @CurrentWorkspace() ws: WorkspaceContext) {
    const state = await this.studio.verifyWebDomain(sdid);
    await this.audit.log(projectEvent(ws.projectId!, user.id, 'studio.website.domain.verify', { domain: state.domain }));
    return state;
  }

  @Post('studio-designs/:sdid/video-plan')
  @WorkspaceAccess('EDITOR', { download: true })
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async videoPlan(@Param('sdid', ParseUUIDPipe) sdid: string, @Body() dto: VideoPlanStudioDesignDto) {
    return this.studio.videoPlan(sdid, dto);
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

/** Site web publié depuis le Studio, sans authentification (servi par le front sous /creation/<adresse>). */
@ApiTags('studio')
@Public()
@Controller('public')
export class PublicDesignSiteController {
  constructor(private readonly studio: StudioService) {}

  @Get('design-sites/:slug')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async page(@Param('slug') slug: string, @Req() req: Request, @Res() res: Response) {
    const cookie = req.headers.cookie ?? '';
    const match = new RegExp(`(?:^|;\\s*)marka_site_${slug.replace(/-/g, '\\-')}=([a-f0-9]{64})`).exec(cookie);
    const html = await this.studio.publicWebHtml(slug, match?.[1]);
    const locked = html.includes('data-marka-locked="1"');
    res.setHeader('Cache-Control', locked ? 'no-store' : 'no-cache');
    if (locked) res.setHeader('X-Marka-Site-Locked', '1');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('text/html; charset=utf-8').send(html);
  }

  /** Même page, servie sous le domaine personnalisé vérifié (en-tête Host). */
  @Get('design-sites-domain')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async domainPage(@Req() req: Request, @Res() res: Response) {
    const { html } = await this.studio.publicWebHtmlByDomain(req.headers.host ?? '', req.headers.cookie ?? '');
    const locked = html.includes('data-marka-locked="1"');
    res.setHeader('Cache-Control', locked ? 'no-store' : 'no-cache');
    if (locked) res.setHeader('X-Marka-Site-Locked', '1');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('text/html; charset=utf-8').send(html);
  }

  @Post('design-sites-domain/unlock')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async domainUnlock(@Req() req: Request, @Body() body: { password?: unknown }, @Res() res: Response) {
    const password = typeof body?.password === 'string' ? body.password.slice(0, 72) : '';
    const host = req.headers.host ?? '';
    const { slug, token } = await this.studio.unlockWebByDomain(host, password);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!token) {
      res.status(HttpStatus.UNAUTHORIZED).type('text/html; charset=utf-8').send(await this.studio.lockedWebHtmlByDomain(host));
      return;
    }
    res.setHeader('Set-Cookie', `marka_site_${slug}=${token}; Path=/; Max-Age=${7 * 24 * 3600}; HttpOnly; SameSite=Lax`);
    res.status(HttpStatus.SEE_OTHER).setHeader('Location', '.').send();
  }

  /**
   * Ouverture d'un site protégé : mot juste = cookie d'accès HttpOnly
   * (7 jours, lié à cette adresse) puis redirection vers la page ;
   * mot faux = page verrouillée avec erreur, essais bornés.
   */
  @Post('design-sites/:slug/unlock')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async unlock(@Param('slug') slug: string, @Body() body: { password?: unknown }, @Res() res: Response) {
    const password = typeof body?.password === 'string' ? body.password.slice(0, 72) : '';
    const token = await this.studio.unlockWeb(slug, password);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!token) {
      res.status(HttpStatus.UNAUTHORIZED).type('text/html; charset=utf-8').send(await this.studio.lockedWebHtml(slug));
      return;
    }
    res.setHeader(
      'Set-Cookie',
      `marka_site_${slug}=${token}; Path=/; Max-Age=${7 * 24 * 3600}; HttpOnly; SameSite=Lax`,
    );
    res.status(HttpStatus.SEE_OTHER).setHeader('Location', '.').send();
  }
}
