import { z } from 'zod';
import { HEX_COLOR } from './color';
import { isLibraryFont } from './fonts';
import { ADJUST_RANGES } from './photo';

// Document du Studio de création (même contrat que le front, src/lib/studio/types.ts) : pages,
// éléments positionnés en px dans le repère de la page, rotation autour du centre.

export const MAX_PAGES = 30;
export const MAX_ELEMENTS_PER_PAGE = 300;
/** Taille d'une image intégrée (data URL), réduite par l'éditeur à l'import. */
export const MAX_IMAGE_BYTES = 4_000_000;
/** Taille d'un SVG intégré (logo, cachet, illustration). */
export const MAX_SVG_BYTES = 500_000;
/** Pistes audio du document (voix off, musique, sons), incluses sans mur payant. */
export const MAX_AUDIO_TRACKS = 6;
/** Taille d'une piste audio intégrée (data URL), bornée des deux côtés. */
export const MAX_AUDIO_BYTES = 3_000_000;
/** Clips vidéo du document, inclus sans mur payant. */
export const MAX_VIDEO_CLIPS = 4;
/** Taille d'un clip vidéo intégré (data URL), bornée des deux côtés. */
export const MAX_VIDEO_BYTES = 6_000_000;
/** Taille maximale d'un document sérialisé. */
export const MAX_DOC_BYTES = 14_000_000;

const color = z.string().regex(HEX_COLOR, 'Couleur attendue au format #rrggbb');
const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const coord = num(-100_000, 100_000);
const size = num(0.1, 100_000);

const stop = z.object({ offset: num(0, 1), color });
export const paintSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('solid'), color }),
  z.object({
    type: z.literal('linear'),
    angle: num(-360, 360),
    stops: z.array(stop).min(2).max(8),
  }),
  z.object({ type: z.literal('radial'), stops: z.array(stop).min(2).max(8) }),
]);
export type Paint = z.infer<typeof paintSchema>;

const strokeSchema = z.object({
  color,
  width: num(0, 1000),
  dash: z.enum(['solid', 'dashed', 'dotted']).optional(),
});
export type Stroke = z.infer<typeof strokeSchema>;

const shadowSchema = z.object({
  x: num(-2000, 2000),
  y: num(-2000, 2000),
  blur: num(0, 1000),
  color,
  opacity: num(0, 1),
});
export type Shadow = z.infer<typeof shadowSchema>;

/** Modes de fusion des calques (mix-blend-mode CSS, rendus aussi par resvg). */
export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;

/** Animation d'entrée de l'élément (présentation/aperçu ; métadonnée à l'export). */
export const ANIMATION_KINDS = ['fade', 'rise', 'zoom', 'spin', 'pulse', 'float'] as const;
const animationSchema = z.object({
  kind: z.enum(ANIMATION_KINDS),
  durationMs: num(50, 10_000).optional(),
});
export type ElementAnimation = z.infer<typeof animationSchema>;

/**
 * Lien cliquable de l'élément : http(s) seulement, ou « wa.me/… » collé sans
 * schéma (normalisé en https). Jamais d'identifiants dans l'URL, jamais un
 * autre schéma (javascript:, data:…) — le lien finit en annotation PDF et en
 * <a> SVG exportés.
 */
const linkSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .transform((value) => (/^wa\.me\//i.test(value) ? `https://${value}` : value))
  .refine((value) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  }, 'Lien attendu en http(s) ou wa.me')
  // Forme canonique stockée (schéma et hôte en minuscules, comme le front) :
  // « HTTPS://WA.ME/… » relu est exactement le lien exporté.
  .transform((value) => new URL(value).href);

const base = {
  id: z.string().regex(/^[\w-]{1,40}$/),
  // Groupe d'appartenance de l'élément (Studio : grouper / dégrouper). Optionnel :
  // les éléments non groupés n'en ont pas. Le front génère un identifiant de 12
  // caractères alphanumériques, d'où la même contrainte de forme que `id`.
  groupId: z.string().regex(/^[\w-]{1,40}$/).optional(),
  name: z.string().max(120).optional(),
  role: z
    .enum(['background', 'title', 'subtitle', 'body', 'logo', 'cta', 'photo', 'decor', 'info'])
    .optional(),
  x: coord,
  y: coord,
  width: size,
  height: size,
  rotation: num(-3600, 3600),
  opacity: num(0, 1),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  shadow: shadowSchema.nullable().optional(),
  blend: z.enum(BLEND_MODES).optional(),
  animation: animationSchema.optional(),
  link: linkSchema.optional(),
};

const textSchema = z.object({
  ...base,
  type: z.literal('text'),
  text: z.string().max(5000),
  fontId: z.string().refine(isLibraryFont, 'Police absente de la bibliothèque'),
  fontWeight: num(100, 1000),
  fontSize: num(1, 5000),
  letterSpacing: num(-0.5, 2),
  lineHeight: num(0.5, 4),
  align: z.enum(['left', 'center', 'right']),
  uppercase: z.boolean(),
  fill: paintSchema,
  stroke: strokeSchema.nullable().optional(),
  curve: num(-100, 100).optional(),
  highlight: z
    .object({ color, padding: num(0, 1000), radius: num(0, 1000) })
    .nullable()
    .optional(),
  // Effet de texte écho / néon / levé, inclus comme chez Canva, borné.
  effect: z
    .object({
      kind: z.enum(['echo', 'neon', 'lift']),
      color,
      offset: num(0, 1000),
      blur: num(0, 1000),
      opacity: num(0, 1),
    })
    .nullable()
    .optional(),
  listMarker: z
    .enum(['bullet', 'dash', 'check', 'star', 'heart', 'arrow', 'number'])
    .nullable()
    .optional(),
  verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
  lines: z.array(z.string().max(5000)).max(500).optional(),
});

const shapeSchema = z.object({
  ...base,
  type: z.literal('shape'),
  shape: z.enum([
    'rect',
    'ellipse',
    'triangle',
    'polygon',
    'star',
    'line',
    'arrow',
    'blob',
    'arch',
  ]),
  fill: paintSchema,
  stroke: strokeSchema.nullable().optional(),
  radius: num(0, 100_000).optional(),
  sides: z.number().int().min(3).max(24).optional(),
  innerRatio: num(0.1, 0.95).optional(),
  seed: z.number().int().min(0).max(1_000_000).optional(),
});

const iconNode = z
  .array(
    z.tuple([
      z.enum(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']),
      z.record(z.string(), z.string().max(4000)),
    ]),
  )
  .max(40);

const iconSchema = z.object({
  ...base,
  type: z.literal('icon'),
  iconId: z.string().max(80),
  node: iconNode,
  color,
  strokeWidth: num(0.1, 12),
});

const IMAGE_DATA_URL = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

const curve = z.array(z.object({ x: num(0, 1), y: num(0, 1) })).max(16);
/** Réglages de retouche (src/render/photo.ts) : chaque valeur dans sa plage. */
const adjustSchema = z.object({
  ...(Object.fromEntries(
    Object.entries(ADJUST_RANGES).map(([key, [min, max]]) => [key, num(min, max).optional()]),
  ) as Record<keyof typeof ADJUST_RANGES, z.ZodOptional<z.ZodNumber>>),
  tone: z.enum(['color', 'mono', 'sepia', 'duotone']).optional(),
  duotone: z.tuple([color, color]).optional(),
  invert: z.boolean().optional(),
  curves: z
    .object({
      rgb: curve.optional(),
      r: curve.optional(),
      g: curve.optional(),
      b: curve.optional(),
    })
    .optional(),
});
export type ImageAdjust = z.infer<typeof adjustSchema>;

const cropSchema = z
  .object({ x: num(0, 1), y: num(0, 1), width: num(0.01, 1), height: num(0.01, 1) })
  .refine((c) => c.x + c.width <= 1.0001 && c.y + c.height <= 1.0001, 'Recadrage hors de l’image');
const imageSchema = z.object({
  ...base,
  type: z.literal('image'),
  src: z
    .string()
    .max(MAX_IMAGE_BYTES * 1.4)
    .regex(IMAGE_DATA_URL, 'Image attendue en PNG ou JPEG intégré'),
  naturalWidth: size,
  naturalHeight: size,
  fit: z.enum(['cover', 'contain']),
  focusX: num(0, 1).optional(),
  focusY: num(0, 1).optional(),
  mask: z.enum(['none', 'circle', 'rounded', 'arch', 'blob']),
  radius: num(0, 100_000).optional(),
  filters: z
    .object({
      brightness: num(0, 3),
      contrast: num(0, 3),
      saturation: num(0, 3),
      blur: num(0, 200),
    })
    .optional(),
  adjust: adjustSchema.optional(),
  crop: cropSchema.nullable().optional(),
  straighten: num(-45, 45).optional(),
  /** Masque de détourage (PNG en niveaux de gris, blanc = visible), aligné sur l'image entière. */
  cutout: z
    .string()
    .max(MAX_IMAGE_BYTES * 1.4)
    .regex(PNG_DATA_URL, 'Masque attendu en PNG intégré')
    .nullable()
    .optional(),
  outline: z
    .object({ color, width: num(0, 500) })
    .nullable()
    .optional(),
  glow: z
    .object({ color, size: num(0, 500), opacity: num(0, 1) })
    .nullable()
    .optional(),
  /** Texte alternatif (accessibilité) : rendu en aria-label dans le SVG exporté. */
  alt: z.string().max(300).optional(),
});

const VIDEO_DATA_URL = /^data:video\/(mp4|webm)(?:;codecs=[\w.,-]+)?;base64,[A-Za-z0-9+/=]+$/;

/**
 * Clip vidéo façon Canva, inclus : importé sur la page, lu dans le canevas et
 * en présentation, rognage, volume, silence et boucle bornés. L'affiche
 * capturée à l'import sert aux rendus image et PDF ; le fichier voyage dans
 * les exports ZIP, jamais intégré au SVG ou au PDF.
 */
const videoSchema = z.object({
    ...base,
    type: z.literal('video'),
    src: z
      .string()
      .max(MAX_VIDEO_BYTES * 1.4)
      .regex(VIDEO_DATA_URL, 'Vidéo attendue en MP4 ou WebM intégré'),
    poster: z
      .string()
      .max(800_000)
      .regex(IMAGE_DATA_URL, 'Affiche attendue en PNG ou JPEG intégré')
      .optional(),
    naturalWidth: size,
    naturalHeight: size,
    durationSec: num(0.1, 600),
    fit: z.enum(['cover', 'contain']),
    radius: num(0, 100_000).optional(),
    volume: num(0, 1),
    muted: z.boolean().optional(),
    loop: z.boolean().optional(),
    startSec: num(0, 600).optional(),
    endSec: num(0, 600).optional(),
  });

const svgSchema = z.object({
  ...base,
  type: z.literal('svg'),
  svg: z.string().max(MAX_SVG_BYTES),
  source: z.enum(['logo', 'stamp', 'graphic', 'drawing']),
});

export const elementSchema = z.discriminatedUnion('type', [
  textSchema,
  shapeSchema,
  iconSchema,
  imageSchema,
  videoSchema,
  svgSchema,
]);

export const pageSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  name: z.string().max(120).optional(),
  /** Page masquée : exclue de tout export serveur, même sélectionnée explicitement. */
  hidden: z.boolean().optional(),
  /** Page verrouillée dans l'éditeur (métadonnée, sans effet sur le rendu). */
  locked: z.boolean().optional(),
  /** Notes du présentateur pour cette page (exportées seulement sur demande). */
  notes: z.string().max(2000).optional(),
  /** Durée de la page dans la timeline vidéo, en secondes. */
  durationSec: num(1, 120).optional(),
  background: paintSchema,
  elements: z.array(elementSchema).max(MAX_ELEMENTS_PER_PAGE),
});

