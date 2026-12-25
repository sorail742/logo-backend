import type { DesignDoc } from './design-doc';
import { videoExportPlan } from './video-plan';

// Plan vidéo monté : dimensions paires bornées, durées réelles de la
// timeline, pistes mixées comptées honnêtement, borne de durée totale.

const doc = {
  width: 1081,
  height: 607,
  pages: [
    { id: 'p1', name: 'Une', durationSec: 4, elements: [] },
    { id: 'p2', name: 'Deux', elements: [] },
    { id: 'p3', name: 'Trois', durationSec: 90, elements: [] },
  ],
  audio: [
    { id: 'a1', name: 'Musique', kind: 'music', src: 'data:audio/wav;base64,AAAA', durationSec: 8, volume: 0.8 },
    { id: 'a2', name: 'Voix page 2', kind: 'voice', src: 'data:audio/wav;base64,AAAA', durationSec: 3, volume: 1, pageId: 'p2' },
    { id: 'a3', name: 'Muette', kind: 'music', src: 'data:audio/wav;base64,AAAA', durationSec: 8, volume: 1, muted: true },
    { id: 'a4', name: 'Autre page', kind: 'voice', src: 'data:audio/wav;base64,AAAA', durationSec: 3, volume: 1, pageId: 'p3' },
  ],
} as unknown as DesignDoc;

describe('videoExportPlan', () => {
  it('dimensions paires bornées au côté demandé, jamais agrandies', () => {
    const plan = videoExportPlan(doc, [0, 1], 720);
    expect(plan.width % 2).toBe(0);
    expect(plan.height % 2).toBe(0);
    expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(720);
    expect(videoExportPlan(doc, [0], 5000).width).toBeLessThanOrEqual(1080);
  });

  it('durées réelles : réglée, sinon 5 s par défaut, total exact', () => {
    const plan = videoExportPlan(doc, [0, 1], 720);
    expect(plan.pageSeconds).toEqual([4, 5]);
    expect(plan.totalSeconds).toBe(9);
    expect(plan.tooLong).toBe(false);
  });

  it('pistes mixées : muettes et hors pages choisies exclues', () => {
    expect(videoExportPlan(doc, [0, 1], 720).audioTracks).toBe(2);
    expect(videoExportPlan(doc, [0], 720).audioTracks).toBe(1);
  });

  it('durée totale au-delà de 60 s signalée, jamais tronquée en silence', () => {
    const plan = videoExportPlan(doc, [0, 2], 720);
    expect(plan.totalSeconds).toBe(94);
    expect(plan.tooLong).toBe(true);
  });
});
