import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { JobStatus } from '@prisma/client';
import Redis from 'ioredis';
import { Observable, Subject } from 'rxjs';
import { REDIS } from '../../common/redis/redis.module';
import { jobEventsChannel } from '../../shared/queues';

export interface JobEvent {
  jobId: string;
  status: JobStatus;
  progress?: number;
  error?: string;
}

/** Un événement d'état tient en quelques centaines d'octets (erreur bornée à 500). */
const MAX_MESSAGE_CHARS = 8_192;
const MAX_ERROR_CHARS = 500;
const STATUSES = new Set<string>(Object.values(JobStatus));

/**
 * Lit un message Redis en événement d'état, ou null s'il est illisible.
 * Le canal est interne, mais un message malformé ou démesuré (autre
 * émetteur, version décalée) ne doit ni planter le relais SSE ni être
 * retransmis tel quel au navigateur : on l'ignore, le sondage de repli
 * (relecture toutes les 2 s) donne quand même l'état final.
 */
/**
 * Événement borné champ par champ, ou null s'il est hors forme : mêmes
 * bornes à l'émission (publish) qu'à la lecture (parse), pour qu'aucun
 * champ de plus, statut inconnu ou erreur démesurée ne parte sur le canal
 * ni vers le navigateur.
 */
export function boundedJobEvent(raw: unknown): JobEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const { jobId, status, progress, error } = raw as Record<string, unknown>;
  if (typeof jobId !== 'string' || !jobId || jobId.length > 64) return null;
  if (typeof status !== 'string' || !STATUSES.has(status)) return null;
  const event: JobEvent = { jobId, status: status as JobStatus };
  if (typeof progress === 'number' && Number.isFinite(progress))
    event.progress = Math.min(100, Math.max(0, progress));
  if (typeof error === 'string' && error) event.error = error.slice(0, MAX_ERROR_CHARS);
  return event;
}

export function parseJobEvent(message: string): JobEvent | null {
  if (!message || message.length > MAX_MESSAGE_CHARS) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(message);
  } catch {
    return null;
  }
  return boundedJobEvent(raw);
}

/**
 * Diffusion des changements d'état des tâches entre workers et API via Redis pub/sub,
 * relayés au front par SSE (§11.4 étape 5).
 */
@Injectable()
export class JobEventsService implements OnModuleDestroy {
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<Subject<JobEvent>>>();

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  publish(event: JobEvent) {
    // Même borne à l'émission qu'à la lecture : un événement hors forme
    // n'est pas publié du tout (le sondage de repli donne l'état final).
    const bounded = boundedJobEvent(event);
    if (!bounded) return Promise.resolve(0);
    return this.redis.publish(jobEventsChannel(bounded.jobId), JSON.stringify(bounded));
  }

  stream(jobId: string): Observable<JobEvent> {
    return new Observable<JobEvent>((observer) => {
      const channel = jobEventsChannel(jobId);
      const subject = new Subject<JobEvent>();
      const sub = subject.subscribe(observer);

      const sock = this.getSubscriber();
      let set = this.listeners.get(channel);
      if (!set) {
        set = new Set();
        this.listeners.set(channel, set);
        void sock.subscribe(channel);
      }
      set.add(subject);

      return () => {
        sub.unsubscribe();
        set.delete(subject);
        if (set.size === 0) {
          this.listeners.delete(channel);
          void sock.unsubscribe(channel);
        }
      };
    });
  }

  private getSubscriber(): Redis {
    if (!this.subscriber) {
      this.subscriber = this.redis.duplicate();
      this.subscriber.on('message', (channel: string, message: string) => {
        const event = parseJobEvent(message);
        if (!event) return;
        this.listeners.get(channel)?.forEach((s) => s.next(event));
      });
    }
    return this.subscriber;
  }

  async onModuleDestroy() {
    await this.subscriber?.quit();
  }
}
