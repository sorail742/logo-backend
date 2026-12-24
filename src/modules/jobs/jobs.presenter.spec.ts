import {
  toImageDetailDto,
  toJobAcceptedDto,
  toImageStatsDto,
  toJobDto,
  toRecentImageJobDto,
  toRecentPromptDto,
  toImageDeletedDto,
  toImageFavoriteDto,
  toImageTitleDto,
  toJobCanceledDto,
} from './jobs.presenter';

describe('jobs.presenter', () => {
  it('accusé de tâche : identifiant et coût bornés, restricted booléen seulement', () => {
    expect(toJobAcceptedDto({ jobId: 'job-1', costCredits: 5, restricted: false, interne: true }))
      .toEqual({ jobId: 'job-1', costCredits: 5, restricted: false });
    expect(toJobAcceptedDto({ jobId: 'x'.repeat(200), costCredits: -3, restricted: 'oui' }))
      .toEqual({ jobId: 'x'.repeat(80), costCredits: 0 });
    expect(toJobAcceptedDto(null)).toEqual({ jobId: '', costCredits: 0 });
  });

  it('enveloppe de tâche : statut inconnu = échec, résultat sans clé de stockage', () => {
    const dto = toJobDto(
      {
        id: 'job-1', projectId: 'p1', kind: 'INCONNU', status: '???',
        costCredits: -5, provider: 'groq', error: 'x'.repeat(5000),
        createdAt: new Date('2026-12-24T00:00:00Z'), startedAt: null, finishedAt: 'pas une date',
        input: { prompt: 'secret' }, requestedById: 'u1',
      },
      {
        storageKey: 'studio-images/ws/p/job/image.png', assetId: 'a1',
        downloadUrl: 'javascript:alert(1)', fileName: 'kit.zip', files: 3,
        demo: 'oui', demoReason: 'autre', interne: true,
      },
    );
    expect(dto.status).toBe('FAILED');
    expect(dto.kind).toBe('STUDIO_IMAGES');
    expect(dto.costCredits).toBe(0);
    expect(dto.error).toHaveLength(1000);
    expect(dto.finishedAt).toBeNull();
    expect(dto).not.toHaveProperty('input');
    expect(dto.result).toEqual({ fileName: 'kit.zip', files: 3 });
  });

  it('lot récent et idée : prompt borné, palette et compteurs assainis', () => {
    const lot = toRecentImageJobDto({
      id: 'job-1', prompt: 'a'.repeat(9000), style: '', aspect: 'rond',
      provider: 'mock', palette: ['#0f6b5c', 'rouge'], costCredits: 99999,
      durationMs: -1, createdAt: '2026-12-24T00:00:00.000Z',
      images: [{ url: 'https://cdn.example/a.png', width: 1024, height: 1024, storageKey: 'k' }, { url: 'ftp://x' }],
    });
    expect(lot.prompt).toHaveLength(2000);
    expect(lot.style).toBe('auto');
    expect(lot.aspect).toBe('square');
    expect(lot.palette).toEqual([]);
    expect(lot.costCredits).toBeNull();
    expect(lot.images).toHaveLength(1);
    expect(lot.images[0]).not.toHaveProperty('storageKey');

    const idea = toRecentPromptDto({ prompt: 'b'.repeat(9000), style: 'photo', aspect: 'portrait', palette: ['#111111', '#222222'], lastUsedAt: new Date(), count: 0 });
    expect(idea.prompt).toHaveLength(2000);
    expect(idea.count).toBe(1);
    expect(idea.palette).toEqual(['#111111', '#222222']);
  });

  it('compteurs : négatifs et pourcentages absurdes ramenés, série bornée à 7', () => {
    const stats = toImageStatsDto({
      generations: -3, creditsSpent: 12, successRatePercent: 250,
      storageBytes: 10 ** 15, averageDurationMs: 999_999_999,
      topStyle: { style: 'photo', count: 500 }, topAspect: { aspect: 'rond', count: 2 },
      topPalette: { colors: ['#111111'], count: 2 },
      activityTrend: { last7Days: 5, previous7Days: 0, changePercent: null },
      activitySummary: { activeDays: 99, bestDay: { date: 'hier', count: 3 }, currentStreak: 99 },
      activityLast7Days: Array.from({ length: 30 }, () => ({ date: '2026-12-24', count: 1 })),
      interne: true,
    });
    expect(stats.generations).toBe(0);
    expect(stats.creditsSpent).toBe(12);
    expect(stats.successRatePercent).toBeNull();
    expect(stats.storageBytes).toBeNull();
    expect(stats.topStyle).toEqual({ style: 'photo', count: 0 });
    expect(stats.topAspect).toBeNull();
    expect(stats.topPalette).toBeNull();
    expect(stats.activitySummary).toEqual({ activeDays: 0, bestDay: null, currentStreak: 0 });
    expect(stats.activityLast7Days).toHaveLength(7);
    expect(stats).not.toHaveProperty('interne');
  });

  it('détail d’image : liens bornés, position cohérente, lot sans entrée hors forme', () => {
    const detail = toImageDetailDto({
      id: 'a1', url: 'https://cdn.example/a.png', downloadUrl: 'data:text/html,x',
      prompt: 'c'.repeat(9000), style: 'photo', aspect: 'landscape', palette: [],
      provider: 'cloudflare-flux', favorite: 'oui', title: 'x'.repeat(61),
      width: 99999, height: 720, sizeBytes: 0, mimeType: 'image/gif',
      createdAt: new Date('2026-12-24T00:00:00Z'), olderAssetId: null, newerAssetId: 'a2',
      position: 50, total: 4,
      batch: [{ id: 'a1', url: 'https://cdn.example/a.png', favorite: true }, { id: '', url: 'https://x' }],
      costCredits: 2, durationMs: 1500, storageKey: 'k',
    });
    expect(detail.downloadUrl).toBe('');
    expect(detail.prompt).toHaveLength(2000);
    expect(detail.favorite).toBe(false);
    expect(detail.title).toBeNull();
    expect(detail.width).toBeNull();
    expect(detail.mimeType).toBeNull();
    expect(detail.position).toBe(4);
    expect(detail.batch).toHaveLength(1);
    expect(detail).not.toHaveProperty('storageKey');
  });

  it('accusés d’action : annulation/favori/titre/suppression bornés, rien de plus', () => {
    expect(toJobCanceledDto({ id: 'j1', status: 'RUNNING', interne: 1 }))
      .toEqual({ id: 'j1', status: 'CANCELED' });
    expect(toImageFavoriteDto({ id: 'a1', favorite: 'oui' })).toEqual({ id: 'a1', favorite: false });
    expect(toImageFavoriteDto({ id: 'a1', favorite: true })).toEqual({ id: 'a1', favorite: true });
    expect(toImageTitleDto({ id: 'a1', title: 'x'.repeat(61) })).toEqual({ id: 'a1', title: null });
    expect(toImageTitleDto({ id: 'a1', title: 'Mon logo' })).toEqual({ id: 'a1', title: 'Mon logo' });
    expect(toImageDeletedDto({ id: 'a1', deleted: false, storageKey: 'k' }))
      .toEqual({ id: 'a1', deleted: true });
  });
});
