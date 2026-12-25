import {
  barcodeSvg,
  code39CheckChar,
  code128Symbols,
  ean13CheckDigit,
  normalizeCode39,
  normalizeCode128,
  normalizeEan8,
  normalizeEan13,
  normalizeUpca,
} from './barcode';

describe('code-barres EAN-13', () => {
  it('calcule la clé de contrôle de l’exemple normalisé 5901234123457', () => {
    expect(ean13CheckDigit('590123412345')).toBe('7');
    expect(normalizeEan13('590123412345')).toBe('5901234123457');
    expect(normalizeEan13('5901 2341 2345 7')).toBe('5901234123457');
  });

  it('refuse une clé fausse, des lettres et les longueurs hors format', () => {
    expect(normalizeEan13('5901234123458')).toBeNull();
    expect(normalizeEan13('59012341234A')).toBeNull();
    expect(normalizeEan13('12345')).toBeNull();
    expect(barcodeSvg('ean13', '5901234123458')).toBeNull();
  });

  it('rend 95 modules plus zones de silence, gardes plus longues, fond blanc', () => {
    const result = barcodeSvg('ean13', '590123412345');
    expect(result).not.toBeNull();
    expect(result!.text).toBe('5901234123457');
    expect(result!.width).toBe(95 + 22);
    expect(result!.svg).toContain('fill="#ffffff"');
    expect(result!.svg).toContain('height="90"');
    expect(result!.svg).toContain('>5901234123457</text>');
  });
});

describe('code-barres Code 39', () => {
  it('calcule le caractère de contrôle modulo 43', () => {
    expect(code39CheckChar('CODE39')).toBe('W');
    expect(normalizeCode39('code39', true)).toBe('CODE39W');
    expect(normalizeCode39(' code39 ')).toBe('CODE39');
  });

  it('refuse les caractères hors jeu, le vide et plus de 24 caractères', () => {
    expect(normalizeCode39('café')).toBeNull();
    expect(normalizeCode39('   ')).toBeNull();
    expect(normalizeCode39('A'.repeat(25))).toBeNull();
    expect(barcodeSvg('code39', 'a*b')).toBeNull();
  });

  it('rend début et fin étoile, texte lisible et couleur bornée', () => {
    const result = barcodeSvg('code39', 'MARKA-01', { color: 'red' });
    expect(result).not.toBeNull();
    expect(result!.text).toBe('MARKA-01');
    expect(result!.svg).toContain('>MARKA-01</text>');
    expect(result!.svg).not.toContain('red');
    expect(result!.svg).toContain('fill="#111111"');
    const brand = barcodeSvg('code39', 'MARKA-01', { color: '#0f6b5c' });
    expect(brand!.svg).toContain('fill="#0f6b5c"');
    expect(brand!.width).toBe(result!.width);
  });
});

describe('codes-barres EAN-8 et UPC-A', () => {
  it('calcule les clés des exemples normalisés 96385074 et 036000291452', () => {
    expect(normalizeEan8('9638507')).toBe('96385074');
    expect(normalizeEan8('9638 5074')).toBe('96385074');
    expect(normalizeUpca('03600029145')).toBe('036000291452');
    expect(normalizeUpca('036000291452')).toBe('036000291452');
  });

  it('refuse les clés fausses et les longueurs hors format', () => {
    expect(normalizeEan8('96385075')).toBeNull();
    expect(normalizeUpca('036000291453')).toBeNull();
    expect(normalizeEan8('123456')).toBeNull();
    expect(barcodeSvg('upca', '036000291453')).toBeNull();
  });

  it('rend 67 modules EAN-8 et 95 modules UPC-A, zones de silence comprises', () => {
    const ean8 = barcodeSvg('ean8', '9638507');
    expect(ean8!.text).toBe('96385074');
    expect(ean8!.width).toBe(67 + 14);
    const upca = barcodeSvg('upca', '03600029145');
    expect(upca!.text).toBe('036000291452');
    expect(upca!.width).toBe(95 + 18);
    expect(upca!.svg).toContain('height="90"');
  });
});

describe('code-barres Code 128', () => {
  it('paquète les chiffres par paires au plus court, clé modulo 103', () => {
    // Exemple documenté PAL-204817 : début B, PAL-, bascule C, 20 48 17, clé 47.
    expect(code128Symbols('PAL-204817')).toEqual([104, 48, 33, 44, 13, 99, 20, 48, 17, 47]);
    expect(code128Symbols('12345678')).toEqual([105, 12, 34, 56, 78, 47]);
    expect(code128Symbols('123456789')).toEqual([104, 17, 99, 23, 45, 67, 89, 98]);
  });

  it('refuse les accents, le vide et plus de 48 caractères', () => {
    expect(normalizeCode128('café')).toBeNull();
    expect(normalizeCode128('   ')).toBeNull();
    expect(normalizeCode128('A'.repeat(49))).toBeNull();
    expect(barcodeSvg('code128', 'café')).toBeNull();
  });

  it('rend zones de silence de 10 modules et texte lisible', () => {
    const result = barcodeSvg('code128', 'PAL-204817');
    expect(result!.text).toBe('PAL-204817');
    // 10 symboles de 11 modules, arrêt de 13, silence 10 de chaque côté.
    expect(result!.width).toBe(10 * 11 + 13 + 20);
    expect(result!.svg).toContain('>PAL-204817</text>');
  });
});
