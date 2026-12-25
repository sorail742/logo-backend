import { buildDesignSiteHtml, designSiteDescription } from './design-site';
import type { DesignDoc } from './design-doc';

function doc(): DesignDoc {
  return {
    version: 1,
    width: 1080,
    height: 1080,
    pages: [
      {
        id: 'p1',
        name: 'Accueil',
        background: { type: 'solid', color: '#ffffff' },
        elements: [
          {
            id: 't1',
            type: 'text',
            x: 80,
            y: 120,
            width: 900,
            height: 120,
            rotation: 0,
            opacity: 1,
            text: 'Boutique <script>alert(1)</script> à Conakry',
            fontId: 'montserrat',
            fontWeight: 700,
            fontSize: 64,
            letterSpacing: 0,
            lineHeight: 1.1,
            align: 'center',
            uppercase: false,
            fill: { type: 'solid', color: '#065f46' },
            lines: ['Boutique à Conakry'],
            link: 'https://wa.me/224600000000',
          },
        ],
      },
      {
        id: 'p2',
        name: 'Masquée',
        hidden: true,
        background: { type: 'solid', color: '#ffffff' },
        elements: [],
      },
      {
        id: 'p3',
        name: 'Tarifs',
        background: { type: 'solid', color: '#fffbeb' },
        elements: [],
      },
    ],
  } as DesignDoc;
}

describe('site web depuis le Studio', () => {
  it('page responsive autonome : pages visibles, navigation, liens cliquables', () => {
    const html = buildDesignSiteHtml('Ma boutique', doc());
    expect(html).toContain('<title>Ma boutique</title>');
    expect(html).toContain('name="viewport"');
    expect(html).toContain('href="#page-1"');
    expect(html).toContain('>Accueil</a>');
    expect(html).toContain('>Tarifs</a>');
    expect(html).not.toContain('Masquée');
    expect(html).toContain('href="https://wa.me/224600000000"');
    expect(html).toContain('Créé avec <strong>Marka</strong>');
    expect(html).not.toContain('<script>');
  });

  it('description = premier texte réel, échappé dans les métas', () => {
    expect(designSiteDescription(doc())).toContain('Boutique');
    const html = buildDesignSiteHtml('x', doc());
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