const AUDIO_DATA_URL =
  /^data:audio\/(mpeg|mp4|ogg|webm|wav|x-wav)(?:;codecs=[\w.-]+)?;base64,[A-Za-z0-9+/=]+$/;

/**
 * Piste audio façon Canva, incluse : voix off enregistrée, musique ou son
 * importé, attachée à une page (voix off de la page) ou à toute la création
 * (musique de fond). Volume, boucle, silence et rognage début/fin bornés ;
 * jouée en présentation, jointe aux exports ZIP, jamais rendue dans l'image.
 */
export const audioTrackSchema = z
  .object({
    id: z.string().regex(/^[\w-]{1,40}$/),
    name: z.string().trim().min(1).max(120),
    kind: z.enum(['voice', 'music', 'sound']),
    src: z
      .string()
      .max(MAX_AUDIO_BYTES * 1.4)
      .regex(AUDIO_DATA_URL, 'Audio attendu en MP3, M4A, OGG, WebM ou WAV intégré'),
    durationSec: num(0.1, 600),
    volume: num(0, 1),
    muted: z.boolean().optional(),
    loop: z.boolean().optional(),
    /** Page de la voix off ; absent = toute la création. */
    pageId: z.string().regex(/^[\w-]{1,40}$/).optional(),
    /** Rognage : début et fin en secondes dans la piste. */
    startSec: num(0, 600).optional(),
    endSec: num(0, 600).optional(),
  })
  .refine((t) => (t.startSec ?? 0) < t.durationSec, 'Début de rognage après la fin de la piste')
  .refine(
    (t) => t.endSec === undefined || (t.endSec > (t.startSec ?? 0) && t.endSec <= t.durationSec + 0.5),
    'Fin de rognage incohérente',
  );
