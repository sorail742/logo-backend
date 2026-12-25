import { z } from 'zod';
import { HEX_COLOR } from './color';
import { isCustomFontId, isLibraryFont, parseCustomFont } from './fonts';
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
/** Polices personnalisées importées du document, incluses sans mur payant. */
export const MAX_CUSTOM_FONTS = 4;
/** Taille d'une police importée intégrée (data URL), bornée des deux côtés. */
export const MAX_CUSTOM_FONT_BYTES = 1_500_000;
/** Taille maximale d'un document sérialisé. */
export const MAX_DOC_BYTES = 14_000_000;
/** Applications interactives du document, incluses sans mur payant. */
export const MAX_WIDGETS = 8;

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
  // Motif tuilé façon Canva (import PDF éditable) : tuile répétée, bornée.
  z.object({
    type: z.literal('pattern'),
    tileWidth: num(0.1, 1000),
    tileHeight: num(0.1, 1000),
    // Rotation écran en degrés, miroir et inclinaison (tangente bornée
    // à 20, axes presque parallèles compris), repris de la matrice du
    // motif PDF, cisaillement compris. Tuile fine dès 0,1 px par sens.
    rotation: num(-180, 180).optional(),
    flip: z.boolean().optional(),
    skew: num(-20, 20).optional(),
    shapes: z
      .array(
        z.object({
          kind: z.enum(['rect', 'ellipse', 'polygon']),
          x: num(-1000, 2000),
          y: num(-1000, 2000),
          width: num(0, 2000),
          height: num(0, 2000),
          points: z.array(z.tuple([num(-1000, 2000), num(-1000, 2000)])).max(24).optional(),
          // Contre-formes du motif (trou pair-impair importé), bornées.
          holes: z
            .array(z.array(z.tuple([num(-1000, 2000), num(-1000, 2000)])).min(2).max(24))
            .max(8)
            .optional(),
          evenOdd: z.boolean().optional(),
          color: color.nullable().optional(),
          opacity: num(0, 1).optional(),
          strokeColor: color.nullable().optional(),
          strokeWidth: num(0, 200).optional(),
        }),
      )
      .min(1)
      // Tuile riche importée du PDF : 256 formes au plus, et un budget total
      // de sommets (forme, points et contre-formes) pour borner le rendu,
      // même borne que l'importeur et le client front.
      .max(256)
      .refine(
        (shapes) =>
          shapes.reduce(
            (sum, shape) =>
              sum + 1 + (shape.points?.length ?? 0)
              + (shape.holes?.reduce((acc, hole) => acc + hole.length, 0) ?? 0),
            0,
          ) <= 4096,
        'Motif tuilé trop riche (4096 sommets au plus)',
      ),
  }),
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

/** Animation de l'élément : entrée ou boucle d'autocollant animé (métadonnée à l'export fixe). */
export const ANIMATION_KINDS = ['fade', 'rise', 'zoom', 'spin', 'pulse', 'float', 'wiggle', 'bounce'] as const;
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
  // Découpes importées du PDF (opérateurs W/W*) : chemins en fraction de
  // la boîte (coordonnées -2 à 3), intersection des découpes successives,
  // bornées comme côté front (4 découpes, 8 chemins, 240 sommets).
  clips: z
    .array(
      z.object({
        paths: z
          .array(z.array(z.tuple([num(-2, 3), num(-2, 3)])).min(3).max(240))
          .min(1)
          .max(8),
        evenOdd: z.boolean().optional(),
      }),
    )
    .max(4)
    .optional(),
  animation: animationSchema.optional(),
  link: linkSchema.optional(),
};

