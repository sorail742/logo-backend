import { assembleFluxPrompt, buildDesignBrief, designBriefClauseList, detectSector, enrichImagePromptLocally, evaluateBriefQuality, extractHeadline, extractProvidedFacts, FLUX_PROMPT_MAX, formatBrief, sanitizeEnrichedPrompt, wantsText } from './image-prompt';
import type { ImageGenerationInput } from '../../shared/ai-schemas';

const base: ImageGenerationInput = {
  prompt: 'Story pour une boutique de mode',
  style: 'auto',
  aspect: 'portrait',
  palette: ['#0f6b5c', '#f2b705'],
  count: 1,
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

  it('ne bannit pas le texte quand il est demandé', () => {
    const prompt = enrichImagePromptLocally({ ...base, prompt: 'Affiche concert avec titre en haut' });
    expect(prompt).not.toContain('no text, no letters, no watermark, no logo');
    expect(prompt).toContain('headline');
  });

  it('flyer : vraie composition d affiche avec le titre exact de la demande', () => {
    const prompt = enrichImagePromptLocally({
      ...base,
      prompt: 'flyer pour la formation en Muse ai',
      format: 'flyer-a5',
    });
    expect(prompt).toContain('real printed flyer design');
    expect(prompt).toContain('exact headline text "Formation en Muse ai"');
    expect(prompt).toContain('information band at the bottom');
    expect(prompt).toContain('not a generic abstract illustration');
    expect(prompt).not.toContain('no text');
  });

  it('logo : symbole simple sur fond uni, sans texte', () => {
    const prompt = enrichImagePromptLocally({ ...base, prompt: 'logo boulangerie', format: 'logo-canvas' });
    expect(prompt).toContain('simple memorable logo symbol');
    expect(prompt).toContain('plain solid background');
    expect(prompt).toContain('no text');
  });

  it('post : visuel réseaux sociaux avec accroche', () => {
    expect(formatBrief({ ...base, prompt: 'promo rentrée', format: 'post-square' })).toContain(
      'social media design',
    );
  });
});

describe('brief de design structuré (méthode professionnelle)', () => {
  it('flyer formation : objectif, hiérarchie, palette limitée, aucune info inventée', () => {
    const input = { ...base, prompt: 'flyer pour la formation en Muse ai', format: 'flyer-a5' as const, palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] };
    const brief = buildDesignBrief(input);
    expect(brief.headline).toBe('Formation en Muse ai');
    expect(brief.objective).toContain('training');
    expect(brief.hierarchy[0]).toContain('headline');
    expect(brief.palette).toHaveLength(3);
    expect(brief.providedFacts).toEqual([]);
    expect(brief.accuracy).toContain('invent no date');
    const prompt = enrichImagePromptLocally(input);
    expect(prompt).toContain('contrast at least 4.5:1');
    expect(prompt).toContain('maximum two typefaces');
    expect(prompt).toContain('white space');
    expect(prompt).toContain('no gibberish');
    expect(prompt).toContain('empty information band');
  });

  it('ne reprend que les faits fournis, exactement', () => {
    const facts = extractProvidedFacts('Concert samedi 20h à Conakry, entrée 50000 GNF, réservez au 624 28 48 74');
    expect(facts.join(' ')).toContain('20h');
    expect(facts.join(' ')).toContain('50000 GNF');
    const prompt = enrichImagePromptLocally({ ...base, prompt: 'affiche concert samedi 20h, entrée 50000 GNF', format: 'poster-a3' });
    expect(prompt).toContain('only these exact provided details');
    expect(prompt).toContain('50000 GNF');
  });
});

