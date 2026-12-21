import { renderDesignPage } from './design';
import {
  designDocSchema,
  designNotesText,
  exportablePageIndices,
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
});