const textSchema = z.object({
  ...base,
  type: z.literal('text'),
  text: z.string().max(5000),
  fontId: z.string().refine((id) => isLibraryFont(id) || isCustomFontId(id), 'Police absente de la bibliothèque'),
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
  // Effet de texte écho / néon / levé / splice / glitch / 3D, inclus comme chez Canva, borné.
  effect: z
    .object({
      kind: z.enum(['echo', 'neon', 'lift', 'splice', 'glitch', 'depth']),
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
    'connector',
    'blob',
    'arch',
    'cube',
    'sphere',
    'cylinder',
    'cone',
    'pyramid',
    'torus',
  ]),
  fill: paintSchema,
  stroke: strokeSchema.nullable().optional(),
  radius: num(0, 100_000).optional(),
  sides: z.number().int().min(3).max(24).optional(),
  // Tracé libre importé (PDF) : sommets en fraction de la boîte, bornés
  // comme côté front ; ouvert = trait sans fermeture.
  points: z.array(z.tuple([num(0, 1), num(0, 1)])).min(2).max(240).optional(),
  open: z.boolean().optional(),
  // Contre-formes du tracé composé importé (lettres creuses, anneaux) :
  // fractions de la boîte, bornées comme côté front, trou pair-impair.
  holes: z
    .array(z.array(z.tuple([num(0, 1), num(0, 1)])).min(2).max(240))
    .max(24)
    .optional(),
  evenOdd: z.boolean().optional(),
  innerRatio: num(0.1, 0.95).optional(),
  seed: z.number().int().min(0).max(1_000_000).optional(),
  // Connecteur attaché façon tableau blanc Canva, inclus : relie deux
  // éléments de la même page, géométrie recalculée au rendu des deux côtés.
  connector: z
    .object({
      fromId: z.string().min(1).max(64),
      toId: z.string().min(1).max(64),
      route: z.enum(['straight', 'elbow', 'curved']),
      startArrow: z.boolean().optional(),
      endArrow: z.boolean().optional(),
    })
    .optional(),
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

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/;

/**
 * Nombre d'images d'un GIF (parcours borné des blocs) : 0 si ce n'est pas un
 * vrai GIF, 1 si fixe, 2 et plus si animé. Même règle que le front
 * (lib/studio/images.ts) : un GIF importé animé le reste, inclus sans mur
 * payant, et un faux GIF (autre format renommé) est refusé au document.
 */
export function gifFrameCount(bytes: Buffer): number {
  if (bytes.length < 14) return 0;
  const signature = bytes.subarray(0, 6).toString('latin1');
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return 0;
  let offset = 13;
  const packed = bytes[10];
  if (packed & 0x80) offset += 3 * 2 ** ((packed & 0x07) + 1);
  let frames = 0;
  const skipSubBlocks = (): boolean => {
    for (;;) {
      if (offset >= bytes.length) return false;
      const size = bytes[offset++];
      if (size === 0) return true;
      offset += size;
      if (offset > bytes.length) return false;
    }
  };
  while (offset < bytes.length) {
    const marker = bytes[offset++];
    if (marker === 0x3b) break;
    if (marker === 0x21) {
      offset++; // étiquette d'extension
      if (!skipSubBlocks()) return 0;
    } else if (marker === 0x2c) {
      if (offset + 9 > bytes.length) return 0;
      const localPacked = bytes[offset + 8];
      offset += 9;
      if (localPacked & 0x80) offset += 3 * 2 ** ((localPacked & 0x07) + 1);
      offset++; // taille minimale des codes LZW
      if (!skipSubBlocks()) return 0;
      frames++;
      if (frames > 10_000) return frames;
    } else {
      return 0;
    }
  }
  return frames;
}

/** Vrai si la data URL est un GIF réellement animé (2 images ou plus). */
export function isAnimatedGifDataUrl(src: string): boolean {
  if (!src.startsWith('data:image/gif;base64,')) return false;
  return gifFrameCount(Buffer.from(src.split(',')[1] ?? '', 'base64')) >= 2;
}
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

const curve = z.array(z.object({ x: num(0, 1), y: num(0, 1) })).max(16);
/** Réglages de retouche (src/render/photo.ts) : chaque valeur dans sa plage. */
const adjustSchema = z.object({
  ...(Object.fromEntries(
    Object.entries(ADJUST_RANGES).map(([key, [min, max]]) => [key, num(min, max).optional()]),
  ) as Record<keyof typeof ADJUST_RANGES, z.ZodOptional<z.ZodNumber>>),
  tiltPosition: num(0, 100).optional(),
  tiltWidth: num(5, 90).optional(),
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
    .regex(IMAGE_DATA_URL, 'Image attendue en PNG, JPEG ou GIF intégré')
    .refine(
      (src) =>
        !src.startsWith('data:image/gif') ||
        gifFrameCount(Buffer.from(src.split(',')[1] ?? '', 'base64')) >= 1,
      'Fichier GIF illisible ou format incohérent',
    ),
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
  /** Maquette façon Canva : cadre dessiné autour de l'image, inclus sans mur payant. */
  mockup: z
    .object({
      kind: z.enum(['phone', 'laptop', 'tshirt', 'mug', 'poster', 'card', 'cap', 'tote', 'sign', 'bottle', 'hoodie', 'apron', 'box', 'bag', 'photo']),
      color,
      /** Angle de vue en perspective, même liste que le front. */
      view: z.enum(['flat', 'left', 'right', 'top']).optional(),
      /**
       * Maquette sur la vraie photo du produit de l'utilisateur : photo
       * PNG ou JPEG intégrée bornée, quatre coins de la surface en
       * fractions de l'élément, force de l'impression de 0,3 à 1.
       * Présente seulement quand kind vaut photo.
       */
      photo: z
        .object({
          src: z
            .string()
            .max(MAX_IMAGE_BYTES * 1.4)
            .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'Photo du produit attendue en PNG ou JPEG intégré'),
          corners: z.tuple([
            z.tuple([num(0, 1), num(0, 1)]),
            z.tuple([num(0, 1), num(0, 1)]),
            z.tuple([num(0, 1), num(0, 1)]),
            z.tuple([num(0, 1), num(0, 1)]),
          ]),
          opacity: num(0.3, 1),
        })
        .optional(),
    })
    .refine((mockup) => (mockup.kind === 'photo') === !!mockup.photo, 'Photo du produit requise pour la maquette photo, interdite sinon')
    .nullable()
    .optional(),
  /**
   * Cadre étendu façon Magic Expand de Canva, inclus sans mur payant : la
   * photo reste entière au centre du nouveau format, le fond ajouté est
   * prolongé depuis la photo elle même en flou doux ou en miroir, douceur
   * de 0 à 1, aucune image générée. Même contrat que le front.
   */
  expand: z
    .object({ mode: z.enum(['blur', 'mirror']), amount: num(0, 1) })
    .nullable()
    .optional(),
});

const VIDEO_DATA_URL = /^data:video\/(mp4|webm)(?:;codecs=[\w.,-]+)?;base64,[A-Za-z0-9+/=]+$/;

/**
 * Clip vidéo façon Canva, inclus : importé sur la page ou fond animé de la
 * bibliothèque Marka (libraryId borné à ses scènes), lu dans le canevas et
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
      .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'Affiche attendue en PNG ou JPEG intégré')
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
    /** Scène de la bibliothèque vidéo Marka, même liste que le front, absent si importé. */
    libraryId: z
      .enum(['vagues', 'confettis', 'soleil', 'rubans', 'feuilles', 'anneaux'])
      .optional(),
  });

