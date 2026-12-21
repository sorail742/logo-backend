import { renderDesignPage, substituteDynamicText } from './design';
import { designDocSchema, type DesignDoc } from './design-doc';
import { sanitizeSvg } from './svg';

const DATE = new Date(2026, 11, 21); // 21/12/2026

function docWith(text: string, notes?: string): DesignDoc {
  const page = (id: string, elements: DesignDoc['pages'][number]['elements']) => ({
    id,
    background: { type: 'solid' as const, color: '#ffffff' },
    elements,
    ...(notes ? { notes } : {}),
  });
  const element = {
    id: 't1',
    type: 'text' as const,
    x: 40,
    y: 40,
    width: 900,
    height: 80,
    rotation: 0,
    opacity: 1,
    text,
    fontId: 'inter',
    fontWeight: 400,
    fontSize: 48,
    letterSpacing: 0,
    lineHeight: 1.2,
    align: 'left' as const,
    uppercase: false,
    fill: { type: 'solid' as const, color: '#111827' },
    lines: [text],
  };
  return {
    version: 1,
    width: 1080,
    height: 1080,
    pages: [page('p1', []), page('p2', [element])],
  };
}

describe('Texte dynamique du Studio', () => {
  it('substitue page, pages, date et projet', () => {
    expect(
      substituteDynamicText('Page {{page}} / {{pages}} — {{projet}} — {{date}}', {
        page: 2,
        pages: 5,
        projectName: 'Projekta',
        date: DATE,
      }),
    ).toBe('Page 2 / 5 — Projekta — 21/12/2026');
  });

  it('laisse le jeton projet tel quel sans nom connu (pas d\u2019effacement silencieux)', () => {
    expect(substituteDynamicText('{{projet}}', {})).toBe('{{projet}}');
    expect(substituteDynamicText('{{project}}', { projectName: 'Marka' })).toBe('Marka');
  });

  it('texte sans jeton inchangé', () => {
    expect(substituteDynamicText('Bonjour', { page: 1 })).toBe('Bonjour');
  });

  it('rendu de page : le numéro réel de la page est substitué (texte en tracés)', () => {
    const withToken = renderDesignPage(docWith('{{page}}/{{pages}}'), 1, {
      projectName: 'Projekta',
      date: DATE,
    });
    const literal = renderDesignPage(docWith('2/2'), 1, { date: DATE });
    // Même géométrie de tracés que le texte littéral « 2/2 ».
    expect(withToken).toBe(literal);
  });

  it('notes de page : acceptées bornées, jamais rendues dans l\u2019export', () => {
    const doc = docWith('Bonjour', 'Dire bonjour, puis présenter le flyer.');
    expect(designDocSchema.safeParse(doc).success).toBe(true);
    const svg = renderDesignPage(doc, 1, { date: DATE });
    expect(svg).not.toContain('présenter le flyer');
    const tooLong = docWith('Bonjour', 'x'.repeat(2001));
    expect(designDocSchema.safeParse(tooLong).success).toBe(false);
  });

  it('dessin libre : élément svg source drawing accepté, path conservé par le nettoyage', () => {
    const drawing =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" width="200" height="120">' +
      '<path d="M10 100 L60 20 L110 90 L190 30" fill="none" stroke="#0f766e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const clean = sanitizeSvg(drawing);
    expect(clean).not.toBeNull();
    expect(clean).toContain('<path');
    expect(clean!.toLowerCase()).toContain('m10 100');
    const doc: DesignDoc = {
      version: 1,
      width: 1080,
      height: 1080,
      pages: [
        {
          id: 'p1',
          background: { type: 'solid', color: '#ffffff' },
          elements: [
            {
              id: 'd1',
              type: 'svg',
              source: 'drawing',
              svg: clean!,
              x: 100,
              y: 100,
              width: 400,
              height: 240,
              rotation: 0,
              opacity: 1,
            },
          ],
        },
      ],
    };
    expect(designDocSchema.safeParse(doc).success).toBe(true);
    expect(renderDesignPage(doc, 0)).toContain('<path');
  });
});
