import { cleanBackupCodes, toSessionDto, toTotpSetupDto } from './auth.presenter';

describe('auth.presenter', () => {
  it('ne laisse sortir le secret 2FA que dans sa forme base32 avec URL Marka', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const url = 'otpauth://totp/Marka:sory?secret=x&issuer=Marka';
    expect(toTotpSetupDto(secret, url)).toEqual({ secret, otpauthUrl: url });
    expect(toTotpSetupDto('pas base32 !', url).secret).toBe('');
    expect(toTotpSetupDto(secret, 'https://exemple.test').otpauthUrl).toBe('');
  });

  it('filtre les codes de secours hors forme et borne à 20', () => {
    expect(cleanBackupCodes(['ab12-cd34', 'TROP-LONG-CODE', 42, 'zz99-yy88'])).toEqual([
      'ab12-cd34',
      'zz99-yy88',
    ]);
    expect(cleanBackupCodes('pas un tableau')).toEqual([]);
  });

  it('ne laisse sortir le jeton d’accès que dans sa forme JWT bornée', () => {
    const user = { id: 'u1' };
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.signature_1-2';
    expect(toSessionDto(jwt, user)).toEqual({ accessToken: jwt, tokenType: 'Bearer', user });
    expect(toSessionDto('pas-un-jwt', user).accessToken).toBe('');
    expect(toSessionDto('a.b', user).accessToken).toBe('');
    expect(toSessionDto(`a.${'b'.repeat(5000)}.c`, user).accessToken).toBe('');
    expect(toSessionDto('a.b.c d', user).accessToken).toBe('');
  });
});
