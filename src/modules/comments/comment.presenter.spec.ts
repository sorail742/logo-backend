import { toCommentDto } from './comment.presenter';

const base = {
  id: 'c1',
  projectId: 'p1',
  authorId: 'u1',
  targetType: 'DESIGN',
  targetId: 'd1',
  body: 'Bonjour @Sory Keita',
  anchor: { pageId: 'page-1', x: 0.25, y: 0.5 },
  parentId: null,
  resolvedAt: null,
  resolvedById: null,
  createdAt: new Date('2026-12-24T07:58:00Z'),
  author: { fullName: 'Awa Diallo' },
};
const members = [{ userId: 'u2', fullName: 'Sory Keita', email: 'sory@example.com' }];

describe('toCommentDto', () => {
  it('commentaire valide inchangé, projet interne jamais exposé', () => {
    const dto = toCommentDto(base as never, members);
    expect(dto).toMatchObject({
      id: 'c1',
      authorName: 'Awa Diallo',
      targetType: 'DESIGN',
      anchor: { pageId: 'page-1', x: 0.25, y: 0.5 },
      mentions: [{ userId: 'u2', fullName: 'Sory Keita' }],
    });
    expect(dto).not.toHaveProperty('projectId');
  });

  it('épingle hors forme, cible inconnue et texte démesuré bornés', () => {
    const dto = toCommentDto(
      {
        ...base,
        targetType: 'SECRET',
        body: 'x'.repeat(3000),
        anchor: { pageId: 'page-1', x: 2, y: 'haut' },
        parentId: 'y'.repeat(100),
        author: { fullName: 'n'.repeat(200) },
      } as never,
      members,
    );
    expect(dto.targetType).toBe('PROJECT');
    expect(dto.body).toHaveLength(2000);
    expect(dto.anchor).toBeNull();
    expect(dto.parentId).toBeNull();
    expect(dto.authorName).toHaveLength(120);
  });
});
