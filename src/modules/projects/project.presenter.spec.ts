import { toBriefDto, toProjectDto } from './project.presenter';
import { toCheckDto } from '../names/name.presenter';

describe('brief relu', () => {
  it('écarte les champs hors forme et borne les listes', () => {
    const brief = toBriefDto({
      sector: 'Éducation',
      mission: 'x'.repeat(501),
      values: ['jeunesse', 42, '', ...Array.from({ length: 20 }, (_, i) => `v${i}`)],
      audience: null,
      languages: ['de', 'en', 'en'],
      nameStyles: ['DESCRIPTIVE', 'INCONNU'],
      maxLength: 999,
      mustInclude: 'pas-une-liste',
      mustAvoid: ['a'.repeat(41), 'ok'],
      tone: null,
    } as never);
    expect(brief.sector).toBe('Éducation');
    expect(brief.mission).toBe('');
    expect(brief.values).toHaveLength(10);
    expect(brief.values).not.toContain(42);
    expect(brief.languages).toEqual(['en']);
    expect(brief.nameStyles).toEqual(['DESCRIPTIVE']);
    expect(brief.maxLength).toBeNull();
    expect(brief.mustInclude).toEqual([]);
    expect(brief.mustAvoid).toEqual(['ok']);
    expect(brief.audience).toBe('');
    expect(brief.tone).toBe('');
  });

  it('retombe sur le français si aucune langue valide', () => {
    expect(toBriefDto({ languages: ['de'] } as never).languages).toEqual(['fr']);
  });
});

describe('aperçu du projet', () => {
  const base = {
    id: 'p1',
    brief: null,
    chosenName: null,
    website: null,
    _count: { logos: 1, signatures: 0, brandKits: 0, slogans: 0 },
  };
  it('ne renvoie jamais une spec corrompue telle quelle', () => {
    const dto = toProjectDto({ ...base, logos: [{ versions: [{ spec: { colors: 'rouge' } }] }] } as never, 'u1');
    expect(dto.previewSpec?.colors.primary).toMatch(/^#[0-9a-f]{6}$/i);
    expect(dto.progress.logo).toBe(true);
  });
  it('sans logo, pas d’aperçu', () => {
    const dto = toProjectDto({ ...base, logos: [] } as never, 'u1');
    expect(dto.previewSpec).toBeNull();
  });
});

describe('lien de vérification relu', () => {
  const row = { kind: 'DOMAIN', target: 'exemple.gn', status: 'UNKNOWN', checkedAt: new Date() };
  it('ne laisse sortir qu’un lien https borné', () => {
    expect(toCheckDto({ ...row, details: { url: 'javascript:alert(1)' } } as never).url).toBeUndefined();
    expect(toCheckDto({ ...row, details: { url: 42, manualCheck: 'https://who.is/whois/exemple.gn' } } as never).url).toBe(
      'https://who.is/whois/exemple.gn',
    );
    expect(toCheckDto({ ...row, details: 'corrompu' } as never).url).toBeUndefined();
  });
});
