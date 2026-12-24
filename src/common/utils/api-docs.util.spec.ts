import { shouldExposeApiDocs } from './api-docs.util';

describe('shouldExposeApiDocs', () => {
  it('expose la documentation hors production', () => {
    expect(shouldExposeApiDocs('development')).toBe(true);
    expect(shouldExposeApiDocs('test')).toBe(true);
    expect(shouldExposeApiDocs(undefined)).toBe(true);
  });

  it('la masque en production', () => {
    expect(shouldExposeApiDocs('production')).toBe(false);
  });
});
