import { enrichImagePromptLocally, sanitizeEnrichedPrompt, wantsText } from './image-prompt';
import type { ImageGenerationInput } from '../../shared/ai-schemas';

const base: ImageGenerationInput = {
  prompt: 'Story pour une boutique de mode',
  style: 'auto',
  aspect: 'portrait',
  palette: ['#0f6b5c', '#f2b705'],
  count: 4,
};

describe('enrichImagePromptLocally', () => {
  it('transforme une description courte en brief visuel détaillé', () => {
    const prompt = enrichImagePromptLocally(base);
    expect(prompt).toContain('Story pour une boutique de mode');
    expect(prompt).toContain('vertical portrait composition');
    expect(prompt).toContain('#0f6b5c #f2b705');
    expect(prompt).toContain('warm natural light');
    expect(prompt).toContain('no text, no letters, no watermark');
  });

  it('décrit le style choisi (wax, bogolan…)', () => {
    expect(enrichImagePromptLocally({ ...base, style: 'wax' })).toContain('wax print');
    expect(enrichImagePromptLocally({ ...base, style: 'bogolan' })).toContain('Bogolan');
  });

  it('ne bannit pas le texte quand il est demandé, réserve un espace titre', () => {
    const prompt = enrichImagePromptLocally({ ...base, prompt: 'Affiche concert avec titre en haut' });
    expect(prompt).not.toContain('no text');
    expect(prompt).toContain('empty space for a title');
  });
});

describe('wantsText / sanitizeEnrichedPrompt', () => {
  it('détecte une demande de texte FR et EN', () => {
    expect(wantsText('flyer avec le slogan de la boutique')).toBe(true);
    expect(wantsText('poster with a big title')).toBe(true);
    expect(wantsText('boutique de mode à Conakry')).toBe(false);
  });

  it('borne et nettoie un prompt enrichi, rejette le reste', () => {
    expect(sanitizeEnrichedPrompt('trop court')).toBeNull();
    expect(sanitizeEnrichedPrompt('x'.repeat(1300))).toBeNull();
    expect(sanitizeEnrichedPrompt(42)).toBeNull();
    expect(sanitizeEnrichedPrompt(`ligne 1\n${'détail '.repeat(20)}`)).not.toContain('\n');
  });
});