/**
 * Application interactive façon Canva, incluse : quiz corrigé, sondage voté ou
 * calculateur de prix. Jouable en présentation côté front ; le serveur valide
 * les bornes et rend la même carte en statique dans SVG, JPG et PDF.
 */
const widgetSchema = z.object({
  ...base,
  type: z.literal('widget'),
  kind: z.enum(['quiz', 'poll', 'calculator']),
  title: z.string().trim().min(1).max(120),
  options: z.array(z.string().trim().min(1).max(80)).max(4),
  correctIndex: z.number().int().min(0).max(3).optional(),
  unitPrice: num(0, 100_000_000).optional(),
  unitLabel: z.string().trim().min(1).max(20).optional(),
  accent: color,
});

const svgSchema = z.object({
  ...base,
  type: z.literal('svg'),
  svg: z.string().max(MAX_SVG_BYTES),
  // model3d : modèle OBJ importé ; library3d : objet de la bibliothèque 3D
  // Marka. Tous deux projetés et ombrés côté client en SVG borné.
  source: z.enum(['logo', 'stamp', 'graphic', 'drawing', 'model3d', 'library3d']),
});

export const elementSchema = z.discriminatedUnion('type', [
  textSchema,
  shapeSchema,
  iconSchema,
  imageSchema,
  videoSchema,
  svgSchema,
  widgetSchema,
]);

