import { toNotificationDto } from './notification.presenter';

const base = {
  id: 'n1',
  userId: 'u1',
  type: 'COMMENT',
  payload: { title: 'Mention', body: 'Sur le logo', href: '/app/projets/p1/logos' },
  readAt: null,
  createdAt: new Date('2026-12-24T07:58:00Z'),
};

describe('toNotificationDto', () => {
  it('notification valide inchangée, destinataire jamais exposé', () => {
    const dto = toNotificationDto(base as never);
    expect(dto).toMatchObject({
      id: 'n1',
      type: 'COMMENT',
      title: 'Mention',
      href: '/app/projets/p1/logos',
    });
    expect(dto).not.toHaveProperty('userId');
    expect(dto).not.toHaveProperty('payload');
  });

  it('charge utile corrompue : type ramené, lien externe refusé, textes bornés', () => {
    for (const href of ['https://example.com', '//example.com', 'javascript:alert(1)', '/\\evil']) {
      const dto = toNotificationDto({
        ...base,
        type: 'SECRET',
        payload: { title: 't'.repeat(400), body: 42, href },
      } as never);
      expect(dto.type).toBe('COMMENT');
      expect(dto.title).toHaveLength(300);
      expect(dto.body).toBe('');
      expect(dto.href).toBeNull();
    }
    expect(toNotificationDto({ ...base, payload: null } as never)).toMatchObject({
      title: '',
      body: '',
      href: null,
    });
  });
});
