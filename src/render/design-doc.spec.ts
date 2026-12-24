import { renderDesignPage } from './design';
import {
  audioExtension,
  designDocSchema,
  designNotesText,
  exportableAudio,
  exportablePageIndices,
  exportableVideos,
  pageDuration,
  videoExtension,
  type DesignDoc,
} from './design-doc';

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function doc(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    width: 1080,
    height: 1080,
    pages: [
      {
        id: 'p1',
        name: 'Couverture',
        notes: 'Dire bonjour',
        background: { type: 'solid', color: '#fdf6ec' },
        elements: [
          {
            id: 'cta',
            groupId: 'grp1',
            type: 'shape',
            shape: 'rect',
            x: 100,
            y: 800,
            width: 400,
            height: 90,
            rotation: 0,
            opacity: 1,
            fill: { type: 'solid', color: '#0f6b5c' },
            animation: { kind: 'rise', durationMs: 600 },
            link: 'wa.me/224624284874',
          },
          {
            id: 'photo',
            type: 'image',
            src: PNG_1PX,
            naturalWidth: 1,
            naturalHeight: 1,
            fit: 'cover',
            mask: 'none',
            x: 100,
            y: 100,
            width: 300,
            height: 300,
            rotation: 0,
            opacity: 1,
            alt: 'Devanture de la boutique',
          },
        ],
      },
      {
        id: 'p2',
        hidden: true,
        locked: true,
        notes: 'Brouillon interne',
        background: { type: 'solid', color: '#ffffff' },
        elements: [],
      },
      {
        id: 'p3',
        notes: 'Conclure',
        background: { type: 'solid', color: '#ffffff' },
        elements: [],
      },
    ],
    ...patch,
  };
}

function element(patch: Record<string, unknown>) {
  const base = doc();
  const pages = base.pages as Record<string, unknown>[];
  const elements = pages[0].elements as Record<string, unknown>[];
  elements[0] = { ...elements[0], ...patch };
  return base;
}