export const pageSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  name: z.string().max(120).optional(),
  /** Provenance d'une page importée d'un PDF éditable (métadonnée, jamais rendue). */
  source: z
    .object({
      kind: z.literal('pdf'),
      name: z.string().trim().min(1).max(160),
      page: z.number().int().min(1).max(10_000),
    })
    .optional(),
  /** Page masquée : exclue de tout export serveur, même sélectionnée explicitement. */
  hidden: z.boolean().optional(),
  /** Page verrouillée dans l'éditeur (métadonnée, sans effet sur le rendu). */
  locked: z.boolean().optional(),
  /** Notes du présentateur pour cette page (exportées seulement sur demande). */
  notes: z.string().max(2000).optional(),
  /** Durée de la page dans la timeline vidéo, en secondes. */
  durationSec: num(1, 120).optional(),
  /** Transition vers cette page (présentation et GIF) : null = aucune, absent = préférence. */
  transition: z
    .object({ kind: z.enum(['fade', 'slide', 'zoom', 'wipe', 'morph']), durationSec: num(0.2, 2) })
    .nullable()
    .optional(),
  /** Sous-titre vidéo de la page (présentation, GIF incrusté, SRT) : texte réel borné, tapé ou dicté. */
  caption: z
    .object({
      text: z.string().max(240),
      style: z.enum(['band', 'light', 'amber']),
      size: z.enum(['m', 'l']),
      source: z.enum(['manual', 'dictation']).optional(),
      lang: z.enum(['fr', 'en']).optional(),
    })
    .optional(),
  /** Voix de synthèse de la page (lue par l'appareil) : texte réel borné, langue, vitesse et hauteur bornées. */
  voice: z
    .object({
      text: z.string().max(500),
      lang: z.enum(['fr', 'en']),
      rate: num(0.5, 1.5),
      pitch: num(0.5, 1.5),
    })
    .optional(),
  background: paintSchema,
  elements: z.array(elementSchema).max(MAX_ELEMENTS_PER_PAGE),
});

const AUDIO_DATA_URL =
  /^data:audio\/(mpeg|mp4|ogg|webm|wav|x-wav)(?:;codecs=[\w.-]+)?;base64,[A-Za-z0-9+/=]+$/;

/**
 * Durée réelle d'une piste WAV intégrée, lue dans son en-tête RIFF (blocs
 * fmt et data parcourus, jamais la durée déclarée). Retourne null si le
 * fichier n'est pas un WAV lisible : la bibliothèque audio Marka génère de
 * vrais WAV, un faux fichier renommé est refusé avant tout export.
 */
