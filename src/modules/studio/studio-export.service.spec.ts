import { designDocSchema, type DesignDoc } from '../../render/design-doc';
import { buildStudioExport } from './studio-export.service';
import type { StudioExportInput } from './studio.service';

function doc(): DesignDoc {
  return designDocSchema.parse({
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
            type: 'shape',
            shape: 'rect',
            x: 100,
            y: 800,
            width: 400,
            height: 90,
            rotation: 0,
            opacity: 1,
            fill: { type: 'solid', color: '#0f6b5c' },
            link: 'https://wa.me/224624284874',
          },
        ],
      },
      {
        id: 'p2',
        hidden: true,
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
  });
}

const input = (patch: Partial<StudioExportInput>): StudioExportInput => ({
  designId: 'design-1',
  format: 'svg',
  pages: [],
  cropMarks: false,
  ...patch,
});

const pdfPageCount = (data: Buffer) =>
  (data.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe('Export Studio — sélection, pages masquées, notes', () => {
  it('SVG : sélection respectée, page masquée exclue, notes.txt joint en ZIP', async () => {
    const file = await buildStudioExport(
      doc(),
      'Présentation',
      input({ pages: [2, 1, 0, 2], includeNotes: true }),
    );
    expect(file.fileName).toBe('presentation-svg.zip');
    expect(file.mimeType).toBe('application/zip');
    expect(file.pages).toBe(2);
    expect(file.notesPages).toBe(1);
    const names = file.data.toString('latin1');
    expect(names).toContain('presentation-page-1.svg');
    expect(names).toContain('presentation-page-3.svg');
    expect(names).not.toContain('page-2.svg');
    expect(names).toContain('notes.txt');
  });

  it('SVG une page sans notes : fichier simple ; avec notes : ZIP', async () => {
    const plain = await buildStudioExport(doc(), 'Affiche', input({ pages: [0] }));
    expect(plain.fileName).toBe('affiche.svg');
    expect(plain.data.toString()).toContain('<a href="https://wa.me/224624284874"');
    const withNotes = await buildStudioExport(
      doc(),
      'Affiche',
      input({ pages: [0], includeNotes: true }),
    );
    expect(withNotes.fileName).toBe('affiche-svg.zip');
    expect(withNotes.data.toString('latin1')).toContain('notes.txt');
  });

  it('PDF : pages visibles + pages de notes en fin, annotation de lien', async () => {
    const plain = await buildStudioExport(doc(), 'Présentation', input({ format: 'pdf' }));
    expect(plain.pages).toBe(2);
    expect(plain.notesPages).toBe(0);
    expect(pdfPageCount(plain.data)).toBe(2);
    // Annotation cliquable vers le lien de l'élément.
    expect(plain.data.toString('latin1')).toContain('https://wa.me/224624284874');

    const withNotes = await buildStudioExport(
      doc(),
      'Présentation',
      input({ format: 'pdf', includeNotes: true }),
    );
    expect(withNotes.pages).toBe(2);
    expect(withNotes.notesPages).toBe(2);
    expect(pdfPageCount(withNotes.data)).toBe(4);
  });

  it('JPG : une page, qualité appliquée (fichier plus léger à 40 qu’à 100)', async () => {
    const low = await buildStudioExport(
      doc(),
      'Affiche',
      input({ format: 'jpg', pages: [0], quality: 40 }),
    );
    const high = await buildStudioExport(
      doc(),
      'Affiche',
      input({ format: 'jpg', pages: [0], quality: 100 }),
    );
    expect(low.fileName).toBe('affiche.jpg');
    expect(low.mimeType).toBe('image/jpeg');
    expect(low.data[0]).toBe(0xff);
    expect(low.data[1]).toBe(0xd8);
    expect(low.data.length).toBeLessThan(high.data.length);
  });

  it('toutes pages masquées : erreur claire, pas de fichier vide', async () => {
    const hidden = designDocSchema.parse({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          hidden: true,
          background: { type: 'solid', color: '#ffffff' },
          elements: [],
        },
      ],
    });
    await expect(buildStudioExport(hidden, 'Cachée', input({}))).rejects.toThrow(
      'Aucune page visible à exporter',
    );
    await expect(buildStudioExport(doc(), 'Présentation', input({ pages: [1] }))).rejects.toThrow(
      'Aucune page visible à exporter',
    );
  });

  it('audio : une page avec voix off part en ZIP, piste et manifeste joints', async () => {
    const withAudio = designDocSchema.parse({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [{ id: 'p1', background: { type: 'solid', color: '#ffffff' }, elements: [] }],
      audio: [
        {
          id: 'a1',
          name: 'Voix off',
          kind: 'voice',
          src: 'data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibQ==',
          durationSec: 8,
          volume: 1,
          pageId: 'p1',
        },
      ],
    });
    const file = await buildStudioExport(withAudio, 'Affiche', input({ pages: [0] }));
    expect(file.fileName).toBe('affiche-svg.zip');
    expect(file.audioTracks).toBe(1);
    const names = file.data.toString('latin1');
    expect(names).toContain('audio/affiche-audio-1.webm');
    expect(names).toContain('audio.txt');
  });

  it('vidéo : une page avec clip part en ZIP, clip et manifeste timeline joints', async () => {
    const withVideo = designDocSchema.parse({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          durationSec: 9,
          background: { type: 'solid', color: '#ffffff' },
          elements: [
            {
              id: 'v1',
              type: 'video',
              name: 'Devanture',
              src: 'data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibQ==',
              naturalWidth: 1280,
              naturalHeight: 720,
              durationSec: 14,
              fit: 'cover',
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
            },
          ],
        },
      ],
    });
    const file = await buildStudioExport(withVideo, 'Affiche', input({ pages: [0] }));
    expect(file.fileName).toBe('affiche-svg.zip');
    expect(file.videoClips).toBe(1);
    const names = file.data.toString('latin1');
    expect(names).toContain('video/affiche-video-1.webm');
    expect(names).toContain('video.txt');
    // PDF visuel : aucun clip joint, dit par le compteur.
    const pdf = await buildStudioExport(withVideo, 'Affiche', input({ format: 'pdf', pages: [0] }));
    expect(pdf.videoClips).toBe(0);
  });

  it('GIF animé : intégré au SVG, joint tel quel au ZIP JPG, absent du PDF fixe', async () => {
    const withGif = designDocSchema.parse({
      version: 1,
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          background: { type: 'solid', color: '#ffffff' },
          elements: [
            {
              id: 'g1',
              type: 'image',
              name: 'Pousse animée',
              src: 'data:image/gif;base64,R0lGODlhBAAEAIEAAA9rXAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAABAAEAAAICQABCBxIsCCAgAAh+QQBFAABACwAAAAABAAEAIH1ngsAAAAAAAAAAAAICQABCBxIsCCAgAA7',
              naturalWidth: 4,
              naturalHeight: 4,
              fit: 'cover',
              mask: 'none',
              x: 60,
              y: 60,
              width: 400,
              height: 400,
              rotation: 0,
              opacity: 1,
            },
          ],
        },
      ],
    });
    const svg = await buildStudioExport(withGif, 'Affiche', input({ pages: [0] }));
    expect(svg.fileName).toBe('affiche.svg');
    expect(svg.gifImages).toBe(1);
    expect(svg.data.toString()).toContain('data:image/gif;base64,');
    const jpg = await buildStudioExport(withGif, 'Affiche', input({ format: 'jpg', pages: [0] }));
    expect(jpg.fileName).toBe('affiche-jpg.zip');
    expect(jpg.gifImages).toBe(1);
    const names = jpg.data.toString('latin1');
    expect(names).toContain('gif/affiche-gif-1.gif');
    expect(names).toContain('gif.txt');
    const pdf = await buildStudioExport(withGif, 'Affiche', input({ format: 'pdf', pages: [0] }));
    expect(pdf.gifImages).toBe(0);
  });

  it('GIF animé de la page composée : animations jouées, boucle, notes refusées', async () => {
    const animated = designDocSchema.parse({
      version: 1,
      width: 800,
      height: 800,
      pages: [
        {
          id: 'p1',
          background: { type: 'solid', color: '#fdf6ec' },
          elements: [
            {
              id: 'cta',
              type: 'shape',
              shape: 'rect',
              x: 100,
              y: 300,
              width: 400,
              height: 120,
              rotation: 0,
              opacity: 1,
              fill: { type: 'solid', color: '#0f6b5c' },
              animation: { kind: 'pulse', durationMs: 900 },
            },
            {
              id: 'titre',
              type: 'shape',
              shape: 'ellipse',
              x: 250,
              y: 80,
              width: 300,
              height: 150,
              rotation: 0,
              opacity: 1,
              fill: { type: 'solid', color: '#e67e00' },
              animation: { kind: 'fade', durationMs: 900 },
            },
          ],
        },
        {
          id: 'p2',
          background: { type: 'solid', color: '#ffffff' },
          elements: [],
        },
      ],
    });
    const file = await buildStudioExport(
      animated,
      'Promo',
      input({ format: 'gif', pages: [0, 1], gifSeconds: 1, gifSide: 480 }),
    );
    expect(file.fileName).toBe('promo.gif');
    expect(file.mimeType).toBe('image/gif');
    expect(file.pages).toBe(2);
    expect(file.data.subarray(0, 6).toString()).toBe('GIF89a');
    expect(file.data.readUInt16LE(6)).toBe(480);
    expect(file.data.toString('latin1')).toContain('NETSCAPE2.0');
    // 2 pages × 10 images (1 s par page à 10 images par seconde), comptées
    // en parcourant les blocs GIF.
    let frames = 0;
    let at = 13 + 256 * 3;
    const skipBlocks = () => {
      while (file.data[at] !== 0) at += file.data[at] + 1;
      at++;
    };
    while (at < file.data.length && file.data[at] !== 0x3b) {
      if (file.data[at] === 0x21) {
        const label = file.data[at + 1];
        at += 2;
        if (label === 0xf9) {
          frames++;
          at += file.data[at] + 2;
        } else skipBlocks();
      } else {
        at += 11;
        skipBlocks();
      }
    }
    expect(frames).toBe(20);
    await expect(
      buildStudioExport(animated, 'Promo', input({ format: 'gif', pages: [0], includeNotes: true })),
    ).rejects.toThrow('notes');
  });
});