describe('prompt FLUX borné (limite Cloudflare 2048 caractères)', () => {
  it('cas réel du 2026-12-20 : restaurant, le prompt tient sous la borne', () => {
    const prompt = enrichImagePromptLocally({
      ...base,
      prompt: 'Flyer pour un restaurant à Conakry, poulet braisé, ouvert tous les jours, contact 624 28 48 74',
      aspect: 'square',
      format: 'post-square',
      palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'],
    });
    expect(prompt.length).toBeLessThanOrEqual(FLUX_PROMPT_MAX);
    expect(FLUX_PROMPT_MAX).toBeLessThan(2048);
    expect(prompt).toContain('exact headline text "Restaurant à Conakry"');
    expect(prompt).toContain('"624 28 48 74"');
    expect(prompt).toContain('sector food');
    expect(prompt).not.toContain('seed');
  });

  it('tous formats et demande maximale de 300 caractères : jamais au-delà de la borne', () => {
    const formats = ['slide', 'post-square', 'story', 'logo-canvas', 'flyer-a5', 'poster-a3', 'business-card', 'facebook-cover', undefined] as const;
    for (const format of formats) {
      const prompt = enrichImagePromptLocally({
        ...base,
        prompt: `Affiche concert exceptionnel à Conakry ${'avec beaucoup de détails importants '.repeat(7)}samedi 20h, entrée 50000 GNF, contact 624 28 48 74`.slice(0, 300),
        format,
        style: 'bogolan',
        palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4', '#111111', '#222222'],
      });
      expect(prompt.length).toBeLessThanOrEqual(FLUX_PROMPT_MAX);
      // Le titre exact survit toujours à l'assemblage.
      if (format !== 'logo-canvas' && format !== undefined) expect(prompt).toContain('exact headline text');
    }
  });

  it('brief Groq maximal assemblé avec format et clauses : borné aussi', () => {
    const input = { ...base, prompt: 'flyer pour la formation en Muse ai', format: 'flyer-a5' as const };
    const prompt = assembleFluxPrompt(['détail visuel '.repeat(85).trim(), formatBrief(input), ...designBriefClauseList(input)]);
    expect(prompt.length).toBeLessThanOrEqual(FLUX_PROMPT_MAX);
    expect(prompt).toContain('exact headline text "Formation en Muse ai"');
  });
});

describe('extractHeadline', () => {
  it('retire les mots de format et borne le titre', () => {
    expect(extractHeadline('flyer pour la formation en Muse ai')).toBe('Formation en Muse ai');
    expect(extractHeadline('affiche concert jazz à Conakry samedi soir')).toBe('Concert jazz à Conakry samedi soir');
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

describe('référentiel maître design', () => {
  it('détecte le secteur et adapte la direction artistique', () => {
    expect(detectSector('flyer restaurant gastronomique').sector).toBe('food');
    expect(detectSector('affiche tournoi de football').sector).toBe('sport');
    expect(detectSector('formation en Muse ai').sector).toBe('education');
    const brief = buildDesignBrief({ ...base, prompt: 'flyer pour un restaurant', format: 'flyer-a5' });
    expect(brief.artDirection).toContain('gastronomic');
    expect(brief.visualStyle).toContain('food photography');
  });

  it('zones de mise en page, palette HEX limitée, support et infos manquantes', () => {
    const brief = buildDesignBrief({ ...base, prompt: 'flyer pour la formation en Muse ai', format: 'flyer-a5', palette: ['#0f6b5c', '#f2b705', '#14281d', '#f6fbf4'] });
    expect(brief.zones.join(' ')).toContain('headline zone');
    expect(brief.zones.join(' ')).toContain('main visual zone');
    expect(brief.palette).toHaveLength(3);
    expect(brief.support).toContain('A5');
    expect(brief.missingInfo).toContain('date and time not provided');
    expect(brief.missingInfo).toContain('contact not provided');
    const prompt = enrichImagePromptLocally({ ...base, prompt: 'flyer pour la formation en Muse ai', format: 'flyer-a5' });
    expect(prompt).toContain('layout zones top to bottom');
    expect(prompt).toContain('HEX colours maximum');
    expect(prompt).toContain('never deform a logo');
    expect(prompt).not.toContain('624');
  });

  it('auto-évaluation du brief /100, sans défaut critique sur un brief complet', () => {
    const brief = buildDesignBrief({ ...base, prompt: 'flyer concert samedi 20h, entrée 50000 GNF', format: 'poster-a3' });
    const quality = evaluateBriefQuality(brief);
    expect(quality.score).toBeGreaterThanOrEqual(90);
    expect(quality.criticalDefects).toEqual([]);
    expect(quality.breakdown.briefRespect).toBe(20);
  });
});
