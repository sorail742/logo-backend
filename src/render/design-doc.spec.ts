import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderDesignPage } from './design';
import {
  audioExtension,
  captionsSrt,
  designDocSchema,
  designNotesText,
  exportableAudio,
  exportableGifs,
  gifFrameCount,
  isAnimatedGifDataUrl,
  exportablePageIndices,
  estimateVoiceSec,
  exportableVideos,
  pageDuration,
  pageVoice,
  voiceScript,
  videoExtension,
  wavDurationSec,
  type DesignDoc,
} from './design-doc';

const GIF_ANIME =
  'data:image/gif;base64,R0lGODlhBAAEAIEAAA9rXAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAABAAEAAAICQABCBxIsCCAgAAh+QQBFAABACwAAAAABAAEAIH1ngsAAAAAAAAAAAAICQABCBxIsCCAgAA7';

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
      { kind: 'tourbillon' },
      { kind: 'fade', durationMs: 10 },
      { kind: 'fade', durationMs: 60_000 },
    ]) {
      expect(designDocSchema.safeParse(element({ animation })).success).toBe(false);
    }
    for (const kind of ['fade', 'rise', 'zoom', 'spin', 'pulse', 'float', 'wiggle', 'bounce']) {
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

  it('autocollants animés : boucles wiggle et bounce bornées, kind inconnu refusé', () => {
    for (const kind of ['wiggle', 'bounce']) {
      const parsed = designDocSchema.parse(
        element({ animation: { kind, durationMs: 1100 } }),
      );
      expect(renderDesignPage(parsed, 0)).toContain(`data-animation="${kind}"`);
    }
    expect(
      designDocSchema.safeParse(element({ animation: { kind: 'tourbillon' } })).success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(element({ animation: { kind: 'bounce', durationMs: 99999 } }))
        .success,
    ).toBe(false);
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

  it('bibliothèque audio : WAV réel accepté à sa durée, faux WAV et durée mensongère refusés', () => {
    // WAV 16 bits mono 22050 Hz de 1,2 s, comme ceux de la bibliothèque Marka.
    const rate = 22050;
    const samples = Math.round(1.2 * rate);
    const bytes = Buffer.alloc(44 + samples * 2);
    bytes.write('RIFF', 0, 'ascii');
    bytes.writeUInt32LE(36 + samples * 2, 4);
    bytes.write('WAVEfmt ', 8, 'ascii');
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(1, 22);
    bytes.writeUInt32LE(rate, 24);
    bytes.writeUInt32LE(rate * 2, 28);
    bytes.writeUInt16LE(2, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write('data', 36, 'ascii');
    bytes.writeUInt32LE(samples * 2, 40);
    const src = `data:audio/wav;base64,${bytes.toString('base64')}`;
    expect(wavDurationSec(src)).toBeCloseTo(1.2, 3);
    const track = { id: 'lib1', name: 'Notification claire', kind: 'sound', src, durationSec: 1.2, volume: 0.9 };
    expect(designDocSchema.safeParse(doc({ audio: [track] })).success).toBe(true);
    expect(audioExtension(track)).toBe('wav');
    // Durée déclarée sans rapport avec le fichier.
    expect(designDocSchema.safeParse(doc({ audio: [{ ...track, durationSec: 60 }] })).success).toBe(false);
    // Texte renommé en WAV.
    const fake = `data:audio/wav;base64,${Buffer.from('pas un wav du tout, juste du texte').toString('base64')}`;
    expect(wavDurationSec(fake)).toBeNull();
    expect(designDocSchema.safeParse(doc({ audio: [{ ...track, src: fake }] })).success).toBe(false);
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
    // Bibliothèque vidéo Marka : scène connue acceptée et transmise, inconnue refusée.
    const libraryClip = designDocSchema.parse(
      withClip([{ ...clip, libraryId: 'vagues', muted: true, volume: 0 }]),
    );
    expect((libraryClip.pages[0].elements[0] as { libraryId?: string }).libraryId).toBe('vagues');
    expect(exportableVideos(libraryClip, [0]).map(({ el }) => el.id)).toEqual(['v1']);
    expect(
      designDocSchema.safeParse(withClip([{ ...clip, libraryId: 'stock-inconnu' }])).success,
    ).toBe(false);
    expect(designDocSchema.safeParse(withClip([], { durationSec: 500 })).success).toBe(false);
    // Transition de page bornée : type connu, 0,2 à 2 s, null accepté.
    expect(
      designDocSchema.parse(withClip([], { transition: { kind: 'wipe', durationSec: 0.6 } }))
        .pages[0].transition,
    ).toEqual({ kind: 'wipe', durationSec: 0.6 });
    expect(
      designDocSchema.parse(withClip([], { transition: { kind: 'morph', durationSec: 1.2 } }))
        .pages[0].transition,
    ).toEqual({ kind: 'morph', durationSec: 1.2 });
    expect(designDocSchema.safeParse(withClip([], { transition: null })).success).toBe(true);
    expect(
      designDocSchema.safeParse(withClip([], { transition: { kind: 'spin', durationSec: 0.6 } }))
        .success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(withClip([], { transition: { kind: 'fade', durationSec: 9 } }))
        .success,
    ).toBe(false);
    // Sous-titre de page borné : 240 caractères, style et taille connus.
    const captioned = designDocSchema.parse(
      withClip([], { caption: { text: 'Bienvenue chez nous', style: 'amber', size: 'l' }, durationSec: 4 }),
    );
    expect(captioned.pages[0].caption).toEqual({ text: 'Bienvenue chez nous', style: 'amber', size: 'l' });
    expect(
      designDocSchema.safeParse(withClip([], { caption: { text: 'x'.repeat(241), style: 'band', size: 'm' } })).success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(withClip([], { caption: { text: 'Ok', style: 'neon', size: 'm' } })).success,
    ).toBe(false);
    // Incrusté seulement sur demande (GIF), jamais dans l'image fixe.
    expect(renderDesignPage(captioned, 0, { captions: true })).toContain('data-caption="amber"');
    expect(renderDesignPage(captioned, 0, {})).not.toContain('data-caption');
    // SRT calé sur la durée réelle de la page.
    expect(captionsSrt(captioned, [0])).toBe('1\n00:00:00,000 --> 00:00:04,000\nBienvenue chez nous\n');
    const dictated = designDocSchema.parse(
      withClip([], {
        caption: { text: 'Bonjour a tous', style: 'band', size: 'm', source: 'dictation', lang: 'fr' },
        durationSec: 4,
      }),
    );
    expect(dictated.pages[0].caption).toEqual({
      text: 'Bonjour a tous',
      style: 'band',
      size: 'm',
      source: 'dictation',
      lang: 'fr',
    });
    expect(captionsSrt(dictated, [0])).toContain('Bonjour a tous');
    expect(
      designDocSchema.safeParse(
        withClip([], { caption: { text: 'Ok', style: 'band', size: 'm', source: 'robot' } }),
      ).success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(
        withClip([], { caption: { text: 'Ok', style: 'band', size: 'm', source: 'dictation', lang: 'wo' } }),
      ).success,
    ).toBe(false);
    expect(captionsSrt(designDocSchema.parse(withClip([])), [0])).toBe('');
    // Voix de synthèse de page bornée : 500 caractères, langue fr/en, vitesse et hauteur 0,5 à 1,5.
    const voiced = designDocSchema.parse(
      withClip([], {
        voice: { text: 'Bienvenue dans notre boutique', lang: 'fr', rate: 1, pitch: 1.1 },
        durationSec: 4,
      }),
    );
    expect(pageVoice(voiced.pages[0])).toEqual({
      text: 'Bienvenue dans notre boutique',
      lang: 'fr',
      rate: 1,
      pitch: 1.1,
    });
    expect(estimateVoiceSec(pageVoice(voiced.pages[0])!)).toBe(1.6);
    expect(voiceScript(voiced, [0])).toBe(
      'Page 1 (0.0 s à 4.0 s, français, vitesse 1.00, hauteur 1.10, lecture estimée 1.6 s) : Bienvenue dans notre boutique\n',
    );
    expect(voiceScript(designDocSchema.parse(withClip([])), [0])).toBe('');
    expect(
      designDocSchema.safeParse(
        withClip([], { voice: { text: 'x'.repeat(501), lang: 'fr', rate: 1, pitch: 1 } }),
      ).success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(withClip([], { voice: { text: 'Ok', lang: 'es', rate: 1, pitch: 1 } }))
        .success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(withClip([], { voice: { text: 'Ok', lang: 'fr', rate: 3, pitch: 1 } }))
        .success,
    ).toBe(false);
    expect(
      designDocSchema.safeParse(withClip([], { voice: { text: 'Ok', lang: 'fr', rate: 1, pitch: 0.1 } }))
        .success,
    ).toBe(false);
  });

  it('maquette : cadre borné, image posée dans la zone du support au rendu', () => {
    const image = {
      id: 'm1',
      type: 'image',
      name: 'Logo sur t-shirt',
      src: PNG_1PX,
      naturalWidth: 800,
      naturalHeight: 800,
      fit: 'contain',
      mask: 'none',
      mockup: { kind: 'tshirt', color: '#ffffff' },
      x: 240,
      y: 240,
      width: 600,
      height: 600,
      rotation: 0,
      opacity: 1,
    };
    const withImage = (elements: unknown[]) => ({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [{ id: 'p1', background: { type: 'solid', color: '#ffffff' }, elements }],
    });
    const parsed = designDocSchema.parse(withImage([image]));
    const svg = renderDesignPage(parsed, 0, {});
    // Zone d'impression du t-shirt : x 30 %, y 30 %, 40 % × 42 % de 600.
    expect(svg).toContain('x="180" y="180" width="240" height="252"');
    expect(svg).toContain(PNG_1PX);
    // Sans maquette, le rendu image classique reprend (plein élément).
    const plain = designDocSchema.parse(withImage([{ ...image, mockup: null }]));
    expect(renderDesignPage(plain, 0, {})).not.toContain('width="240" height="252"');
    // Angle de vue en perspective : tournée à gauche, transformation centrée
    // et ombre au sol au rendu ; de face, aucune transformation.
    const turned = designDocSchema.parse(
      withImage([{ ...image, mockup: { kind: 'tshirt', color: '#ffffff', view: 'left' } }]),
    );
    const turnedSvg = renderDesignPage(turned, 0, {});
    expect(turnedSvg).toContain('matrix(0.84 0.07 0 0.94 0 0)');
    expect(turnedSvg).toContain('rgba(10,30,22,0.18)');
    expect(svg).not.toContain('matrix(0.84');
    // Supports commerce ajoutés : casquette, sac cabas, enseigne, gourde,
    // chacun accepté au contrat et rendu avec sa zone d'impression propre.
    for (const [kind, zone] of [
      ['cap', 'x="192" y="180" width="216" height="192"'],
      ['tote', 'x="150" y="240" width="300" height="240"'],
      ['sign', 'x="36" y="60" width="528" height="336"'],
      ['bottle', 'x="150" y="240" width="300" height="204"'],
      ['hoodie', 'x="192" y="204" width="216" height="180"'],
      ['apron', 'x="180" y="216" width="240" height="204"'],
      ['box', 'x="108" y="228" width="288" height="228"'],
      ['bag', 'x="156" y="240" width="288" height="216"'],
    ] as const) {
      const doc = designDocSchema.parse(
        withImage([{ ...image, mockup: { kind, color: '#0b3d2e' } }]),
      );
      expect(renderDesignPage(doc, 0, {})).toContain(zone);
    }
    // Maquette sur la vraie photo du produit : photo pleine, image déformée
    // en grille dans le quadrilatère des coins, force d'impression rendue.
    const photoMockup = {
      kind: 'photo',
      color: '#ffffff',
      photo: {
        src: PNG_1PX,
        corners: [[0.2, 0.25], [0.8, 0.2], [0.85, 0.75], [0.15, 0.8]],
        opacity: 0.9,
      },
    };
    const onPhoto = designDocSchema.parse(withImage([{ ...image, mockup: photoMockup }]));
    const photoSvg = renderDesignPage(onPhoto, 0, {});
    expect(photoSvg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(photoSvg).toContain('opacity="0.9"');
    expect(photoSvg).toContain('-warp-35');
    expect(photoSvg).toContain('120,150');
    for (const badPhoto of [
      { ...image, mockup: { kind: 'photo', color: '#ffffff' } },
      { ...image, mockup: { kind: 'mug', color: '#ffffff', photo: photoMockup.photo } },
      { ...image, mockup: { ...photoMockup, photo: { ...photoMockup.photo, opacity: 0.1 } } },
      { ...image, mockup: { ...photoMockup, photo: { ...photoMockup.photo, corners: [[0, 0], [1.2, 0], [1, 1], [0, 1]] } } },
      { ...image, mockup: { ...photoMockup, photo: { ...photoMockup.photo, corners: [[0, 0], [1, 0], [1, 1]] } } },
      { ...image, mockup: { ...photoMockup, photo: { ...photoMockup.photo, src: 'https://exemple.test/photo.jpg' } } },
    ]) {
      expect(designDocSchema.safeParse(withImage([badPhoto])).success).toBe(false);
    }
    for (const bad of [
      { ...image, mockup: { kind: 'voiture', color: '#ffffff' } },
      { ...image, mockup: { kind: 'mug', color: '#ffffff', view: 'dos' } },
      { ...image, mockup: { kind: 'mug', color: 'rouge' } },
      { ...image, mockup: { kind: 'mug', color: '#fff' } },
    ]) {
      expect(designDocSchema.safeParse(withImage([bad])).success).toBe(false);
    }
  });

  it('police importée : WOFF réel accepté, texte rendu en tracés, faux fichiers refusés', () => {
    const woff = readFileSync(join(__dirname, '..', '..', 'assets', 'fonts', 'lobster-latin-400-normal.woff'));
    const src = `data:font/woff;base64,${woff.toString('base64')}`;
    const font = { id: 'ma-police', name: 'Ma police', format: 'woff', src };
    const text = {
      id: 'titre', type: 'text', text: 'Conakry', fontId: 'custom:ma-police', fontWeight: 400,
      fontSize: 80, letterSpacing: 0, lineHeight: 1.2, align: 'left', uppercase: false,
      fill: { type: 'solid', color: '#052e22' }, x: 40, y: 40, width: 600, height: 120, rotation: 0, opacity: 1,
    };
    const withFont = (fonts: unknown, elements: unknown[] = [text]) => ({
      version: 1, width: 1080, height: 1080, fonts,
      pages: [{ id: 'p1', background: { type: 'solid', color: '#ffffff' }, elements }],
    });
    const parsed = designDocSchema.parse(withFont([font]));
    const svg = renderDesignPage(parsed, 0, {});
    expect(svg).toContain('<path d="M');
    expect(svg).not.toContain('Conakry</');
    // Texte sur une police absente, doublon, format mensonger, contenu non-police : refusés.
    expect(designDocSchema.safeParse(withFont([])).success).toBe(false);
    expect(designDocSchema.safeParse(withFont([font, font])).success).toBe(false);
    expect(designDocSchema.safeParse(withFont([{ ...font, format: 'ttf' }])).success).toBe(false);
    const fake = `data:font/woff;base64,${Buffer.from('pas une police du tout').toString('base64')}`;
    expect(designDocSchema.safeParse(withFont([{ ...font, src: fake }])).success).toBe(false);
    expect(designDocSchema.safeParse(withFont(Array(5).fill(font))).success).toBe(false);
    // WOFF2 réel (fichier @fontsource installé, aucun binaire versionné) : accepté et rendu en tracés.
    const woff2 = readFileSync(join(__dirname, '..', '..', 'node_modules', '@fontsource', 'lato', 'files', 'lato-latin-700-normal.woff2'));
    const font2 = { id: 'ma-police-2', name: 'Ma police 2', format: 'woff2', src: `data:font/woff2;base64,${woff2.toString('base64')}` };
    const text2 = { ...text, fontId: 'custom:ma-police-2' };
    const parsed2 = designDocSchema.parse(withFont([font2], [text2]));
    const svg2 = renderDesignPage(parsed2, 0, {});
    expect(svg2).toContain('<path d="M');
    expect(svg2).not.toContain('Conakry</');
    // WOFF2 mensonger (octets WOFF annoncés woff2) et faux WOFF2 : refusés.
    expect(designDocSchema.safeParse(withFont([{ ...font2, src: src.replace('font/woff', 'font/woff2') }], [text2])).success).toBe(false);
    const fake2 = `data:font/woff2;base64,${Buffer.from('wOF2 pas une police').toString('base64')}`;
    expect(designDocSchema.safeParse(withFont([{ ...font2, src: fake2 }], [text2])).success).toBe(false);
  });

  it('GIF animé : accepté tel quel, faux GIF refusé, joint aux exports fixes', () => {
    expect(gifFrameCount(Buffer.from(GIF_ANIME.split(',')[1], 'base64'))).toBe(2);
    expect(isAnimatedGifDataUrl(GIF_ANIME)).toBe(true);
    expect(isAnimatedGifDataUrl(PNG_1PX)).toBe(false);
    const base = doc();
    const pages = base.pages as Record<string, unknown>[];
    const elements = pages[0].elements as Record<string, unknown>[];
    elements[1] = { ...elements[1], src: GIF_ANIME, naturalWidth: 4, naturalHeight: 4 };
    const parsed = designDocSchema.parse(base);
    expect(exportableGifs(parsed, [0])).toHaveLength(1);
    expect(exportableGifs(parsed, [2])).toHaveLength(0);
    expect(renderDesignPage(parsed, 0)).toContain('data:image/gif;base64,');
    // Un PNG renommé en GIF est refusé : la signature ne ment pas.
    elements[1] = { ...elements[1], src: PNG_1PX.replace('image/png', 'image/gif') };
    expect(designDocSchema.safeParse(base).success).toBe(false);
  });

  it('page scannée importée (PNG 1 bit CCITT converti) : acceptée, rendue, borne tenue', () => {
    // L'import PDF éditable convertit les images fax CCITT groupes 3 et 4
    // et les pochoirs en PNG borné : le contrat serveur les accepte comme
    // toute image, les rend aux exports, et refuse au delà de la borne.
    const base = doc();
    const pages = base.pages as Record<string, unknown>[];
    const elements = pages[0].elements as Record<string, unknown>[];
    elements[1] = { ...elements[1], src: PNG_1PX, naturalWidth: 1728, naturalHeight: 2200, fit: 'contain' };
    const parsed = designDocSchema.parse(base);
    expect(renderDesignPage(parsed, 0)).toContain('data:image/png;base64,');
    elements[1] = { ...elements[1], src: `data:image/png;base64,${'A'.repeat(6_000_000)}` };
    expect(designDocSchema.safeParse(base).success).toBe(false);
  });

  it('application interactive : quiz accepté et rendu en tracés, incohérences refusées', () => {
    const widget = {
      id: 'quiz1', type: 'widget', kind: 'quiz', title: 'Quelle ville ?', options: ['Conakry', 'Kindia'],
      correctIndex: 0, accent: '#0f766e', x: 100, y: 100, width: 700, height: 560, rotation: 0, opacity: 1,
    };
    const withWidget = (w: Record<string, unknown>) => {
      const base = doc();
      (base.pages as Record<string, unknown>[])[0].elements = [w];
      return base;
    };
    const parsed = designDocSchema.parse(withWidget(widget));
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('fill="#fffdf7"');
    expect(svg).toContain('<path d="M');
    expect(svg).not.toContain('Conakry</');
    // Calculateur au prix réel accepté ; sondage avec bonne réponse, quiz hors réponses,
    // calculateur sans prix et neuvième application refusés.
    const calc = { ...widget, id: 'calc1', kind: 'calculator', title: 'Riz', options: [], correctIndex: undefined, unitPrice: 450000, unitLabel: 'sac' };
    expect(designDocSchema.safeParse(withWidget(calc)).success).toBe(true);
    expect(designDocSchema.safeParse(withWidget({ ...widget, kind: 'poll' })).success).toBe(false);
    expect(designDocSchema.safeParse(withWidget({ ...widget, correctIndex: 2 })).success).toBe(false);
    expect(designDocSchema.safeParse(withWidget({ ...calc, unitPrice: undefined })).success).toBe(false);
    const many = doc();
    (many.pages as Record<string, unknown>[])[0].elements = Array.from({ length: 9 }, (_, i) => ({ ...widget, id: `quiz${i}` }));
    expect(designDocSchema.safeParse(many).success).toBe(false);
  });

  it('dégradés importés d’un PDF : fond linéaire et forme radiale acceptés et rendus, neuf arrêts refusés', () => {
    const base = doc();
    const page = (base.pages as Record<string, unknown>[])[0];
    page.background = {
      type: 'linear', angle: 90,
      stops: [{ offset: 0, color: '#0d734d' }, { offset: 1, color: '#faf2e0' }],
    };
    page.elements = [{
      id: 'halo', type: 'shape', shape: 'rect', x: 100, y: 100, width: 400, height: 300,
      rotation: 0, opacity: 1,
      fill: {
        type: 'radial',
        stops: [
          { offset: 0, color: '#ffffff' },
          { offset: 0.5, color: '#f2bf4d' },
          { offset: 1, color: '#0d734d' },
        ],
      },
    }];
    const parsed = designDocSchema.parse(base);
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('<linearGradient');
    expect(svg).toContain('<radialGradient');
    expect(svg).toContain('stop-color="#f2bf4d"');
    const tooMany = doc();
    (tooMany.pages as Record<string, unknown>[])[0].background = {
      type: 'linear', angle: 0,
      stops: Array.from({ length: 9 }, (_, i) => ({ offset: i / 8, color: '#0d734d' })),
    };
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
  });

  it('dégradé à fonction échantillonnée importé : huit arrêts acceptés et rendus, position hors borne refusée', () => {
    // Table échantillonnée PDF relue côté navigateur : huit arrêts au plus,
    // positions entre 0 et 1, couleurs hexadécimales.
    const sampled = doc();
    const colors = ['#0d734d', '#2e8b57', '#f2bf4d', '#faf2e0', '#ffffff', '#f2bf4d', '#0d734d', '#083b28'];
    (sampled.pages as Record<string, unknown>[])[0].elements = [{
      id: 'bandeau', type: 'shape', shape: 'rect', x: 0, y: 0, width: 1080, height: 240,
      rotation: 0, opacity: 1,
      fill: {
        type: 'linear', angle: 0,
        stops: colors.map((color, i) => ({ offset: Math.round((i / 7) * 10000) / 10000, color })),
      },
    }];
    const parsed = designDocSchema.parse(sampled);
    const svg = renderDesignPage(parsed, 0);
    for (const color of colors) expect(svg).toContain(`stop-color="${color}"`);
    const outOfRange = doc();
    (outOfRange.pages as Record<string, unknown>[])[0].background = {
      type: 'linear', angle: 0,
      stops: [{ offset: 0, color: '#0d734d' }, { offset: 1.2, color: '#faf2e0' }],
    };
    expect(designDocSchema.safeParse(outOfRange).success).toBe(false);
  });

  it('dégradé par composante importé : arrêts et rupture franche acceptés et rendus, couleur invalide refusée', () => {
    // Tableau de fonctions PDF par composante relu côté navigateur : les
    // arrêts combinés, rupture cousue en double arrêt à la même position,
    // doivent survivre au schéma et au rendu serveur des exports.
    const perComponent = doc();
    (perComponent.pages as Record<string, unknown>[])[0].elements = [{
      id: 'bandeau', type: 'shape', shape: 'rect', x: 0, y: 0, width: 1080, height: 240,
      rotation: 0, opacity: 1,
      fill: {
        type: 'linear', angle: 0,
        stops: [
          { offset: 0, color: '#0d734d' },
          { offset: 0.5, color: '#0d9971' },
          { offset: 0.5, color: '#f2bf4d' },
          { offset: 1, color: '#0dbfe0' },
        ],
      },
    }];
    const parsed = designDocSchema.parse(perComponent);
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('<stop offset="0.5" stop-color="#0d9971"/>');
    expect(svg).toContain('<stop offset="0.5" stop-color="#f2bf4d"/>');
    const invalid = doc();
    (invalid.pages as Record<string, unknown>[])[0].background = {
      type: 'linear', angle: 0,
      stops: [{ offset: 0, color: 'vert' }, { offset: 1, color: '#faf2e0' }],
    };
    expect(designDocSchema.safeParse(invalid).success).toBe(false);
  });

  it('dégradé à fonction calculée importé : rupture conditionnelle acceptée et rendue, neuf arrêts refusés', () => {
    // Fonction calculée PDF (type 4) exécutée côté navigateur : huit
    // arrêts, rupture franche en double arrêt, survivent au schéma et au
    // rendu serveur des exports.
    const calculated = doc();
    (calculated.pages as Record<string, unknown>[])[0].elements = [{
      id: 'bandeau', type: 'shape', shape: 'rect', x: 0, y: 0, width: 1080, height: 240,
      rotation: 0, opacity: 1,
      fill: {
        type: 'linear', angle: 0,
        stops: [
          { offset: 0, color: '#0d734d' },
          { offset: 0.2, color: '#0d734d' },
          { offset: 0.4, color: '#0d734d' },
          { offset: 0.5, color: '#0d734d' },
          { offset: 0.5, color: '#f2bf4d' },
          { offset: 0.6, color: '#f2bf4d' },
          { offset: 0.8, color: '#f2bf4d' },
          { offset: 1, color: '#f2bf4d' },
        ],
      },
    }];
    const parsed = designDocSchema.parse(calculated);
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('<stop offset="0.5" stop-color="#0d734d"/>');
    expect(svg).toContain('<stop offset="0.5" stop-color="#f2bf4d"/>');
    const tooMany = doc();
    (tooMany.pages as Record<string, unknown>[])[0].background = {
      type: 'linear', angle: 0,
      stops: Array.from({ length: 9 }, (_, i) => ({ offset: i / 8, color: '#0d734d' })),
    };
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
  });

  it('tracé composé importé : contre-forme rendue en trou pair-impair, bornes refusées', () => {
    // Anneau relu d'un PDF (opérateur étoilé ou enroulement contraire) :
    // la contre-forme reste un vrai trou au rendu serveur, motif compris.
    const ring = doc();
    (ring.pages as Record<string, unknown>[])[0].elements = [
      {
        id: 'anneau', type: 'shape', shape: 'polygon', x: 100, y: 100, width: 400, height: 300,
        rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' }, evenOdd: true,
        points: [[0, 0], [1, 0], [1, 1], [0, 1]],
        holes: [[[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]],
      },
      {
        id: 'cadre', type: 'shape', shape: 'rect', x: 100, y: 500, width: 400, height: 200,
        rotation: 0, opacity: 1,
        fill: {
          type: 'pattern', tileWidth: 80, tileHeight: 80,
          shapes: [{
            kind: 'rect', x: 4, y: 4, width: 72, height: 72, color: '#d98000', evenOdd: true,
            holes: [[[20, 20], [52, 20], [52, 52], [20, 52]]],
          }],
        },
        holes: [[[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]],
      },
    ];
    const parsed = designDocSchema.parse(ring);
    const svg = renderDesignPage(parsed, 0);
    expect(svg).toContain('d="M0 0L400 0L400 300L0 300ZM100 75L300 75L300 225L100 225Z" fill-rule="evenodd"');
    expect(svg).toContain('d="M0 0H400V200H0ZM100 50L300 50L300 150L100 150Z" fill-rule="evenodd"');
    expect(svg).toContain('d="M4 4L76 4L76 76L4 76ZM24 24L56 24L56 56L24 56Z" fill-rule="evenodd"');
    const tooMany = doc();
    (tooMany.pages as Record<string, unknown>[])[0].elements = [{
      id: 'x', type: 'shape', shape: 'polygon', x: 0, y: 0, width: 100, height: 100,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' },
      points: [[0, 0], [1, 0], [1, 1]],
      holes: Array.from({ length: 25 }, () => [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4]]),
    }];
    expect(designDocSchema.safeParse(tooMany).success).toBe(false);
    const outOfBox = doc();
    (outOfBox.pages as Record<string, unknown>[])[0].elements = [{
      id: 'x', type: 'shape', shape: 'rect', x: 0, y: 0, width: 100, height: 100,
      rotation: 0, opacity: 1, fill: { type: 'solid', color: '#0d734d' },
      holes: [[[0.2, 0.2], [1.2, 0.2], [0.4, 0.4]]],
    }];
    expect(designDocSchema.safeParse(outOfBox).success).toBe(false);
  });

  it('motif tuilé dense importé : 256 formes et 4096 sommets acceptés, au-delà refusé', () => {
    const dense = doc();
    (dense.pages as Record<string, unknown>[])[0].elements = [{
      id: 'dense', type: 'shape', shape: 'rect', x: 0, y: 0, width: 400, height: 400,
      rotation: 0, opacity: 1,
      fill: {
        type: 'pattern', tileWidth: 100, tileHeight: 100,
        shapes: Array.from({ length: 256 }, (_, i) => ({
          kind: 'polygon', x: (i % 16) * 6, y: Math.floor(i / 16) * 6, width: 5, height: 5,
          color: '#0d734d',
          points: Array.from({ length: 15 }, (_, j) => [j % 5, Math.floor(j / 5)]),
        })),
      },
    }];
    const parsed = designDocSchema.parse(dense);
    expect(renderDesignPage(parsed, 0)).toContain('<pattern');
    const tooDense = doc();
    (tooDense.pages as Record<string, unknown>[])[0].elements = [{
      id: 'dense', type: 'shape', shape: 'rect', x: 0, y: 0, width: 400, height: 400,
      rotation: 0, opacity: 1,
      fill: {
        type: 'pattern', tileWidth: 100, tileHeight: 100,
        shapes: Array.from({ length: 257 }, () => ({
          kind: 'rect', x: 0, y: 0, width: 5, height: 5, color: '#0d734d',
        })),
      },
    }];
    expect(designDocSchema.safeParse(tooDense).success).toBe(false);
  });
});
