import { refreshCookieOptions } from './refresh-cookie.util';

describe('refreshCookieOptions', () => {
  it('SameSite=None impose Secure, même hors production', () => {
    expect(refreshCookieOptions('none', 'development')).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/api/v1/auth',
    });
  });

  it('production impose Secure quel que soit SameSite', () => {
    expect(refreshCookieOptions('lax', 'production').secure).toBe(true);
    expect(refreshCookieOptions('strict', 'production').secure).toBe(true);
  });

  it('développement local sans SameSite=None : pas de Secure (http accepté)', () => {
    expect(refreshCookieOptions('lax', 'development')).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
  });
});