export type AudioTrack = z.infer<typeof audioTrackSchema>;

/** Extension de fichier d'une piste, d'après son type intégré. */
export function audioExtension(track: Pick<AudioTrack, 'src'>): string {
  const mime = /^data:audio\/([\w-]+)/.exec(track.src)?.[1];
  return { mpeg: 'mp3', mp4: 'm4a', ogg: 'ogg', webm: 'webm', wav: 'wav', 'x-wav': 'wav' }[
    mime ?? ''
  ] ?? 'audio';
}

/** Pistes jointes à un export : celles des pages exportées et les globales. */
export function exportableAudio(doc: DesignDoc, pages: number[]): AudioTrack[] {
  const pageIds = new Set(pages.map((i) => doc.pages[i]?.id));
  return (doc.audio ?? []).filter((t) => !t.pageId || pageIds.has(t.pageId));
}

/** Extension de fichier d'un clip, d'après son type intégré. */
export function videoExtension(el: Pick<VideoElement, 'src'>): string {
  return el.src.startsWith('data:video/webm') ? 'webm' : 'mp4';
}

/** Clips joints à un export : ceux des pages exportées, visibles seulement. */
export function exportableVideos(
  doc: DesignDoc,
  pages: number[],
): { el: VideoElement; pageIndex: number }[] {
  const wanted = new Set(pages);
  return doc.pages.flatMap((page, pageIndex) =>
    wanted.has(pageIndex)
      ? page.elements
          .filter((el): el is VideoElement => el.type === 'video' && !el.hidden)
          .map((el) => ({ el, pageIndex }))
      : [],
  );
}

/**
 * Durée d'une page dans la timeline : celle réglée, sinon le plus long clip
 * rogné de la page, sinon 5 s. Même règle que le front (lib/studio/video.ts).
 */
export function pageDuration(page: DesignPage): number {
  if (page.durationSec) return Math.min(120, Math.max(1, page.durationSec));
  const clips = page.elements.filter(
    (el): el is VideoElement => el.type === 'video' && !el.hidden,
  );
  if (clips.length)
    return Math.min(
      120,
      Math.max(...clips.map((el) => Math.max(0.1, (el.endSec ?? el.durationSec) - (el.startSec ?? 0)))),
    );
  return 5;
}

