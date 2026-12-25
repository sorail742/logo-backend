declare module 'fontkit' {
  interface FontkitGlyph {
    advanceWidth: number;
    path: { commands: { command: string; args: number[] }[] };
  }
  interface FontkitFont {
    unitsPerEm: number;
    numGlyphs: number;
    capHeight: number;
    hasGlyphForCodePoint(codePoint: number): boolean;
    glyphForCodePoint(codePoint: number): FontkitGlyph;
  }
  const fontkit: { create(buffer: Buffer): FontkitFont };
  export default fontkit;
}
