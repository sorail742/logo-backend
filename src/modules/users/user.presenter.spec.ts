import { cleanBackupCodes, toTotpSetupDto } from '../auth/auth.presenter';
import { accountHealth, toExportDto, toProfileWorkspaceDto } from './user.presenter';

describe('compte relu (profil, export, 2FA)', () => {
  it('santé du compte : score et manques depuis les champs réels seulement', () => {
    expect(
      accountHealth({
        fullName: 'Sory Keita', email: 'sory@exemple.gn', phone: null,
        emailVerifiedAt: new Date(), totpEnabled: true, avatarUrl: null,
      }),
    ).toEqual({ score: 80, missing: ['avatar'] });
    expect(
      accountHealth({
        fullName: ' ', email: null, phone: null,
        emailVerifiedAt: null, totpEnabled: false, avatarUrl: null,
      }),
    ).toEqual({ score: 0, missing: ['name', 'contact', 'verified', 'totp', 'avatar'] });
  });

  it('espace du profil : rôle et type inconnus au moindre privilège', () => {
    expect(
      toProfileWorkspaceDto({
        role: 'SUPER_OWNER',
        workspace: { id: 'w1', name: 'Atelier', slug: 'atelier', kind: 'GALAXY', secret: 'x' },
      }),
    ).toEqual({
      role: 'VIEWER',
      workspace: { id: 'w1', name: 'Atelier', slug: 'atelier', kind: 'PERSONAL' },
    });
  });

  it('export : aucun secret, aucune charge brute, champs bornés', () => {
    const dto = toExportDto(
      {
        id: 'u1',
        email: 'sory@exemple.gn',
        phone: null,
        fullName: 'Sory Keita',
        avatarUrl: 'http://insecure.exemple/x.png',
        locale: 'fr',
        country: 'GN',
        role: 'USER',
        emailVerifiedAt: new Date('2026-12-01T00:00:00Z'),
        totpSecret: 'chiffre-ne-doit-pas-sortir',
        totpBackupCodes: ['empreinte'],
        createdAt: new Date('2026-11-01T00:00:00Z'),
        memberships: [
          {
            id: 'm1',
            userId: 'u1',
            workspaceId: 'w1',
            role: 'OWNER',
            createdAt: new Date('2026-11-02T00:00:00Z'),
            workspace: { id: 'w1', name: 'Projekta', creditBalance: 999 },
          },
        ],
        comments: [
          {
            id: 'c1',
            projectId: 'p1',
            authorId: 'u1',
            targetType: 'INCONNU',
            targetId: 't1',
            body: 'x'.repeat(3000),
            anchor: { pageId: 'page-1', x: 2, y: 0.5 },
            parentId: null,
            resolvedAt: null,
            resolvedById: 'u2',
            createdAt: new Date('2026-12-02T00:00:00Z'),
          },
        ],
        notifications: [
          {
            id: 'n1',
            userId: 'u1',
            type: 'BIZARRE',
            payload: { title: 'Titre', body: 'Texte', href: 'https://externe.exemple', jeton: 'x' },
            readAt: null,
            createdAt: new Date('2026-12-03T00:00:00Z'),
          },
        ],
        oauthAccounts: [{ provider: 'google', providerAccountId: '123' }, { provider: '' }],
      },
      '2026-12-24T10:38:38.000Z',
    );
    const serialized = JSON.stringify(dto);
    expect(serialized).not.toContain('chiffre-ne-doit-pas-sortir');
    expect(serialized).not.toContain('empreinte');
    expect(serialized).not.toContain('creditBalance');
    expect(serialized).not.toContain('resolvedById');
    expect(serialized).not.toContain('providerAccountId');
    expect(dto.user.totpEnabled).toBe(true);
    expect(dto.user.avatarUrl).toBeNull();
    expect(dto.user.memberships[0].role).toBe('OWNER');
    expect(dto.user.comments[0].targetType).toBe('PROJECT');
    expect(dto.user.comments[0].body).toHaveLength(2000);
    expect(dto.user.comments[0].anchor).toBeNull();
    expect(dto.user.notifications[0]).toMatchObject({ type: 'COMMENT', href: null });
    expect(dto.user.oauthAccounts).toEqual([{ provider: 'google' }]);
  });

  it('2FA : secret/URL bornés à leur forme, codes de secours filtrés', () => {
    expect(
      toTotpSetupDto('JBSWY3DPEHPK3PXP', 'otpauth://totp/Marka:sory?secret=JBSWY3DPEHPK3PXP&issuer=Marka'),
    ).toEqual({
      secret: 'JBSWY3DPEHPK3PXP',
      otpauthUrl: 'otpauth://totp/Marka:sory?secret=JBSWY3DPEHPK3PXP&issuer=Marka',
    });
    expect(toTotpSetupDto('pas base32 !', 'https://externe.exemple')).toEqual({
      secret: '',
      otpauthUrl: '',
    });
    expect(cleanBackupCodes(['ab12-cd34', 'TROP-LONG-CODE', 42, 'zz99-yy88'])).toEqual([
      'ab12-cd34',
      'zz99-yy88',
    ]);
    expect(cleanBackupCodes('ab12-cd34')).toEqual([]);
  });
});
