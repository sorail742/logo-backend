import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { Observable, Subject } from 'rxjs';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REDIS } from '../../common/redis/redis.module';

/**
 * Présence temps réel dans le Studio (parité Canva, tranche présence +
 * curseurs + annonce de sauvegarde) : qui est sur la création, sur quelle
 * page, où est son curseur, combien d'éléments il a sélectionnés, et quand
 * quelqu'un vient de sauvegarder (pour proposer le rechargement au lieu
 * d'écraser en silence). Inclus sans mur payant, comme tout Marka.
 *
 * Le roster vit en mémoire de l'instance (expiration 20 s sans battement) ;
 * les événements voyagent entre instances par Redis pub/sub, bornés champ
 * par champ à l'émission comme à la lecture, puis relayés au front par SSE.
 */

export interface PresencePeer {
  userId: string;
  sessionId: string;
  name: string;
  color: string;
  pageIndex: number;
  cursor: { x: number; y: number } | null;
  selectionCount: number;
  updatedAt: number;
}

export type PresenceEvent =
  | { kind: 'roster'; designId: string; peers: PresencePeer[] }
  | { kind: 'peer'; designId: string; peer: PresencePeer }
  | { kind: 'leave'; designId: string; userId: string; sessionId: string }
  | {
      kind: 'saved';
      designId: string;
      userId: string;
      sessionId: string | null;
      name: string;
      updatedAt: number;
    };

/**
 * Palette de présence Marka : vert et ambre d'abord, puis des teintes
 * lisibles sur fond blanc ou crème (curseur + étiquette nom). Pas de
 * violet Canva : l'identité reste celle de Marka.
 */
export const PRESENCE_COLORS = [
  '#0B7A3E',
  '#B26A00',
  '#175CD3',
  '#B42318',
  '#0E7490',
  '#C11574',
  '#93370D',
  '#475467',
] as const;

/** Un roster plein (24 pairs) tient largement sous cette borne. */
const MAX_MESSAGE_CHARS = 32_768;
const MAX_ID_CHARS = 64;
const MAX_NAME_CHARS = 80;
const MAX_PEERS = 24;
const MAX_DESIGNS = 500;
const PEER_TTL_MS = 20_000;
const MAX_PAGE_INDEX = 999;
const MIN_CURSOR = -2_000;
const MAX_CURSOR = 20_000;
const MAX_SELECTION = 500;
/** Horodatage plausible (avant 2100) : un updatedAt absurde est hors forme. */
const MAX_UPDATED_AT = 4_102_444_800_000;
const CHANNEL_PREFIX = 'marka:studio-presence:';
const COLOR_SET = new Set<string>(PRESENCE_COLORS);

export function studioPresenceChannel(designId: string): string {
  return `${CHANNEL_PREFIX}${designId}`;
}

/** Couleur stable d'une session : même personne, même couleur partout. */
export function presenceColor(userId: string, sessionId: string): string {
  const key = `${userId}:${sessionId}`;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length];
}

function boundedId(raw: unknown): string | null {
  return typeof raw === 'string' && raw.length > 0 && raw.length <= MAX_ID_CHARS ? raw : null;
}

/** Nom affichable : blancs réduits, borné ; vide après nettoyage = hors forme. */
function boundedName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_CHARS).trim();
  return name ? name : null;
}

function boundedInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

function boundedUpdatedAt(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > MAX_UPDATED_AT)
    return null;
  return Math.floor(raw);
}

function boundedCursor(raw: unknown): { x: number; y: number } | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return undefined;
  const { x, y } = raw as Record<string, unknown>;
  if (typeof x !== 'number' || !Number.isFinite(x)) return undefined;
  if (typeof y !== 'number' || !Number.isFinite(y)) return undefined;
  const clamp = (v: number) => Math.min(MAX_CURSOR, Math.max(MIN_CURSOR, v));
  return { x: clamp(x), y: clamp(y) };
}

