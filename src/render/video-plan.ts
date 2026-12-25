import { pageDuration, type DesignDoc } from './design-doc';

// Plan borné de l'export vidéo monté, façon Canva et inclus sans mur payant.
// L'encodage se fait dans le navigateur (MP4 quand il le sait, sinon WebM) ;
// le serveur relit le document enregistré et rend le plan exact : dimensions
// paires, durée réelle de chaque page de la timeline, pistes audio
// réellement mixées. Même règle que le front (lib/studio/video-export.ts).

/** Durée totale maximale d'un export vidéo monté, en secondes. */
export const VIDEO_EXPORT_MAX_SECONDS = 60;

export interface VideoExportPlan {
  width: number;
  height: number;
  pageSeconds: number[];
  totalSeconds: number;
  audioTracks: number;
  tooLong: boolean;
}

export function videoExportPlan(
  doc: DesignDoc,
  pages: number[],
  maxSide: number,
): VideoExportPlan {
  const side = Math.min(1080, Math.max(240, Math.round(maxSide) || 720));
  const scale = Math.min(1, side / Math.max(doc.width, doc.height));
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  const pageSeconds = pages.map((index) => pageDuration(doc.pages[index]));
  const totalSeconds = pageSeconds.reduce((sum, seconds) => sum + seconds, 0);
  const pageIds = new Set(pages.map((index) => doc.pages[index]?.id));
  const audioTracks = (doc.audio ?? []).filter(
    (track) =>
      !track.muted && track.volume > 0 && (!track.pageId || pageIds.has(track.pageId)),
  ).length;
  return {
    width: even(doc.width * scale),
    height: even(doc.height * scale),
    pageSeconds,
    totalSeconds: Math.round(totalSeconds * 10) / 10,
    audioTracks,
    tooLong: totalSeconds > VIDEO_EXPORT_MAX_SECONDS,
  };
}
