import { toUserDto } from '../users/user.presenter';
import { toInvitationDto, toMemberDto, toWorkspaceDto } from './workspace.presenter';

describe('profil relu', () => {
  it('borne les champs et ne laisse jamais sortir le secret TOTP', () => {
    const dto = toUserDto({
      id: 'u1', email: 'a'.repeat(255), phone: 'p'.repeat(31),
      fullName: 'x'.repeat(200), avatarUrl: 'javascript:alert(1)',
      locale: 'de', country: 'guinee', role: 'SUPER_ADMIN_X',
      emailVerifiedAt: 'hier', totpSecret: 'secret', createdAt: new Date(),
    } as never);
    expect(dto).toMatchObject({
      email: null, phone: null, avatarUrl: null, locale: 'fr',
      country: 'GN', role: 'USER', emailVerifiedAt: null, totpEnabled: true,
    });
    expect(dto.fullName).toHaveLength(120);
    expect(dto).not.toHaveProperty('totpSecret');
  });
});

describe('espace, membre et invitation relus', () => {
  it('ramène rôle et offre inconnus au moindre privilège', () => {
    const ws = toWorkspaceDto({
      id: 'w1', name: 'x'.repeat(200), slug: 's'.repeat(121), kind: 'INCONNU',
      creditBalance: 1.5, viewerDownloads: 'oui',
      members: [{ role: 'SUPER' }],
      subscription: { status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 86400000), plan: { code: 'ILLIMITE' } },
    } as never);
    expect(ws).toMatchObject({ slug: '', kind: 'PERSONAL', creditBalance: 0, viewerDownloads: false, role: null, planCode: 'FREE' });
    expect(ws.name).toHaveLength(120);

    const member = toMemberDto({
      role: 'SUPER', createdAt: new Date(),
      user: { id: 'u2', fullName: 'y'.repeat(200), email: 'b'.repeat(255), avatarUrl: 'http://x.gn/a.png' },
    } as never);
    expect(member).toMatchObject({ email: null, avatarUrl: null, role: 'VIEWER' });
    expect(member.fullName).toHaveLength(120);

    const invitation = toInvitationDto(
      { id: 'i1', email: '*', role: 'SUPER', expiresAt: new Date() } as never,
      't'.repeat(201),
    );
    expect(invitation).toMatchObject({ email: '', role: 'VIEWER', isLink: true });
    expect(invitation).not.toHaveProperty('token');
  });

  it('conserve un espace valide tel quel', () => {
    const ws = toWorkspaceDto({
      id: 'w1', name: 'Projekta', slug: 'projekta', kind: 'ORGANIZATION',
      creditBalance: 42, viewerDownloads: true, members: [{ role: 'OWNER' }], subscription: null,
    } as never);
    expect(ws).toMatchObject({ name: 'Projekta', kind: 'ORGANIZATION', creditBalance: 42, role: 'OWNER', planCode: 'FREE', renewsAt: null });
  });
});
