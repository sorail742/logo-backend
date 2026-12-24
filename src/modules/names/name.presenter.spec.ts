import { toNameDto } from './name.presenter';
import { toSloganDto } from '../slogans/slogan.presenter';

describe('nom relu', () => {
  it('borne les textes, le score, les votes et les vérifications', () => {
    const dto = toNameDto(
      {
        id: 'n1',
        projectId: 'p1',
        jobId: 'j1',
        value: 'x'.repeat(200),
        acronym: 'y'.repeat(41),
        meaning: 'z'.repeat(601),
        style: 'INCONNU',
        pronunciation: 'p'.repeat(121),
        score: 999,
        isFavorite: 'oui',
        isRejected: false,
        createdAt: new Date(),
        votes: [
          { userId: 'u1', value: 1 },
          { userId: 'u2', value: 50 },
          { userId: 'u3', value: -1 },
        ],
        checks: Array.from({ length: 25 }, () => ({
          kind: 'INCONNU',
          target: 't'.repeat(201),
          status: 'INCONNU',
          details: { url: 'javascript:alert(1)' },
          checkedAt: new Date(),
        })),
      } as never,
      'u1',
    );
    expect(dto.value).toHaveLength(120);
    expect(dto.acronym).toBeNull();
    expect(dto.meaning).toBe('');
    expect(dto.style).toBe('DESCRIPTIVE');
    expect(dto.pronunciation).toBeNull();
    expect(dto.score).toBeNull();
    expect(dto.isFavorite).toBe(false);
    expect(dto.votes).toBe(0);
    expect(dto.myVote).toBe(1);
    expect(dto.checks).toHaveLength(20);
    expect(dto.checks[0]).toMatchObject({ kind: 'DOMAIN', target: '', status: 'UNKNOWN' });
    expect(dto.checks[0].url).toBeUndefined();
    expect(dto).not.toHaveProperty('jobId');
  });

  it('conserve un nom valide tel quel', () => {
    const dto = toNameDto(
      {
        id: 'n1',
        projectId: 'p1',
        jobId: null,
        value: 'SyliPay',
        acronym: null,
        meaning: 'Payer comme un éléphant',
        style: 'COMPOUND',
        pronunciation: 'si-li-pé',
        score: 82,
        isFavorite: true,
        isRejected: false,
        createdAt: new Date(),
        votes: [],
        checks: [],
      } as never,
      'u1',
    );
    expect(dto).toMatchObject({ value: 'SyliPay', style: 'COMPOUND', score: 82, votes: 0, myVote: 0 });
  });
});

describe('slogan relu', () => {
  it('ne laisse jamais sortir le champ interne similarTo et borne le reste', () => {
    const dto = toSloganDto({
      id: 's1',
      projectId: 'p1',
      text: 'x'.repeat(400),
      kind: 'INCONNU',
      tone: 'INCONNU',
      similarTo: 'slogan connu',
      isFavorite: 'oui',
      isChosen: true,
      createdAt: new Date(),
    } as never);
    expect(dto.text).toHaveLength(300);
    expect(dto.kind).toBe('SLOGAN');
    expect(dto.tone).toBeNull();
    expect(dto.isFavorite).toBe(false);
    expect(dto).not.toHaveProperty('similarTo');
  });
});
