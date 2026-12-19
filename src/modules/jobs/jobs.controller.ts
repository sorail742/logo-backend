import { Controller, Get, MessageEvent, Param, ParseUUIDPipe, Post, Sse } from '@nestjs/common';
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
  recentImages(@Param('pid', ParseUUIDPipe) pid: string, @CurrentWorkspace() ws: WorkspaceContext) {
    return this.jobs.recentImages(pid, { canDownload: ws.canDownload });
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
