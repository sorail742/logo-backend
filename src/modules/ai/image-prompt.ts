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
 * Brief de design structuré, construit AVANT l'image selon la méthode
 * professionnelle (demande de Sory, 2026-12-20) : compréhension du brief,
 * stratégie et accroche, hiérarchie du texte, format, direction artistique
 * (palette 2-3 couleurs, 2 typographies max), composition (grille, marges,
 * white space, point focal), lisibilité (contraste 4.5:1), exactitude
 * (jamais de date/lieu/prix/contact inventé) et contrôle qualité. C'est ce
 * brief, pas la description brute, qui part vers FLUX.
 */
export interface DesignBrief {
  headline: string;
  objective: string;
  audience: string;
  tone: string;
  /** Hiérarchie du texte, du plus grand au plus petit. */
  hierarchy: string[];
  /** 2 à 3 couleurs maximum, dans l'ordre de dominance. */
  palette: string[];
  typography: string;
  composition: string;
  accessibility: string;
  /** Faits réellement fournis par l'utilisateur (date, lieu, prix, contact, CTA). */
  providedFacts: string[];
  /** Garde-fou exactitude : ce qu'il ne faut surtout pas inventer. */
  accuracy: string;
}

const FACT_PATTERNS: RegExp[] = [
  // Dates et heures explicites
  /\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b/g,
  /\b\d{1,2}\s*(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\b/gi,
  /\b(samedi|dimanche|lundi|mardi|mercredi|jeudi|vendredi)\b[^,.;]*/gi,
  /\b\d{1,2}\s*h(\s*\d{2})?\b/g,
  // Prix et montants
  /\b\d[\d\s.]*\s*(gnf|fg|francs?|€|eur|dollars?|\$|%)\b/gi,
  // Téléphones
  /(?:\+?\d[\s.-]?){8,}\d/g,
  // Lieux annoncés (« à Conakry », « lieu : … »)
  /\b(?:lieu|adresse)\s*:\s*[^,.;]+/gi,
  // Appels à l'action fournis
  /\b(inscrivez-vous|inscription|réservez|reservez|contactez|appelez|visitez|achetez|commandez)\b[^,.;]*/gi,
];

/** Faits exacts présents dans la demande ; tout le reste ne doit pas être inventé. */
export function extractProvidedFacts(prompt: string): string[] {
  const facts: string[] = [];
  for (const pattern of FACT_PATTERNS) {
    for (const match of prompt.matchAll(pattern)) {
      const fact = match[0].trim().replace(/\s+/g, ' ');
      if (fact && !facts.some((f) => f.toLowerCase() === fact.toLowerCase())) facts.push(fact);
    }
  }
  return facts.slice(0, 6);
}

function inferObjective(prompt: string): string {
  if (/\b(formation|cours|atelier|apprendre|école|ecole)\b/i.test(prompt)) return 'fill seats for a training, make people want to enrol';
  if (/\b(concert|soirée|soiree|fête|fete|mariage|anniversaire|événement|evenement)\b/i.test(prompt)) return 'make people come to the event';
  if (/\b(promo|promotion|solde|vente|réduction|reduction|offre)\b/i.test(prompt)) return 'sell, with the offer understood in two seconds';
  if (/\b(restaurant|boutique|salon|service|entreprise|startup)\b/i.test(prompt)) return 'make the business known and trusted';
  return 'get the main message understood in two seconds and remembered';
}

function inferAudience(prompt: string): string {
  if (/\b(enfants?|kids?|école|ecole)\b/i.test(prompt)) return 'children and their parents, joyful and simple';
  if (/\b(jeunes?|étudiants?|etudiants?|mode|street)\b/i.test(prompt)) return 'young people, dynamic and bold';
  if (/\b(mariage|élégant|elegant|luxe|premium)\b/i.test(prompt)) return 'an elegant audience, refined and calm';
  if (/\b(entreprise|business|corporate|professionnel)\b/i.test(prompt)) return 'professionals, serious and credible';
  return 'a general local audience in Guinea, warm and clear';
}

function inferTone(prompt: string): string {
  if (/\b(mariage|élégant|elegant|luxe|doré|dore)\b/i.test(prompt)) return 'elegant, refined, festive';
  if (/\b(concert|fête|fete|soirée|soiree|promo|solde)\b/i.test(prompt)) return 'energetic, joyful, eye-catching';
  if (/\b(formation|cours|école|ecole|entreprise|business)\b/i.test(prompt)) return 'professional, confident, motivating';
  return 'warm, clear, professional';
}

export function buildDesignBrief(input: ImageGenerationInput): DesignBrief {
  const headline = extractHeadline(input.prompt);
  const providedFacts = extractProvidedFacts(input.prompt);
  const isLogo = input.format === 'logo-canvas';
  return {
    headline,
    objective: inferObjective(input.prompt),
    audience: inferAudience(input.prompt),
    tone: inferTone(input.prompt),
    hierarchy: isLogo
      ? ['one memorable symbol only, no text']
      : [
          'headline, by far the largest element, readable from far away',
          'one short supporting line or visual focal point',
          ...(providedFacts.length ? ['provided details only, small and clean at the bottom'] : []),
        ],
    // Direction artistique : 2-3 couleurs maximum, jamais un arc-en-ciel.
    palette: [...new Set(input.palette.map((c) => c.toLowerCase()))].slice(0, 3),
    typography: 'maximum two typefaces: one expressive bold display font for the headline, one clean sans-serif for anything else',
    composition:
      'grid layout with regular margins, generous white space, one clear focal point, reading path top to bottom, nothing touching the edges',
    accessibility:
      'text contrast at least 4.5:1 against its background, never small text over a busy photo, large legible letters',
    providedFacts,
    accuracy: providedFacts.length
      ? `only these provided details may appear, spelled exactly: ${providedFacts.map((f) => `"${f}"`).join(', ')}; invent no other date, place, price or contact`
      : 'invent no date, place, price, phone number, website or contact detail: none was provided, so leave that space clean',
  };
}

/** Clauses du brief structuré imposées au prompt FLUX, quel que soit le format. */
export function designBriefClauses(input: ImageGenerationInput): string {
  const brief = buildDesignBrief(input);
  return [
    `marketing objective: ${brief.objective}`,
    `audience: ${brief.audience}`,
    `tone: ${brief.tone}`,
    `text hierarchy: ${brief.hierarchy.join(' > ')}`,
    `limited palette of ${brief.palette.length} colours maximum: ${brief.palette.join(' ')}`,
    brief.typography,
    brief.composition,
    brief.accessibility,
    brief.accuracy,
    'quality control: headline spelled exactly, coherent colours, quick-read test passed, no gibberish letters, no fake small text, no watermark',
  ].join(', ');
}

/**
 * Clause de composition imposée par le format, ajoutée au brief local comme
 * au brief Groq : c'est elle qui fait qu'un flyer ressemble à un flyer.
 */
export function formatBrief(input: ImageGenerationInput): string {
  const headline = extractHeadline(input.prompt);
  const facts = extractProvidedFacts(input.prompt);
  const infoBand = facts.length
    ? `a clean information band at the bottom showing only these exact provided details: ${facts.map((f) => `"${f}"`).join(', ')}`
    : 'a clean empty information band at the bottom with no invented date, place, price or contact text';
  const title = headline
    ? `with the exact headline text "${headline}" in very large bold readable letters, spelled exactly as written, no other words, no paragraph text`
    : 'with one short headline in very large bold readable letters, no paragraph text';
  switch (input.format) {
    case 'flyer-a5':
    case 'poster-a3':
      return (
        `a real printed ${input.format === 'flyer-a5' ? 'flyer' : 'poster'} design, editorial layout with clear margins, ` +
        `strong visual hierarchy: ${title} at the top, one striking central visual directly about the subject, ` +
        `${infoBand}, professional graphic design, not a generic abstract illustration, not a plain photograph`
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
    designBriefClauses(input),
    input.style !== 'auto' ? STYLE_BRIEFS[input.style] : 'rich detailed scene, clear focal subject',
    ASPECT_BRIEFS[input.aspect] ?? ASPECT_BRIEFS.square,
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