export const designDocSchema = z.object({
  version: z.literal(1),
  width: num(16, 20_000),
  height: num(16, 20_000),
  print: z
    .object({ widthMm: num(10, 5000), heightMm: num(10, 5000), bleedMm: num(0, 20) })
    .nullable()
    .optional(),
  pages: z.array(pageSchema).min(1).max(MAX_PAGES),
  /** Pistes audio (voix off, musique, sons), 6 au plus. */
  audio: z.array(audioTrackSchema).max(MAX_AUDIO_TRACKS).optional(),
}).superRefine((doc, ctx) => {
  const pageIds = new Set(doc.pages.map((page) => page.id));
  const seen = new Set<string>();
  const clips = doc.pages.flatMap((page) =>
    page.elements.filter((el) => el.type === 'video'),
  );
  for (const clip of clips) {
    if (clip.type !== 'video') continue;
    const coherent =
      (clip.startSec ?? 0) < clip.durationSec &&
      (clip.endSec === undefined ||
        (clip.endSec > (clip.startSec ?? 0) && clip.endSec <= clip.durationSec + 0.5));
    if (!coherent) {
      ctx.addIssue({ code: 'custom', path: ['pages'], message: 'Rognage de clip incohérent' });
    }
  }
  if (clips.length > MAX_VIDEO_CLIPS) {
    ctx.addIssue({
      code: 'custom',
      path: ['pages'],
      message: `Trop de clips vidéo : ${MAX_VIDEO_CLIPS} au plus par création`,
    });
  }
  for (const track of doc.audio ?? []) {
    if (seen.has(track.id)) {
      ctx.addIssue({ code: 'custom', path: ['audio'], message: 'Piste audio en double' });
    }
    seen.add(track.id);
    if (track.pageId && !pageIds.has(track.pageId)) {
      ctx.addIssue({ code: 'custom', path: ['audio'], message: 'Piste audio sur une page absente' });
    }
  }
});

export type DesignDoc = z.infer<typeof designDocSchema>;
export type DesignPage = z.infer<typeof pageSchema>;
export type DesignElement = z.infer<typeof elementSchema>;
export type TextElement = z.infer<typeof textSchema>;
export type ListMarker = NonNullable<TextElement['listMarker']>;

/** Glyphe de marqueur de liste, même règle que le front (types.ts). */
export function listMarkerGlyph(marker: ListMarker, index: number) {
  return { bullet: '•', dash: '–', check: '✓', star: '★', heart: '♥', arrow: '→', number: `${index + 1}.` }[marker];
}
export type ShapeElement = z.infer<typeof shapeSchema>;
export type ImageElement = z.infer<typeof imageSchema>;
export type VideoElement = z.infer<typeof videoSchema>;
export type SvgElement = z.infer<typeof svgSchema>;
export type IconElement = z.infer<typeof iconSchema>;

/**
 * Pages réellement exportées : sélection demandée (dédupliquée, triée, bornée
 * au document) ou toutes les pages, dans les deux cas SANS les pages masquées
 * — même sélectionnées explicitement. Tableau vide si tout est masqué ou hors
 * bornes : à l'appelant de refuser avec un message clair plutôt que d'exporter
 * une page que l'utilisateur a cachée.
 */
export function exportablePageIndices(doc: DesignDoc, requested?: number[]): number[] {
  const wanted = requested?.length
    ? [...new Set(requested)].filter((i) => Number.isInteger(i) && i >= 0 && i < doc.pages.length)
    : doc.pages.map((_, i) => i);
  return wanted.filter((i) => !doc.pages[i].hidden).sort((a, b) => a - b);
}

/** Notes des pages exportées, en texte brut (notes.txt des ZIP) ; '' si aucune. */
export function designNotesText(doc: DesignDoc, pages: number[]): string {
  const sections = pages
    .filter((i) => doc.pages[i]?.notes?.trim())
    .map((i) => {
      const page = doc.pages[i];
      const title = page.name?.trim() ? `Page ${i + 1} — ${page.name.trim()}` : `Page ${i + 1}`;
      return `${title}\n${'-'.repeat(title.length)}\n${page.notes!.trim()}`;
    });
  return sections.length ? `${sections.join('\n\n')}\n` : '';
}
