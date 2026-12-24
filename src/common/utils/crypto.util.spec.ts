import { cleanPublicToken, decrypt, encrypt, randomToken, sha256 } from './crypto.util';

const KEY = 'a'.repeat(64);

describe('crypto.util', () => {
  it('chiffre puis déchiffre un secret', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const enc = encrypt(secret, KEY);
    expect(enc).not.toContain(secret);
    expect(decrypt(enc, KEY)).toBe(secret);
  });

  it('refuse un texte chiffré altéré', () => {
    const enc = encrypt('x', KEY).split('.');
    enc[2] = Buffer.from('y').toString('base64url');
    expect(() => decrypt(enc.join('.'), KEY)).toThrow();
  });

  it('trime les bords d\'un jeton public collé sans toucher à sa casse', () => {
    expect(cleanPublicToken('  AbC-_123\n')).toBe('AbC-_123');
    expect(cleanPublicToken('   ')).toBe('');
    // Formes réelles émises : 24 caractères (kit), 32 (BAT, invitation).
    expect(cleanPublicToken('a'.repeat(24))).toBe('a'.repeat(24));
    expect(cleanPublicToken('A-_9'.repeat(8))).toBe('A-_9'.repeat(8));
    expect(cleanPublicToken('a'.repeat(64))).toBe('a'.repeat(64));
    // Démesuré ou hors alphabet base64url : introuvable, jamais requêté tel quel.
    expect(cleanPublicToken('a'.repeat(65))).toBe('');
    expect(cleanPublicToken('abc/def+ghi=')).toBe('');
    expect(cleanPublicToken('jeton avec espaces')).toBe('');
  });

  it('produit des jetons uniques et des empreintes stables', () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(sha256('abc')).toBe(sha256('abc'));
  });
});
