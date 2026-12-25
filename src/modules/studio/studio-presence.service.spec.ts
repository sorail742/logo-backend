import type Redis from 'ioredis';
import type { PrismaService } from '../../common/prisma/prisma.service';
import {
  boundedPresenceEvent,
  parsePresenceEvent,
  presenceColor,
  PRESENCE_COLORS,
  StudioPresenceService,
  type PresencePeer,
} from './studio-presence.service';

const peer = (over: Partial<PresencePeer> = {}): PresencePeer => ({
  userId: 'user-1',
  sessionId: 'session-1',
  name: 'Awa Ndiaye',
  color: PRESENCE_COLORS[0],
  pageIndex: 0,
  cursor: { x: 120, y: 240 },
  selectionCount: 2,
  updatedAt: 1_700_000_000_000,
  ...over,
});

function makeService(fullName: string | null = 'Awa Ndiaye') {
  const publish = jest.fn().mockResolvedValue(1);
  const findUnique = jest.fn().mockResolvedValue(fullName === null ? null : { fullName });
  const prisma = { user: { findUnique } } as unknown as PrismaService;
  const redis = { publish } as unknown as Redis;
  return { service: new StudioPresenceService(prisma, redis), publish, findUnique };
}

describe('boundedPresenceEvent / parsePresenceEvent', () => {
  it('lit un événement pair valide et retire les champs de trop', () => {
    const event = parsePresenceEvent(
      JSON.stringify({
        kind: 'peer',
        designId: 'design-1',
        peer: { ...peer(), secret: 'ne doit pas passer' },
        autre: true,
      }),
    );
    expect(event).toEqual({ kind: 'peer', designId: 'design-1', peer: peer() });
  });

  it('refuse kind inconnu, couleur hors palette et ids démesurés', () => {
    expect(boundedPresenceEvent({ kind: 'explose', designId: 'd' })).toBeNull();
    expect(
      boundedPresenceEvent({ kind: 'peer', designId: 'd', peer: peer({ color: '#7D2AE8' }) }),
    ).toBeNull();
    expect(
      boundedPresenceEvent({
        kind: 'leave',
        designId: 'x'.repeat(65),
        userId: 'u',
        sessionId: 's',
      }),
    ).toBeNull();
    expect(parsePresenceEvent('pas du json')).toBeNull();
    expect(parsePresenceEvent('x'.repeat(32_769))).toBeNull();
  });

  it('borne curseur, page, sélection et nom', () => {
    const event = boundedPresenceEvent({
      kind: 'peer',
      designId: 'd',
      peer: peer({
        cursor: { x: -99_999, y: 99_999 },
        pageIndex: 5_000,
        selectionCount: 9_999,
        name: `  ${'Awa '.repeat(40)}`,
      }),
    });
    if (event?.kind !== 'peer') throw new Error('événement pair attendu');
    expect(event.peer.cursor).toEqual({ x: -2_000, y: 20_000 });
    expect(event.peer.pageIndex).toBe(999);
    expect(event.peer.selectionCount).toBe(500);
    expect(event.peer.name.length).toBeLessThanOrEqual(80);
    expect(event.peer.name.startsWith('Awa Awa')).toBe(true);
  });

  it('borne le roster à 24 pairs et écarte les pairs hors forme', () => {
    const peers = Array.from({ length: 30 }, (_, i) => peer({ sessionId: `session-${i}` }));
    const event = boundedPresenceEvent({ kind: 'roster', designId: 'd', peers });
    if (event?.kind !== 'roster') throw new Error('événement roster attendu');
    expect(event.peers).toHaveLength(24);

    const mixed = boundedPresenceEvent({
      kind: 'roster',
      designId: 'd',
      peers: [peer(), { casse: true }, peer({ sessionId: 'session-2' })],
    });
    if (mixed?.kind !== 'roster') throw new Error('événement roster attendu');
    expect(mixed.peers).toHaveLength(2);
  });

  it('accepte une sauvegarde sans session, refuse une session hors forme', () => {
    expect(
      boundedPresenceEvent({
        kind: 'saved',
        designId: 'd',
        userId: 'u',
        sessionId: null,
        name: 'Awa',
        updatedAt: 1_700_000_000_000,
      }),
    ).toMatchObject({ kind: 'saved', sessionId: null });
    expect(
      boundedPresenceEvent({
        kind: 'saved',
        designId: 'd',
        userId: 'u',
        sessionId: 42,
        name: 'Awa',
        updatedAt: 1_700_000_000_000,
      }),
    ).toBeNull();
  });
});

