import type { ImageGenerationInput } from '../../shared/ai-schemas';

// Enrichissement du prompt image avant FLUX : une description courte de
// l'utilisateur (« Story pour une boutique de mode ») donne un visuel pauvre
// si on l'envoie telle quelle. On la transforme en brief visuel détaillé
// (sujet, composition, lumière, matière, palette) — via Groq quand il est
// configuré (voir groq.provider), sinon par cet enrichissement local
// déterministe. La description reste une donnée, jamais une instruction.

const STYLE_BRIEFS: Record<string, string> = {
  abstract: 'abstract shapes, layered translucent forms, contemporary poster art',
  gradient: 'smooth colour gradient, soft glowing transitions, minimal composition',
  geometric: 'bold geometric shapes, clean flat design, strong grid composition',
  waves: 'flowing organic waves, layered curves, sense of movement',
  wax: 'African wax print textile patterns, vibrant motifs, rich fabric texture',
  bogolan: 'Bogolan mudcloth patterns, earthy tones, handcrafted Malian textile motifs',
  confetti: 'festive confetti and ribbons in the air, joyful celebration mood',
};

const ASPECT_BRIEFS: Record<string, string> = {
  square: 'square composition, subject centred with breathing room around it',
  portrait: 'vertical portrait composition, subject filling the frame top to bottom',
  landscape: 'wide landscape composition, subject placed with depth and horizon',
};

/** L'utilisateur demande-t-il explicitement du texte dans l'image ? */
export function wantsText(prompt: string): boolean {
  return /\b(texte|titre|slogan|affiche avec|écrit|ecrit|lettrage|typographie|text|title|headline|words?)\b/i.test(
    prompt,
  );
}

/**
 * Brief visuel local, sans appel réseau : sujet d'origine + style, palette,
 * composition selon le format, lumière et qualité, et « sans texte » sauf
 * demande contraire (FLUX rend le texte illisible, mieux vaut l'ajouter
 * ensuite dans le Studio).
 */
export function enrichImagePromptLocally(input: ImageGenerationInput): string {
  const parts = [
    input.prompt.trim(),
    input.style !== 'auto' ? STYLE_BRIEFS[input.style] : 'rich detailed scene, clear focal subject',
    ASPECT_BRIEFS[input.aspect] ?? ASPECT_BRIEFS.square,
    `dominant colours ${input.palette.join(' ')}`,
    'warm natural light, soft shadows, rich textures, professional advertising photography quality, sharp focus, high detail',
    wantsText(input.prompt)
      ? 'leave clean empty space for a title to be added later'
      : 'no text, no letters, no watermark, no logo',
  ];
  return parts.filter(Boolean).join(', ');
}

/** Valide un prompt enrichi renvoyé par un modèle : borné, sans saut de ligne parasite. */
export function sanitizeEnrichedPrompt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length < 40 || clean.length > 1200) return null;
  return clean;
}