function boundedPeer(raw: unknown): PresencePeer | null {
  if (!raw || typeof raw !== 'object') return null;
  const peer = raw as Record<string, unknown>;
  const userId = boundedId(peer.userId);
  const sessionId = boundedId(peer.sessionId);
  const name = boundedName(peer.name);
  const color = typeof peer.color === 'string' && COLOR_SET.has(peer.color) ? peer.color : null;
  const pageIndex = boundedInt(peer.pageIndex, 0, MAX_PAGE_INDEX);
  const cursor = boundedCursor(peer.cursor);
  const selectionCount = boundedInt(peer.selectionCount, 0, MAX_SELECTION);
  const updatedAt = boundedUpdatedAt(peer.updatedAt);
  if (!userId || !sessionId || !name || !color) return null;
  if (pageIndex === null || cursor === undefined || selectionCount === null || updatedAt === null)
    return null;
  return { userId, sessionId, name, color, pageIndex, cursor, selectionCount, updatedAt };
}

/**
 * Événement borné champ par champ, ou null s'il est hors forme : mêmes
 * bornes à l'émission (publish) qu'à la lecture (parse), pour qu'aucun
 * champ de plus, couleur hors palette ou roster démesuré ne parte sur le
 * canal ni vers le navigateur.
 */
export function boundedPresenceEvent(raw: unknown): PresenceEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;
  const designId = boundedId(event.designId);
  if (!designId) return null;
  switch (event.kind) {
    case 'roster': {
      if (!Array.isArray(event.peers)) return null;
      const peers = event.peers
        .slice(0, MAX_PEERS)
        .map(boundedPeer)
        .filter((peer): peer is PresencePeer => peer !== null);
      return { kind: 'roster', designId, peers };
    }
    case 'peer': {
      const peer = boundedPeer(event.peer);
      return peer ? { kind: 'peer', designId, peer } : null;
    }
    case 'leave': {
      const userId = boundedId(event.userId);
      const sessionId = boundedId(event.sessionId);
      return userId && sessionId ? { kind: 'leave', designId, userId, sessionId } : null;
    }
    case 'saved': {
      const userId = boundedId(event.userId);
      const sessionId = event.sessionId === null ? null : boundedId(event.sessionId);
      const name = boundedName(event.name);
      const updatedAt = boundedUpdatedAt(event.updatedAt);
      if (!userId || (sessionId === null && event.sessionId !== null)) return null;
      if (!name || updatedAt === null) return null;
      return { kind: 'saved', designId, userId, sessionId, name, updatedAt };
    }
    default:
      return null;
  }
}

export function parsePresenceEvent(message: string): PresenceEvent | null {
  if (!message || message.length > MAX_MESSAGE_CHARS) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(message);
  } catch {
    return null;
  }
  return boundedPresenceEvent(raw);
}

export interface PresenceHeartbeatInput {
  sessionId: string;
  pageIndex: number;
  cursor?: { x: number; y: number } | null;
  selectionCount?: number;
}

@Injectable()
export class StudioPresenceService implements OnModuleDestroy {
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<Subject<PresenceEvent>>>();
  /** Roster par création : clé userId:sessionId (un onglet = une présence). */
  private readonly rosters = new Map<string, Map<string, PresencePeer>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Battement de présence : met à jour le roster local, diffuse le pair aux
   * autres instances et rend le roster courant. Au-delà de 24 pairs, le
   * nouvel arrivant n'est pas ajouté au roster mais le reçoit quand même.
   */
  async heartbeat(
    designId: string,
    userId: string,
    input: PresenceHeartbeatInput,
  ): Promise<{ me: PresencePeer; peers: PresencePeer[] }> {
    const me: PresencePeer = {
      userId,
      sessionId: input.sessionId,
      name: await this.resolveName(userId),
      color: presenceColor(userId, input.sessionId),
      pageIndex: input.pageIndex,
      cursor: input.cursor ?? null,
      selectionCount: input.selectionCount ?? 0,
      updatedAt: Date.now(),
    };
    const bounded = boundedPresenceEvent({ kind: 'peer', designId, peer: me });
    const peer = bounded?.kind === 'peer' ? bounded.peer : me;

    const roster = this.rosterMap(designId, true);
    const key = `${userId}:${input.sessionId}`;
    if (roster.has(key) || roster.size < MAX_PEERS) roster.set(key, peer);
    // Création touchée = plus récente (borne des 500 créations suivies).
    this.rosters.delete(designId);
    this.rosters.set(designId, roster);

    await this.publish({ kind: 'peer', designId, peer });
    return { me: peer, peers: this.roster(designId) };
  }