describe('StudioPresenceService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('couleur déterministe, toujours dans la palette', () => {
    expect(presenceColor('user-1', 'session-1')).toBe(presenceColor('user-1', 'session-1'));
    for (let i = 0; i < 50; i++) {
      expect(PRESENCE_COLORS).toContain(presenceColor(`user-${i}`, `session-${i}`));
    }
  });

  it('battement : roster, nom réel borné, diffusion bornée sur le canal', async () => {
    const { service, publish } = makeService(`  Awa   ${'Ndiaye '.repeat(20)}`);
    const { me, peers } = await service.heartbeat('design-1', 'user-1', {
      sessionId: 'session-1',
      pageIndex: 2,
      cursor: { x: 10, y: 20 },
      selectionCount: 1,
    });
    expect(me.name.length).toBeLessThanOrEqual(80);
    expect(me.color).toBe(presenceColor('user-1', 'session-1'));
    expect(peers).toEqual([me]);
    expect(service.roster('design-1')).toEqual([me]);

    expect(publish).toHaveBeenCalledTimes(1);
    const [channel, payload] = publish.mock.calls[0] as [string, string];
    expect(channel).toBe('marka:studio-presence:design-1');
    expect(parsePresenceEvent(payload)).toEqual({ kind: 'peer', designId: 'design-1', peer: me });
  });

  it('repli « Membre » si le nom est introuvable', async () => {
    const { service } = makeService(null);
    const { me } = await service.heartbeat('design-1', 'user-x', {
      sessionId: 'session-1',
      pageIndex: 0,
    });
    expect(me.name).toBe('Membre');
    expect(me.cursor).toBeNull();
    expect(me.selectionCount).toBe(0);
  });

  it('expiration : un pair silencieux depuis plus de 20 s quitte le roster', async () => {
    const { service } = makeService();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    await service.heartbeat('design-1', 'user-1', { sessionId: 'session-1', pageIndex: 0 });
    expect(service.roster('design-1')).toHaveLength(1);
    now.mockReturnValue(1_700_000_000_000 + 20_001);
    expect(service.roster('design-1')).toHaveLength(0);
  });

  it('plafond 24 : le 25e reçoit le roster sans y être ajouté', async () => {
    const { service } = makeService();
    for (let i = 0; i < 24; i++) {
      await service.heartbeat('design-1', `user-${i}`, {
        sessionId: `session-${i}`,
        pageIndex: 0,
      });
    }
    const { me, peers } = await service.heartbeat('design-1', 'user-24', {
      sessionId: 'session-24',
      pageIndex: 0,
    });
    expect(peers).toHaveLength(24);
    expect(peers.some((p) => p.sessionId === me.sessionId)).toBe(false);
    expect(service.roster('design-1')).toHaveLength(24);
    // Un pair déjà présent continue de se mettre à jour malgré le plafond.
    const again = await service.heartbeat('design-1', 'user-0', {
      sessionId: 'session-0',
      pageIndex: 3,
    });
    expect(again.peers.find((p) => p.sessionId === 'session-0')?.pageIndex).toBe(3);
  });

  it('départ : retire du roster et diffuse leave', async () => {
    const { service, publish } = makeService();
    await service.heartbeat('design-1', 'user-1', { sessionId: 'session-1', pageIndex: 0 });
    publish.mockClear();
    await service.leave('design-1', 'user-1', 'session-1');
    expect(service.roster('design-1')).toHaveLength(0);
    const [, payload] = publish.mock.calls[0] as [string, string];
    expect(parsePresenceEvent(payload)).toEqual({
      kind: 'leave',
      designId: 'design-1',
      userId: 'user-1',
      sessionId: 'session-1',
    });
  });

  it('annonce de sauvegarde : événement borné publié, session émettrice incluse', async () => {
    const { service, publish } = makeService();
    await service.announceSaved('design-1', 'user-1', 'session-1');
    const [channel, payload] = publish.mock.calls[0] as [string, string];
    expect(channel).toBe('marka:studio-presence:design-1');
    const event = parsePresenceEvent(payload);
    expect(event).toMatchObject({
      kind: 'saved',
      designId: 'design-1',
      userId: 'user-1',
      sessionId: 'session-1',
      name: 'Awa Ndiaye',
    });
  });

  it('échec Redis avalé : le battement rend quand même le roster', async () => {
    const { service, publish } = makeService();
    publish.mockRejectedValue(new Error('redis muet'));
    const { peers } = await service.heartbeat('design-1', 'user-1', {
      sessionId: 'session-1',
      pageIndex: 0,
    });
    expect(peers).toHaveLength(1);
    await expect(service.announceSaved('design-1', 'user-1', null)).resolves.toBeUndefined();
  });

  it('relais SSE : ne relaie que la création attendue, désabonnement propre', async () => {
    const publish = jest.fn().mockResolvedValue(1);
    let onMessage: ((channel: string, message: string) => void) | undefined;
    const subscriber = {
      on: jest.fn((_event: string, handler: (channel: string, message: string) => void) => {
        onMessage = handler;
      }),
      subscribe: jest.fn().mockResolvedValue(1),
      unsubscribe: jest.fn().mockResolvedValue(1),
      quit: jest.fn().mockResolvedValue('OK'),
    };
    const redis = {
      publish,
      duplicate: jest.fn().mockReturnValue(subscriber),
    } as unknown as Redis;
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Awa' }) },
    } as unknown as PrismaService;
    const service = new StudioPresenceService(prisma, redis);

    const received: unknown[] = [];
    const sub = service.stream('design-1').subscribe((event) => received.push(event));
    expect(subscriber.subscribe).toHaveBeenCalledWith('marka:studio-presence:design-1');

    const payload = JSON.stringify({ kind: 'peer', designId: 'design-1', peer: peer() });
    onMessage?.('marka:studio-presence:design-2', payload); // mauvais canal
    onMessage?.('marka:studio-presence:design-1', 'pas du json');
    onMessage?.('marka:studio-presence:design-1', payload);
    expect(received).toEqual([{ kind: 'peer', designId: 'design-1', peer: peer() }]);

    sub.unsubscribe();
    expect(subscriber.unsubscribe).toHaveBeenCalledWith('marka:studio-presence:design-1');
    await service.onModuleDestroy();
    expect(subscriber.quit).toHaveBeenCalled();
  });
});
