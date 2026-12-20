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
  // Le titre s'arrête à la première virgule : les détails (« poulet braisé,
  // ouvert tous les jours, contact… ») vont dans la zone d'information,
  // pas dans l'accroche rendue en grosses lettres.
  let text = prompt.trim().replace(/\s+/g, ' ').split(/[,;]/)[0];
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
  /** Secteur détecté et direction artistique adaptée (référentiel maître). */
  sector: string;
  artDirection: string;
  /** Zones de mise en page, de haut en bas. */
  zones: string[];
  /** Style visuel : photo ou illustration, cadrage, lumière, texture. */
  visualStyle: string;
  /** Contraintes du support : format, marges de sécurité, RVB/CMJN. */
  support: string;
  /** Informations critiques manquantes, distinguées des faits confirmés. */
  missingInfo: string[];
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


/**
 * Référentiel maître (demande de Sory, 2026-12-20) : l'IA agit comme un
 * studio de création — direction artistique, graphisme senior, typographie,
 * couleurs, branding, marketing, copywriting, photo, composition, prépresse
 * et contrôle qualité — jamais comme un simple générateur d'images.
 * Principes non négociables appliqués ici : comprendre avant produire,
 * respecter les informations, ne jamais inventer adresse/numéro/prix/date/
 * horaire/promo, ne jamais déformer un logo, respecter la charte fournie,
 * lisibilité avant décoration, aucune surcharge, pas toujours les mêmes
 * modèles, adapter au secteur, vérifier les textes, respecter le support,
 * ne jamais annoncer une vérification non faite, distinguer confirmé et
 * manquant, ne pas livrer avec un défaut majeur connu.
 * Document complet : docs/referentiel-design.md.
 */
const SECTORS: { match: RegExp; sector: string; direction: string; visual: string }[] = [
  { match: /\b(luxe|premium|bijou|joaillerie|parfum|hôtel|hotel)\b/i, sector: 'luxury', direction: 'luxury premium art direction: deep tones, gold accents, refined serif headline, lots of negative space, never flashy', visual: 'elegant product photography, soft directional light, shallow depth of field, fine texture' },
  { match: /\b(restaurant|cuisine|gastronomie|traiteur|boulangerie|pâtisserie|patisserie|café|cafe|menu|plat)\b/i, sector: 'food', direction: 'gastronomic art direction: warm appetising colours, generous close-up of the dish, clean menu-like hierarchy', visual: 'appetising food photography, warm side light, steam and texture, shallow depth of field' },
  { match: /\b(mariage|anniversaire|baptême|bapteme|fiançailles|fiancailles|gala|soirée|soiree|concert|festival|événement|evenement)\b/i, sector: 'event', direction: 'event art direction: festive but elegant, one emotional focal image, date and place zone kept clean', visual: 'celebration photography, golden ambient light, joyful people, depth and bokeh' },
  { match: /\b(formation|cours|école|ecole|université|universite|atelier|apprendre|éducation|education)\b/i, sector: 'education', direction: 'educational art direction: confident and motivating, clear benefit headline, trustworthy colours, structured grid', visual: 'bright photography of learners or mentor, natural window light, authentic smiles' },
  { match: /\b(tech|technologie|informatique|logiciel|application|startup|digital|ia|intelligence artificielle|muse)\b/i, sector: 'technology', direction: 'technology art direction: modern, precise grid, one strong accent colour, futuristic but readable, no cliché glowing brain', visual: 'clean modern illustration or photography of people using technology, crisp light, subtle depth' },
  { match: /\b(sport|football|fitness|gym|tournoi|match|athlète|athlete)\b/i, sector: 'sport', direction: 'sport art direction: dynamic diagonal composition, bold condensed headline, high energy contrast', visual: 'action sports photography, dramatic light, motion frozen sharply' },
  { match: /\b(santé|sante|médical|medical|pharmacie|clinique|docteur|dentaire)\b/i, sector: 'health', direction: 'medical art direction: calm, clean, trustworthy blues and greens, maximum legibility, no decoration over information', visual: 'clean bright photography, soft even light, reassuring expressions' },
  { match: /\b(mode|beauté|beaute|salon|coiffure|cosmétique|cosmetique|boutique|vêtement|vetement)\b/i, sector: 'fashion-beauty', direction: 'fashion and beauty art direction: editorial, model or product as hero, refined typography, breathing room', visual: 'editorial fashion photography, soft studio light, elegant pose, rich fabric texture' },
  { match: /\b(immobilier|maison|appartement|terrain|location|villa)\b/i, sector: 'real-estate', direction: 'real-estate art direction: bright trustworthy layout, property as hero, price and contact zone clean if provided', visual: 'architectural photography, daylight, straight lines, inviting interior depth' },
  { match: /\b(voyage|tourisme|hôtel|hotel|plage|destination|tour)\b/i, sector: 'tourism', direction: 'tourism art direction: dreamy destination hero image, warm light, headline like a postcard, minimal text', visual: 'travel photography, golden hour, vivid natural colours, depth to the horizon' },
  { match: /\b(voiture|automobile|garage|moto|transport)\b/i, sector: 'automotive', direction: 'automotive art direction: powerful low angle, dark premium background, sharp reflections, bold headline', visual: 'automotive photography, dramatic rim light, glossy reflections' },
  { match: /\b(culture|musique|art|théâtre|theatre|exposition|livre|cinéma|cinema)\b/i, sector: 'culture', direction: 'cultural art direction: expressive, artistic composition, strong typographic poster tradition, one striking image', visual: 'expressive illustration or photography, theatrical light, rich texture' },
  { match: /\b(entreprise|business|corporate|bureau|service|agence|consulting)\b/i, sector: 'corporate', direction: 'corporate art direction: serious, credible, structured grid, restrained colours, clear value proposition', visual: 'professional photography of people at work, clean office light, confident posture' },
  { match: /\b(promo|promotion|solde|vente|réduction|reduction|offre|boutique|magasin)\b/i, sector: 'retail', direction: 'commercial art direction: offer understood in two seconds, product hero, price zone only if a price was provided', visual: 'bright product photography, clean background, vivid but limited colours' },
];