  /** Départ explicite (fermeture de l'éditeur) : retrait + diffusion. */
  async leave(designId: string, userId: string, sessionId: string): Promise<void> {
    const roster = this.rosterMap(designId, false);
    roster?.delete(`${userId}:${sessionId}`);
    if (roster && roster.size === 0) this.rosters.delete(designId);
    await this.publish({ kind: 'leave', designId, userId, sessionId });
  }

  /** Roster courant, expirés retirés à chaque accès (20 s sans battement). */
  roster(designId: string): PresencePeer[] {
    const roster = this.rosterMap(designId, false);
    if (!roster) return [];
    return [...roster.values()].map((peer) => ({
      ...peer,
      cursor: peer.cursor ? { ...peer.cursor } : null,
    }));
  }

  /**
   * Annonce « untel vient de sauvegarder » : les autres sessions proposent
   * le rechargement au lieu d'écraser. sessionId identifie l'émetteur pour
   * qu'il ne s'annonce pas à lui-même (null si le client ne l'a pas donné).
   */
  async announceSaved(designId: string, userId: string, sessionId: string | null): Promise<void> {
    await this.publish({
      kind: 'saved',
      designId,
      userId,
      sessionId,
      name: await this.resolveName(userId),
      updatedAt: Date.now(),
    });
  }

  /** Relais Redis -> SSE, comme JobEventsService : un abonnement par canal. */
  stream(designId: string): Observable<PresenceEvent> {
    return new Observable<PresenceEvent>((observer) => {
      const channel = studioPresenceChannel(designId);
      const subject = new Subject<PresenceEvent>();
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

  async onModuleDestroy() {
    try {
      await this.subscriber?.quit();
    } catch {
      // Fermeture déjà en cours : rien à sauver, le processus s'arrête.
    }
  }

  /** Nom réel borné, repli « Membre » si l'utilisateur est introuvable. */
  private async resolveName(userId: string): Promise<string> {
    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true },
      });
      return boundedName(user?.fullName) ?? 'Membre';
    } catch {
      return 'Membre';
    }
  }

  /** Émission bornée ; un échec Redis est avalé (la présence est un plus). */
  private async publish(event: PresenceEvent): Promise<void> {
    const bounded = boundedPresenceEvent(event);
    if (!bounded) return;
    try {
      await this.redis.publish(studioPresenceChannel(bounded.designId), JSON.stringify(bounded));
    } catch {
      // Redis muet : le roster local et le rafraîchissement SSE restent.
    }
  }

  /**
   * Roster d'une création après purge des expirés ; créé au besoin en
   * respectant la borne des 500 créations suivies (expirées d'abord, puis
   * les plus anciennes).
   */
  private rosterMap(designId: string, create: true): Map<string, PresencePeer>;
  private rosterMap(designId: string, create: false): Map<string, PresencePeer> | undefined;
  private rosterMap(designId: string, create: boolean): Map<string, PresencePeer> | undefined {
    const now = Date.now();
    let roster = this.rosters.get(designId);
    if (roster) {
      this.prune(roster, now);
      if (roster.size === 0 && !create) {
        this.rosters.delete(designId);
        return undefined;
      }
      return roster;
    }
    if (!create) return undefined;
    if (this.rosters.size >= MAX_DESIGNS) {
      for (const [id, peers] of this.rosters) {
        this.prune(peers, now);
        if (peers.size === 0) this.rosters.delete(id);
      }
      while (this.rosters.size >= MAX_DESIGNS) {
        const oldest = this.rosters.keys().next().value;
        if (oldest === undefined) break;
        this.rosters.delete(oldest);
      }
    }
    roster = new Map();
    this.rosters.set(designId, roster);
    return roster;
  }

  private prune(roster: Map<string, PresencePeer>, now: number): void {
    for (const [key, peer] of roster) {
      if (now - peer.updatedAt > PEER_TTL_MS) roster.delete(key);
    }
  }

  private getSubscriber(): Redis {
    if (!this.subscriber) {
      this.subscriber = this.redis.duplicate();
      this.subscriber.on('message', (channel: string, message: string) => {
        const event = parsePresenceEvent(message);
        if (!event) return;
        // Ne relayer que la création attendue sur ce canal.
        if (channel !== studioPresenceChannel(event.designId)) return;
        this.listeners.get(channel)?.forEach((s) => s.next(event));
      });
    }
    return this.subscriber;
  }
}