export function wavDurationSec(src: string): number | null {
  const payload = src.split(',')[1];
  if (!payload) return null;
  let bytes: Buffer;
  try {
    bytes = Buffer.from(payload, 'base64');
  } catch {
    return null;
  }
  if (bytes.length < 44) return null;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') return null;
  let byteRate = 0;
  let dataBytes = -1;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = bytes.toString('ascii', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (chunk === 'fmt ' && size >= 16 && offset + 8 + 16 <= bytes.length) {
      byteRate = bytes.readUInt32LE(offset + 8 + 8);
    }
    if (chunk === 'data') {
      dataBytes = Math.min(size, bytes.length - (offset + 8));
      if (size > bytes.length - (offset + 8)) return null;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (!byteRate || dataBytes < 0) return null;
  return dataBytes / byteRate;
}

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
  )
  .refine((t) => {
    // WAV (bibliothèque Marka et imports) : en-tête réel et durée cohérente.
    if (!/^data:audio\/(wav|x-wav);/.test(t.src)) return true;
    const real = wavDurationSec(t.src);
    return real !== null && Math.abs(real - t.durationSec) <= Math.max(0.6, t.durationSec * 0.05);
  }, 'Fichier WAV illisible ou durée incohérente');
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

/** GIF animés joints à un export fixe : ceux des pages exportées, visibles seulement. */
export function exportableGifs(
  doc: DesignDoc,
  pages: number[],
): { el: ImageElement; pageIndex: number }[] {
  const wanted = new Set(pages);
  return doc.pages.flatMap((page, pageIndex) =>
    wanted.has(pageIndex)
      ? page.elements
          .filter(
            (el): el is ImageElement =>
              el.type === 'image' && !el.hidden && isAnimatedGifDataUrl(el.src),
          )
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

export type PageCaption = NonNullable<DesignPage['caption']>;

/** Sous-titre réglé d'une page, borné comme le front, ou null si vide. */
export function pageCaption(page: DesignPage): PageCaption | null {
  const text = page.caption?.text.replace(/\s+/g, ' ').trim().slice(0, 240);
  if (!text || !page.caption) return null;
  return {
    text,
    style: page.caption.style,
    size: page.caption.size,
    ...(page.caption.source ? { source: page.caption.source } : {}),
    ...(page.caption.lang ? { lang: page.caption.lang } : {}),
  };
}

export interface CaptionLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  padY: number;
  radius: number;
  fill: string;
  fillOpacity: number;
  color: string;
}

/** Géométrie du sous-titre incrusté, identique au front (lib/studio/video.ts). */
export function captionLayout(caption: PageCaption, pageWidth: number, pageHeight: number): CaptionLayout {
  const fontSize = Math.max(16, Math.min(pageWidth, pageHeight) * (caption.size === 'l' ? 0.052 : 0.04));
  const lineHeight = fontSize * 1.3;
  const maxTextWidth = pageWidth * 0.82;
  const maxChars = Math.max(8, Math.floor(maxTextWidth / (fontSize * 0.52)));
  const lines: string[] = [];
  let line = '';
  for (const word of caption.text.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && candidate.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown[2] = `${shown[2].slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
  const padX = fontSize * 0.7;
  const padY = fontSize * 0.5;
  const textWidth = Math.min(maxTextWidth, Math.max(...shown.map((l) => l.length)) * fontSize * 0.52);
  const width = Math.min(pageWidth * 0.92, textWidth + padX * 2);
  const height = shown.length * lineHeight + padY * 2;
  const palette =
    caption.style === 'light'
      ? { fill: '#ffffff', fillOpacity: 0.94, color: '#052e22' }
      : caption.style === 'amber'
        ? { fill: '#f59e0b', fillOpacity: 0.97, color: '#052e22' }
        : { fill: '#052e22', fillOpacity: 0.88, color: '#ffffff' };
  return {
    lines: shown,
    fontSize,
    lineHeight,
    x: (pageWidth - width) / 2,
    y: pageHeight - height - pageHeight * 0.045,
    width,
    height,
    padY,
    radius: fontSize * 0.45,
    ...palette,
  };
}

export type PageVoice = NonNullable<DesignPage['voice']>;

/** Voix de synthèse réglée d'une page, bornée comme le front, ou null si vide. */
export function pageVoice(page: DesignPage): PageVoice | null {
  const text = page.voice?.text.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!text || !page.voice) return null;
  return { text, lang: page.voice.lang, rate: page.voice.rate, pitch: page.voice.pitch };
}

/**
 * Durée estimée de lecture en secondes : environ 150 mots par minute à
 * vitesse 1, ajustée par la vitesse choisie. Même règle que le front,
 * estimation annoncée comme telle, jamais une durée mesurée.
 */
export function estimateVoiceSec(voice: PageVoice): number {
  const words = voice.text.split(/\s+/).filter(Boolean).length;
  if (!words) return 0;
  return Math.max(1, Math.round((words / (150 * voice.rate)) * 60 * 10) / 10);
}

/**
 * Script des voix de synthèse des pages choisies, calé sur les durées réelles
 * de la timeline, joint aux exports ZIP. Même texte que le front.
 */
export function voiceScript(doc: DesignDoc, pages: number[]): string {
  const lines: string[] = [];
  let at = 0;
  for (const i of pages) {
    const page = doc.pages[i];
    if (!page) continue;
    const duration = pageDuration(page);
    const voice = pageVoice(page);
    if (voice) {
      lines.push(
        `Page ${i + 1} (${at.toFixed(1)} s à ${(at + duration).toFixed(1)} s, ${voice.lang === 'fr' ? 'français' : 'anglais'}, vitesse ${voice.rate.toFixed(2)}, hauteur ${voice.pitch.toFixed(2)}, lecture estimée ${estimateVoiceSec(voice).toFixed(1)} s) : ${voice.text}`,
      );
    }
    at += duration;
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}

const srtTime = (seconds: number) => {
  const ms = Math.round(seconds * 1000);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

/** Fichier de sous-titres SRT calé sur les durées réelles des pages choisies. */
export function captionsSrt(doc: DesignDoc, pages: number[]): string {
  const blocks: string[] = [];
  let at = 0;
  for (const i of pages) {
    const page = doc.pages[i];
    const duration = pageDuration(page);
    const caption = pageCaption(page);
    if (caption) blocks.push(`${blocks.length + 1}\n${srtTime(at)} --> ${srtTime(at + duration)}\n${caption.text}`);
    at += duration;
  }
  return blocks.length ? `${blocks.join('\n\n')}\n` : '';
}

/** Police importée façon Canva, incluse : TTF, OTF, WOFF ou WOFF2 vérifié par signature et analyse réelle. */
export const customFontSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  name: z.string().trim().min(1).max(80),
  format: z.enum(['ttf', 'otf', 'woff', 'woff2']),
  src: z
    .string()
    .max(MAX_CUSTOM_FONT_BYTES * 1.4)
    .regex(/^data:font\/(ttf|otf|woff2?);base64,[A-Za-z0-9+/=]+$/, 'Police attendue en TTF, OTF, WOFF ou WOFF2 intégré'),
}).refine((font) => parseCustomFont(font.src)?.format === font.format, 'Fichier de police illisible ou format incohérent');
export type CustomFont = z.infer<typeof customFontSchema>;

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
  /** Polices personnalisées importées, 4 au plus. */
  fonts: z.array(customFontSchema).max(MAX_CUSTOM_FONTS).optional(),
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
  const widgets = doc.pages.flatMap((page) => page.elements.filter((el) => el.type === 'widget'));
  if (widgets.length > MAX_WIDGETS) {
    ctx.addIssue({
      code: 'custom',
      path: ['pages'],
      message: `Trop d’applications interactives : ${MAX_WIDGETS} au plus par création`,
    });
  }
  for (const widget of widgets) {
    if (widget.type !== 'widget') continue;
    const coherent =
      widget.kind === 'calculator'
        ? widget.options.length === 0 && widget.correctIndex === undefined && widget.unitPrice !== undefined
        : widget.options.length >= 2 &&
          (widget.kind === 'poll'
            ? widget.correctIndex === undefined
            : widget.correctIndex !== undefined && widget.correctIndex < widget.options.length);
    if (!coherent) {
      ctx.addIssue({ code: 'custom', path: ['pages'], message: 'Application interactive incohérente avec son type' });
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
  const fontIds = new Set<string>();
  for (const font of doc.fonts ?? []) {
    if (fontIds.has(font.id)) {
      ctx.addIssue({ code: 'custom', path: ['fonts'], message: 'Police importée en double' });
    }
    fontIds.add(font.id);
  }
  for (const page of doc.pages) {
    for (const el of page.elements) {
      // Connecteur attaché : la liaison n'existe que sur la forme connecteur,
      // et elle relie deux éléments distincts de la même page.
      if (el.type === 'shape' && (el.shape === 'connector') !== Boolean(el.connector)) {
        ctx.addIssue({
          code: 'custom',
          path: ['pages'],
          message: 'Un connecteur porte sa liaison, et elle seule',
        });
      }
      // Cible supprimée depuis : le connecteur reste au document et le rendu
      // retombe sur sa boîte, plutôt que de refuser toute la sauvegarde.
      if (el.type === 'shape' && el.connector && el.connector.fromId === el.connector.toId) {
        ctx.addIssue({
          code: 'custom',
          path: ['pages'],
          message: 'Connecteur relié à lui-même',
        });
      }
      if (el.type === 'text' && isCustomFontId(el.fontId) && !fontIds.has(el.fontId.slice(7))) {
        ctx.addIssue({ code: 'custom', path: ['fonts'], message: 'Texte sur une police importée absente du document' });
      }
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
export type WidgetElement = z.infer<typeof widgetSchema>;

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
