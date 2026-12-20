import type { ImageGenerationInput } from '../../shared/ai-schemas';

// Enrichissement du prompt image avant FLUX : une description courte de
// l'utilisateur (« flyer pour la formation en Muse ai ») donne une
// illustration générique si on l'envoie telle quelle. On la transforme en
// brief de design adapté au FORMAT demandé : un flyer est une vraie affiche
// (titre lisible, hiérarchie, zone d'information), un logo un symbole simple,
// un post un visuel réseaux sociaux avec accroche. Via Groq quand il est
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

const FORMAT_WORDS =
  /^(un|une|le|la|les|des|de|du|pour|avec|flyer|affiche|poster|post|story|logo|carte de visite|couverture|présentation|presentation|design|visuel|image)\b[\s:]*/i;

/**
 * Titre court repris de la demande : on retire les mots de format
 * (« flyer pour la formation en Muse ai » → « Formation en Muse ai »).
 * FLUX schnell rend mal les longs textes : titre court, grosses lettres,
 * jamais de paragraphe.
 */
export function extractHeadline(prompt: string): string {
  let text = prompt.trim().replace(/\s+/g, ' ');
  for (let i = 0; i < 4 && FORMAT_WORDS.test(text); i++) {
    text = text.replace(FORMAT_WORDS, '').trim();
  }
  const words = text.split(' ').filter(Boolean).slice(0, 6);
  const headline = words.join(' ').slice(0, 48).trim();
  if (!headline) return '';
  return headline.charAt(0).toUpperCase() + headline.slice(1);
}

/** L'utilisateur demande-t-il explicitement du texte dans l'image ? */
export function wantsText(prompt: string): boolean {
  return /\b(texte|titre|slogan|affiche avec|écrit|ecrit|lettrage|typographie|text|title|headline|words?)\b/i.test(
    prompt,
  );
}

/**
 * Clause de composition imposée par le format, ajoutée au brief local comme
 * au brief Groq : c'est elle qui fait qu'un flyer ressemble à un flyer.
 */
export function formatBrief(input: ImageGenerationInput): string {
  const headline = extractHeadline(input.prompt);
  const title = headline
    ? `with the exact headline text "${headline}" in very large bold readable letters, spelled exactly as written, no other words, no paragraph text`
    : 'with one short headline in very large bold readable letters, no paragraph text';
  switch (input.format) {
    case 'flyer-a5':
    case 'poster-a3':
      return (
        `a real printed ${input.format === 'flyer-a5' ? 'flyer' : 'poster'} design, editorial layout with clear margins, ` +
        `strong visual hierarchy: ${title} at the top, one striking central visual directly about the subject, ` +
        'a clean information band at the bottom, professional graphic design, not a generic abstract illustration, not a plain photograph'
      );
    case 'post-square':
    case 'story':
    case 'facebook-cover':
      return (
        `a social media design that stops the scroll, bold central visual directly about the subject, ` +
        `${title}, generous margins, professional graphic design, not a generic abstract illustration`
      );
    case 'slide':
      return (
        `a clean presentation slide design, ${title}, one supporting visual about the subject, ` +
        'lots of breathing room, professional editorial layout'
      );
    case 'business-card':
      return (
        `an elegant business card design, ${title}, minimal layout with clear margins, ` +
        'professional print design, no paragraph text'
      );
    case 'logo-canvas':
      return (
        'a simple memorable logo symbol, flat vector style, centred on a plain solid background, ' +
        'no text, no letters, no watermark, no mockup, no photograph'
      );
    default:
      return wantsText(input.prompt)
        ? `leave clean empty space for a title, or ${title}`
        : 'no text, no letters, no watermark, no logo';
  }
}

/**
 * Brief visuel local, sans appel réseau : sujet d'origine + composition du
 * format demandé + style, palette, lumière et qualité.
 */
export function enrichImagePromptLocally(input: ImageGenerationInput): string {
  const parts = [
    input.prompt.trim(),
    formatBrief(input),
    input.style !== 'auto' ? STYLE_BRIEFS[input.style] : 'rich detailed scene, clear focal subject',
    ASPECT_BRIEFS[input.aspect] ?? ASPECT_BRIEFS.square,
    `dominant colours ${input.palette.join(' ')}`,
    'warm natural light, soft shadows, rich textures, professional design quality, sharp focus, high detail',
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