describe('document Studio — animation, lien, alt, page masquée', () => {
  it('accepte animation/alt/hidden/locked et normalise wa.me en https', () => {
    const parsed = designDocSchema.parse(doc());
    const [cta, photo] = parsed.pages[0].elements;
    expect(cta.animation).toEqual({ kind: 'rise', durationMs: 600 });
    expect(cta.link).toBe('https://wa.me/224624284874');
    expect(cta.groupId).toBe('grp1');
    expect(photo.type === 'image' && photo.alt).toBe('Devanture de la boutique');
    expect(parsed.pages[1].hidden).toBe(true);
    expect(parsed.pages[1].locked).toBe(true);
  });

  it('refuse une animation inconnue ou une durée hors bornes', () => {
    for (const animation of [
      { kind: 'bounce' },
      { kind: 'fade', durationMs: 10 },
      { kind: 'fade', durationMs: 60_000 },
    ]) {
      expect(designDocSchema.safeParse(element({ animation })).success).toBe(false);
    }
    for (const kind of ['fade', 'rise', 'zoom', 'spin', 'pulse', 'float']) {
      expect(designDocSchema.safeParse(element({ animation: { kind } })).success).toBe(true);
    }
  });

  it('refuse un alt de plus de 300 caractères', () => {
    const base = doc();
    const pages = base.pages as Record<string, unknown>[];
    const elements = pages[0].elements as Record<string, unknown>[];
    elements[1] = { ...elements[1], alt: 'a'.repeat(301) };
    expect(designDocSchema.safeParse(base).success).toBe(false);
    elements[1] = { ...elements[1], alt: 'a'.repeat(300) };
    expect(designDocSchema.safeParse(base).success).toBe(true);
  });

  it('lien : http(s) et wa.me seulement, jamais un autre schéma ni des identifiants', () => {
    for (const link of [
      'https://projekta-neon.vercel.app',
      'http://exemple.gn/page?x=1',
      'https://wa.me/224624284874?text=Bonjour',
      'wa.me/224624284874',
    ]) {
      expect(designDocSchema.safeParse(element({ link })).success).toBe(true);
    }
    // Forme canonique : schéma/hôte en minuscules, wa.me collé en majuscules.
    const canonical = designDocSchema.parse(element({ link: '  WA.ME/224624284874  ' }));
    expect(canonical.pages[0].elements[0].link).toBe('https://wa.me/224624284874');
    const upper = designDocSchema.parse(element({ link: 'HTTPS://Exemple.GN/Page' }));
    expect(upper.pages[0].elements[0].link).toBe('https://exemple.gn/Page');
    for (const link of [
      'javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD4=',
      'ftp://exemple.gn/fichier',
      '/page-relative',
      'https://user:pass@exemple.gn/',
      'pas une url',
    ]) {
      expect(designDocSchema.safeParse(element({ link })).success).toBe(false);
    }
  });

  it('rendu SVG : lien cliquable, alt en aria-label, animation en métadonnées', () => {
    const parsed = designDocSchema.parse(doc());
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('<a href="https://wa.me/224624284874"');
    expect(svg).toContain('aria-label="Devanture de la boutique"');
    expect(svg).toContain('data-animation="rise"');
    expect(svg).toContain('data-animation-duration="600"');
  });

  it('pages exportables : masquées exclues même sélectionnées, doublons retirés', () => {
    const parsed = designDocSchema.parse(doc()) as DesignDoc;
    expect(exportablePageIndices(parsed)).toEqual([0, 2]);
    expect(exportablePageIndices(parsed, [2, 1, 0, 2])).toEqual([0, 2]);
    expect(exportablePageIndices(parsed, [1])).toEqual([]);
    expect(exportablePageIndices(parsed, [9, -1])).toEqual([]);
    const allHidden = designDocSchema.parse(
      doc({
        pages: (doc().pages as Record<string, unknown>[]).map((p) => ({ ...p, hidden: true })),
      }),
    );
    expect(exportablePageIndices(allHidden)).toEqual([]);
  });

  it('notes.txt : seulement les pages exportées, numérotées comme dans le document', () => {
    const parsed = designDocSchema.parse(doc());
    const text = designNotesText(parsed, [0, 2]);
    expect(text).toContain('Page 1 — Couverture');
    expect(text).toContain('Dire bonjour');
    expect(text).toContain('Page 3');
    expect(text).toContain('Conclure');
    expect(text).not.toContain('Brouillon interne');
    expect(designNotesText(parsed, [])).toBe('');
  });

  it('audio : voix off de page et musique globale bornées, jamais une page absente', () => {
    const voice = {
      id: 'a1',
      name: 'Voix off couverture',
      kind: 'voice',
      src: 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibQ==',
      durationSec: 12.5,
      volume: 0.8,
      pageId: 'p1',
      startSec: 1,
      endSec: 10,
    };
    const music = {
      id: 'a2',
      name: 'Musique de fond',
      kind: 'music',
      src: 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMA==',
      durationSec: 60,
      volume: 0.4,
      loop: true,
    };
    const parsed = designDocSchema.parse(doc({ audio: [voice, music] }));
    expect(parsed.audio).toHaveLength(2);
    expect(audioExtension(parsed.audio![0])).toBe('webm');
    expect(audioExtension(parsed.audio![1])).toBe('mp3');
    // Export page 1 : voix off + musique ; page 3 seule : musique seulement.
    expect(exportableAudio(parsed, [0]).map((t) => t.id)).toEqual(['a1', 'a2']);
    expect(exportableAudio(parsed, [2]).map((t) => t.id)).toEqual(['a2']);
    for (const bad of [
      { ...voice, pageId: 'absente' },
      { ...voice, src: 'data:text/html;base64,PHNjcmlwdD4=' },
      { ...voice, volume: 2 },
      { ...voice, startSec: 11, endSec: 5 },
      { ...voice, durationSec: 900 },
    ]) {
      expect(designDocSchema.safeParse(doc({ audio: [bad] })).success).toBe(false);
    }
    expect(designDocSchema.safeParse(doc({ audio: [voice, voice] })).success).toBe(false);
    expect(
      designDocSchema.safeParse(
        doc({ audio: Array.from({ length: 7 }, (_, i) => ({ ...music, id: `m${i}` })) }),
      ).success,
    ).toBe(false);
  });

  it('vidéo : clip borné, rognage cohérent, timeline et affiche au rendu', () => {
    const clip = {
      id: 'v1',
      type: 'video',
      name: 'Devanture',
      src: 'data:video/mp4;base64,AAAAIGZ0eXBpc29t',
      poster: PNG_1PX,
      naturalWidth: 1280,
      naturalHeight: 720,
      durationSec: 14,
      fit: 'cover',
      radius: 24,
      volume: 0.8,
      loop: true,
      startSec: 2,
      endSec: 11,
      x: 60,
      y: 60,
      width: 960,
      height: 540,
      rotation: 0,
      opacity: 1,
    };
    const withClip = (elements: unknown[], patch: Record<string, unknown> = {}) => ({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          background: { type: 'solid', color: '#ffffff' },
          elements,
          ...patch,
        },
      ],
    });
    const parsed = designDocSchema.parse(withClip([clip]));
    expect(exportableVideos(parsed, [0]).map(({ el }) => el.id)).toEqual(['v1']);
    expect(exportableVideos(parsed, [])).toEqual([]);
    expect(videoExtension(parsed.pages[0].elements[0] as never)).toBe('mp4');
    // Timeline : durée du clip rogné sans réglage, durée réglée sinon, 5 s à vide.
    expect(pageDuration(parsed.pages[0])).toBe(9);
    expect(pageDuration(designDocSchema.parse(withClip([clip], { durationSec: 20 })).pages[0])).toBe(20);
    expect(pageDuration(designDocSchema.parse(withClip([])).pages[0])).toBe(5);
    // Rendu serveur : affiche et pastille, jamais le fichier vidéo dans le SVG.
    const svg = renderDesignPage(parsed, 0, {});
    expect(svg).toContain(PNG_1PX);
    expect(svg).not.toContain('data:video');
    for (const bad of [
      { ...clip, src: 'data:text/html;base64,PHNjcmlwdD4=' },
      { ...clip, src: 'data:video/quicktime;base64,AAAA' },
      { ...clip, volume: 2 },
      { ...clip, startSec: 12, endSec: 5 },
      { ...clip, durationSec: 900 },
      { ...clip, poster: 'data:text/html;base64,PHNjcmlwdD4=' },
    ]) {
      expect(designDocSchema.safeParse(withClip([bad])).success).toBe(false);
    }
    expect(
      designDocSchema.safeParse(
        withClip(Array.from({ length: 5 }, (_, i) => ({ ...clip, id: `v${i}` }))),
      ).success,
    ).toBe(false);
    expect(designDocSchema.safeParse(withClip([], { durationSec: 500 })).success).toBe(false);
  });
});