export function detectSector(prompt: string): { sector: string; direction: string; visual: string } {
  const found = SECTORS.find((s) => s.match.test(prompt));
  return found
    ? { sector: found.sector, direction: found.direction, visual: found.visual }
    : {
        sector: 'general',
        direction: 'warm professional art direction adapted to a local Guinean audience, clear hierarchy, one focal image, no generic template look',
        visual: 'authentic photography directly about the subject, warm natural light, clear focal point',
      };
}

function layoutZones(format: ImageGenerationInput['format'], hasFacts: boolean): string[] {
  if (format === 'logo-canvas') return ['identity zone only: one centred symbol, clear space around it'];
  const zones = ['identity zone at the top, discreet', 'headline zone, largest type', 'main visual zone, one hero image'];
  if (hasFacts) zones.push('information zone with provided details only', 'contact and action zone at the bottom');
  else zones.push('clean information zone left empty for details to be added in the Studio');
  return zones;
}

function supportBrief(format: ImageGenerationInput['format']): string {
  switch (format) {
    case 'flyer-a5':
      return 'A5 print flyer, portrait, safe margins, bleed-aware edges, RGB preview, CMYK-ready contrast, no important element near the trim';
    case 'poster-a3':
      return 'A3 poster readable from several metres, portrait, safe margins, bleed-aware edges, very large headline';
    case 'business-card':
      return 'business card, small format, minimum readable type, safe margins, nothing near the trim';
    case 'story':
      return 'vertical 9:16 story, safe zones top and bottom for interface elements, RGB screen colours';
    case 'post-square':
      return 'square social post, RGB screen colours, message readable as a thumbnail';
    case 'facebook-cover':
      return 'wide cover banner, central safe area, RGB screen colours';
    case 'slide':
      return '16:9 presentation slide, readable from the back of a room, RGB screen colours';
    default:
      return 'digital-first design, RGB colours, safe margins, readable at thumbnail size';
  }
}

function missingInformation(prompt: string, format: ImageGenerationInput['format'], facts: string[]): string[] {
  if (format === 'logo-canvas') return [];
  const missing: string[] = [];
  const joined = facts.join(' ');
  if (!/\d{1,2}[/.-]\d{1,2}|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|samedi|dimanche|lundi|mardi|mercredi|jeudi|vendredi|\d{1,2}\s*h/i.test(joined)) missing.push('date and time not provided');
  if (!/lieu|adresse/i.test(prompt)) missing.push('place not provided');
  if (!/(?:\+?\d[\s.-]?){8,}\d/.test(prompt)) missing.push('contact not provided');
  return missing;
}

/**
 * Auto-évaluation interne du BRIEF (grille du référentiel, /100) avant envoi
 * à FLUX. Elle note la préparation, pas l'image produite : ne jamais
 * l'afficher à l'utilisateur comme une note de l'image.
 */
export function evaluateBriefQuality(brief: DesignBrief): { score: number; breakdown: Record<string, number>; criticalDefects: string[] } {
  const criticalDefects: string[] = [];
  if (!brief.headline) criticalDefects.push('no headline extracted');
  if (brief.headline.length > 48) criticalDefects.push('headline too long to render legibly');
  if (brief.palette.length > 3) criticalDefects.push('palette not limited');
  const breakdown = {
    briefRespect: brief.headline ? 20 : 8,
    messageEfficiency: brief.objective && brief.audience ? 15 : 8,
    hierarchyLegibility: brief.hierarchy.length >= 2 ? 15 : 9,
    composition: brief.zones.length >= 3 ? 15 : 9,
    visualIdentity: brief.palette.length >= 2 ? 10 : 5,
    imageQuality: brief.visualStyle ? 10 : 5,
    technicalQuality: brief.support ? 10 : 5,
    accessibility: brief.accessibility.includes('4.5:1') ? 5 : 2,
  };
  return { score: Object.values(breakdown).reduce((a, b) => a + b, 0), breakdown, criticalDefects };
}

