import { existsSync } from 'node:fs';
import { FONTS, fontFilePath, shapeText } from './fonts';

describe('bibliothèque de polices sans binaire versionné', () => {
  it('résout chaque fichier du manifeste (paquet @fontsource ou assets historiques)', () => {
    expect(FONTS).toHaveLength(84);
    for (const font of FONTS) {
      for (const files of Object.values(font.files)) {
        for (const file of files) expect(existsSync(fontFilePath(file))).toBe(true);
      }
    }
  });

  it('résout une famille du lot 2026-12-24 depuis node_modules', () => {
    expect(fontFilePath('alex-brush-latin-400-normal.woff')).toContain(
      'node_modules/@fontsource/alex-brush/files/',
    );
  });

  it('met en forme du texte accentué avec une nouvelle famille', () => {
    const shaped = shapeText('Votre marque à Conakry', {
      fontId: 'alex-brush',
      weight: 400,
      size: 48,
    });
    expect(shaped.width).toBeGreaterThan(0);
    expect(shaped.toPath(0, 48)).not.toBe('');
  });
});
