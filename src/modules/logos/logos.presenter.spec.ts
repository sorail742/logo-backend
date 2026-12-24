import { toLogoVariantsDto } from './logos.presenter';
import { toActivityDto } from '../projects/project.presenter';
import { toSignatureFileDto, toSignatureHtmlDto } from '../signatures/signature.presenter';

describe('historique du projet relu', () => {
  it('borne acteur/libellé/code et passe la date en ISO, sans champ de plus', () => {
    const dto = toActivityDto({
      id: 'a1',
      actor: 'x'.repeat(121),
      action: 'a créé le projet',
      code: 'project.create',
      createdAt: new Date('2026-12-24T10:00:00Z'),
    });
    expect(dto).toEqual({
      id: 'a1',
      actor: 'Système',
      action: 'a créé le projet',
      code: 'project.create',
      createdAt: '2026-12-24T10:00:00.000Z',
    });
    expect(toActivityDto({ id: 1, actor: null, action: 'y'.repeat(301), code: 'DROP TABLE', createdAt: 'n/a' }))
      .toEqual({ id: '', actor: 'Système', action: '', code: '', createdAt: '' });
  });
});

describe('variantes de logo relues', () => {
  it('garde les variantes connues, écarte doublons et SVG hors forme', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const dto = toLogoVariantsDto({
      versionId: 'v1',
      variants: [
        { id: 'color', file: 'couleur', dark: false, svg },
        { id: 'color', file: 'couleur', dark: false, svg },
        { id: 'white', file: '../blanc', dark: 'oui', svg },
        { id: 'inconnue', file: 'x', dark: false, svg },
        { id: 'black', file: 'noir', dark: false, svg: '<script>alert(1)</script>' },
        { id: 'icon', file: 'icone', dark: false, svg: `<svg>${'x'.repeat(5_000_001)}</svg>` },
      ],
    });
    expect(dto.versionId).toBe('v1');
    expect(dto.variants).toEqual([
      { id: 'color', file: 'couleur', dark: false, svg },
      { id: 'white', file: 'white', dark: false, svg },
    ]);
  });
});

describe('signature relue', () => {
  it('borne le HTML/texte et ne laisse passer que des liens http(s)', () => {
    expect(toSignatureHtmlDto({ html: '<table></table>', text: 'Bonjour' })).toEqual({
      html: '<table></table>',
      text: 'Bonjour',
    });
    expect(toSignatureHtmlDto({ html: 'x'.repeat(2_000_001), text: 42 })).toEqual({ html: '', text: '' });
    expect(
      toSignatureFileDto({
        url: 'https://stockage.exemple/cachet.png?sig=abc',
        svgUrl: 'javascript:alert(1)',
        expiresAt: '2026-12-24T10:05:00.000Z',
      }),
    ).toEqual({
      url: 'https://stockage.exemple/cachet.png?sig=abc',
      svgUrl: '',
      expiresAt: '2026-12-24T10:05:00.000Z',
    });
    expect(toSignatureFileDto({ url: null, svgUrl: null, expiresAt: 'demain' })).toEqual({
      url: '',
      svgUrl: '',
      expiresAt: '',
    });
  });
});