export function buildDesignBrief(input: ImageGenerationInput): DesignBrief {
  const headline = extractHeadline(input.prompt);
  const providedFacts = extractProvidedFacts(input.prompt);
  const isLogo = input.format === 'logo-canvas';
  const sector = detectSector(input.prompt);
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
    sector: sector.sector,
    artDirection: sector.direction,
    zones: layoutZones(input.format, providedFacts.length > 0),
    visualStyle: `${sector.visual}, visual leaves clean space for the headline, never depend on the generator for long perfectly spelled text`,
    support: supportBrief(input.format),
    missingInfo: missingInformation(input.prompt, input.format, providedFacts),
  };
}

/**
 * Borne sûre du prompt FLUX. Cloudflare Workers AI refuse tout prompt de
 * plus de 2048 caractères pour flux-1-schnell (HTTP 400, repli démo vu en
 * production le 2026-12-20 quand le brief référentiel complet atteignait
 * ~2500 caractères en local et ~3400 via Groq). Le référentiel complet
 * reste côté raisonnement (brief structuré, rôle Groq, docs) ; seul son
 * essentiel concis part vers FLUX, borné à 1900 pour laisser la place au
 * suffixe de variante.
 */
export const FLUX_PROMPT_MAX = 1900;

/**
 * Clauses concises du brief structuré imposées au prompt FLUX : secteur et
 * direction artistique, zones, palette HEX limitée, hiérarchie, exactitude.
 * Volontairement courtes pour rester sous FLUX_PROMPT_MAX.
 */
export function designBriefClauseList(input: ImageGenerationInput): string[] {
  const brief = buildDesignBrief(input);
  return [
    `sector ${brief.sector}: ${brief.artDirection}`,
    `layout zones top to bottom: ${brief.zones.join(' > ')}`,
    brief.accuracy,
    `limited palette of ${brief.palette.length} HEX colours maximum, dominant first: ${brief.palette.join(' ')}`,
    `visual: ${brief.visualStyle}`,
    'maximum two typefaces, grid layout, regular margins, generous white space, one focal point, text contrast at least 4.5:1, large legible letters',
    `objective: ${brief.objective}`,
    `support: ${brief.support}`,
    'quality control: headline spelled exactly, exact information, no overlap, no gibberish letters, no fake small text, no watermark, never deform a logo',
  ];
}

export function designBriefClauses(input: ImageGenerationInput): string {
  return designBriefClauseList(input).join(', ');
}

/**
 * Assemble le prompt FLUX final par priorité décroissante sans jamais
 * dépasser FLUX_PROMPT_MAX : les premières parties (sujet ou brief Groq,
 * composition du format avec titre exact et faits fournis) sont toujours
 * gardées, les clauses suivantes seulement si elles tiennent.
 */
export function assembleFluxPrompt(parts: string[]): string {
  const clean = parts.map((p) => p.trim()).filter(Boolean);
  let out = '';
  for (const [index, part] of clean.entries()) {
    const candidate = out ? `${out}, ${part}` : part;
    if (candidate.length <= FLUX_PROMPT_MAX) {
      out = candidate;
    } else if (index < 2) {
      // Sujet + format (titre exact, faits) : tronquer proprement à la
      // dernière virgule avant la borne plutôt que perdre le titre.
      const room = FLUX_PROMPT_MAX - (out ? out.length + 2 : 0);
      if (room > 80) {
        const cut = part.slice(0, room);
        const lastComma = cut.lastIndexOf(',');
        out = out ? `${out}, ${cut.slice(0, lastComma > 40 ? lastComma : room).trim()}` : cut.trim();
      }
    }
    // Parties optionnelles qui ne tiennent pas : écartées, jamais tronquées
    // au milieu d'une clause.
  }
  return out.slice(0, FLUX_PROMPT_MAX);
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
  return assembleFluxPrompt([
    input.prompt.trim(),
    formatBrief(input),
    ...designBriefClauseList(input),
    input.style !== 'auto' ? STYLE_BRIEFS[input.style] : 'rich detailed scene, clear focal subject',
    ASPECT_BRIEFS[input.aspect] ?? ASPECT_BRIEFS.square,
    'warm natural light, soft shadows, rich textures, professional design quality, sharp focus, high detail',
  ]);
}

/** Valide un prompt enrichi renvoyé par un modèle : borné, sans saut de ligne parasite. */
export function sanitizeEnrichedPrompt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length < 40 || clean.length > 1200) return null;
  return clean;
}
