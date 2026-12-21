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
});
