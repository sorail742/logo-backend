import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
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
import { JobsService } from './jobs.service';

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
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  get(@Param('jid', ParseUUIDPipe) jid: string, @CurrentWorkspace() ws: WorkspaceContext) {
    return this.jobs.get(jid, { canDownload: ws.canDownload });
  }

  /** Images générées récemment dans ce projet, pour les retrouver après un rechargement. */
  @Get('projects/:pid/jobs/recent-images')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @WorkspaceAccess('VIEWER')
  recentImages(
    @Param('pid', ParseUUIDPipe) pid: string,
    @CurrentWorkspace() ws: WorkspaceContext,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit === undefined ? undefined : Number(limit);
    if (parsed !== undefined && (!Number.isInteger(parsed) || parsed < 1 || parsed > 24)) {
      throw new BadRequestException('limit doit être un entier entre 1 et 24');
    }
    return this.jobs.recentImages(pid, { canDownload: ws.canDownload, limit: parsed });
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
    @CurrentWorkspace() ws: WorkspaceContext,
    @Res() res: Response,
  ) {
    const { data, contentType, name } = await this.jobs.imageContent(pid, assetId, {
      canDownload: ws.canDownload,
    });
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${name.replace(/["\\]/g, '_')}"`);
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
