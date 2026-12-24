/**
 * Règles du module textile (cahier des charges §16), en fonctions pures pour être testées
 * sans base de données. Unités : millimètres ; repère : bas du col, au milieu ;
 * X positif = côté gauche du porteur (TEX-02).
 */
import type { DesignElementKind, PrintTechnique, SizeScaling } from '@prisma/client';
import { contrastRatio, relativeLuminance } from '../../shared/color';
import { parseCsv } from '../../shared/csv';

// ─── Types ───

export interface Zone {
  key: string;
  view: string;
  offsetXMm: number; // axe de la zone
  offsetYMm: number; // haut de la zone sous le col
  maxWidthMm: number;
  maxHeightMm: number;
  scaling: SizeScaling;
}

export interface Size {
  label: string;
  chestWidthMm: number;
  bodyLengthMm: number;
}

/** Position de l'élément : coin haut-gauche relatif au coin haut-gauche de sa zone. */
export interface Element {
  id?: string;
  zoneKey: string;
  kind: DesignElementKind;
  widthMm: number;
  heightMm: number;
  offsetXMm: number;
  offsetYMm: number;
  content: ElementContent;
}

export interface ElementContent {
  text?: string;
  colors?: string[]; // HEX
  strokeMm?: number; // épaisseur de trait la plus fine
  style?: string; // CLASSIC_OUTLINE, GEOMETRIC_INLINE, NOTCHED, RIBBON_3D…
  gradient?: boolean;
  pixelWidth?: number; // images matricielles
  source?: 'library' | 'brand-kit' | 'upload';
  rightsAttested?: boolean;
}

/** Règles d'un préréglage sportif (RulePreset.rules). Hauteurs et traits en mm. */
export interface PresetRules {
  /** true : non-conformité bloquante ; false : simple avertissement (TEX-10). */
  blocking?: boolean;
  numbers?: {
    back?: Range;
    front?: Range;
    shorts?: Range;
    stroke?: Range;
    maxColors?: number;
    /** Numéros autorisés : liste explicite, ou intervalle. */
    allowed?: string[];
    min?: number;
    max?: number;
  };
  names?: { height?: Range; minGapAboveNumberMm?: number };
  /** Écart minimal entre publicités/logos et numéros (FIBA : 50 mm). */
  adsGapFromNumbersMm?: number;
  /** Styles de police interdits (ex. RIBBON_3D en UEFA). */
  forbiddenStyles?: string[];
}

interface Range {
  min?: number;
  max?: number;
}

// ─── Relecture validée (contenu d'élément et préréglage relus en base) ───

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const boundedNumber = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : undefined;
const boundedText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : undefined;

/**
 * Contenu d'élément relu en base : seuls les champs lus par les contrôles
 * sortent, bornés. Une couleur hors forme est écartée (elle plantait le
 * contraste), un trait présent mais illisible reste signalé (NaN), une
 * largeur d'image illisible vaut 0 (résolution insuffisante signalée).
 */
export function parseElementContent(raw: unknown): ElementContent {
  if (!isRecord(raw)) return {};
  const content: ElementContent = {};
  const text = boundedText(raw.text, 200);
  if (text !== undefined) content.text = text;
  if (Array.isArray(raw.colors)) {
    content.colors = raw.colors
      .slice(0, 16)
      .filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c.trim()));
  }
  if (raw.strokeMm !== undefined) content.strokeMm = boundedNumber(raw.strokeMm, 0, 1000) ?? NaN;
  const style = boundedText(raw.style, 40);
  if (style) content.style = style;
  if (typeof raw.gradient === 'boolean') content.gradient = raw.gradient;
  if (raw.pixelWidth !== undefined)
    content.pixelWidth = boundedNumber(raw.pixelWidth, 0, 100_000) ?? 0;
  if (raw.source === 'library' || raw.source === 'brand-kit' || raw.source === 'upload')
    content.source = raw.source;
  if (typeof raw.rightsAttested === 'boolean') content.rightsAttested = raw.rightsAttested;
  return content;
}

const parseRange = (raw: unknown): Range | undefined => {
  if (!isRecord(raw)) return undefined;
  const range: Range = {};
  const min = boundedNumber(raw.min, 0, 1000);
  const max = boundedNumber(raw.max, 0, 1000);
  if (min !== undefined) range.min = min;
  if (max !== undefined) range.max = max;
  return range.min === undefined && range.max === undefined ? undefined : range;
};

/**
 * Préréglage relu en base : un champ hors forme est écarté plutôt que de
 * fausser les contrôles (liste de numéros en chaîne cherchée en sous-chaîne,
 * borne textuelle comparée en silence…). Rien d'autre ne sort.
 */
export function parsePresetRules(raw: unknown): PresetRules | null {
  if (!isRecord(raw)) return null;
  const rules: PresetRules = {};
  if (typeof raw.blocking === 'boolean') rules.blocking = raw.blocking;
  if (isRecord(raw.numbers)) {
    const n = raw.numbers;
    const numbers: NonNullable<PresetRules['numbers']> = {};
    for (const key of ['back', 'front', 'shorts', 'stroke'] as const) {
      const range = parseRange(n[key]);
      if (range) numbers[key] = range;
    }
    const maxColors = boundedNumber(n.maxColors, 0, 16);
    if (maxColors !== undefined && Number.isInteger(maxColors)) numbers.maxColors = maxColors;
    if (Array.isArray(n.allowed)) {
      numbers.allowed = n.allowed
        .slice(0, 200)
        .filter((v): v is string => typeof v === 'string' && /^\d{1,3}$/.test(v));
    }
    const min = boundedNumber(n.min, 0, 999);
    const max = boundedNumber(n.max, 0, 999);
    if (min !== undefined && Number.isInteger(min)) numbers.min = min;
    if (max !== undefined && Number.isInteger(max)) numbers.max = max;
    if (Object.keys(numbers).length) rules.numbers = numbers;
  }
  if (isRecord(raw.names)) {
    const names: NonNullable<PresetRules['names']> = {};
    const height = parseRange(raw.names.height);
    if (height) names.height = height;
    const gap = boundedNumber(raw.names.minGapAboveNumberMm, 0, 1000);
    if (gap !== undefined) names.minGapAboveNumberMm = gap;
    if (Object.keys(names).length) rules.names = names;
  }
  const adsGap = boundedNumber(raw.adsGapFromNumbersMm, 0, 1000);
  if (adsGap !== undefined) rules.adsGapFromNumbersMm = adsGap;
  if (Array.isArray(raw.forbiddenStyles)) {
    rules.forbiddenStyles = raw.forbiddenStyles
      .slice(0, 32)
      .filter((v): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 40);
  }
  return rules;
}

export type Severity = 'error' | 'warning';

export interface Issue {
  code: string;
  severity: Severity;
  message: string;
  elementId?: string;
  zoneKey?: string;
}

// ─── Adaptation des zones à la taille (TEX-03) ───

export const isChildSize = (s: Size) => /(?:ans|yrs|y)$/i.test(s.label);

/** Facteur d'échelle d'une zone pour une taille, relativement à la taille de référence. */
export function zoneScale(zone: Pick<Zone, 'scaling'>, size: Size, ref: Size): number {
  const ratio = size.chestWidthMm / ref.chestWidthMm;
  if (zone.scaling === 'PROPORTIONAL') return ratio;
  // FIXE : même taille pour toutes les tailles adultes ; réduite pour un enfant si nécessaire.
  return isChildSize(size) ? Math.min(1, ratio) : 1;
}

export function resolveZone(zone: Zone, size: Size, ref: Size): Zone {
  const k = zoneScale(zone, size, ref);
  return {
    ...zone,
    offsetXMm: round(zone.offsetXMm * k),
    offsetYMm: round(
      zone.offsetYMm * (zone.scaling === 'PROPORTIONAL' ? size.bodyLengthMm / ref.bodyLengthMm : 1),
    ),
    maxWidthMm: round(zone.maxWidthMm * k),
    maxHeightMm: round(zone.maxHeightMm * k),
  };
}

// ─── Ajustement des noms longs (TEX-23) ───

/** Largeur moyenne d'un caractère rapportée à sa hauteur, pour les lettrages sportifs. */
export const CHAR_WIDTH_RATIO = 0.62;
export const MIN_CONDENSATION = 0.8;

export interface TextFit {
  heightMm: number;
  scaleX: number;
  widthMm: number;
  fits: boolean;
}

/** Condense jusqu'à 80 %, puis réduit la hauteur sans descendre sous le minimum. */
export function fitText(
  text: string,
  maxWidthMm: number,
  heightMm: number,
  minHeightMm = 0,
): TextFit {
  const chars = [...text.trim()].length || 1;
  const natural = chars * heightMm * CHAR_WIDTH_RATIO;
  if (natural <= maxWidthMm) return { heightMm, scaleX: 1, widthMm: round(natural), fits: true };

  const scaleX = maxWidthMm / natural;
  if (scaleX >= MIN_CONDENSATION)
    return { heightMm, scaleX: round(scaleX, 3), widthMm: maxWidthMm, fits: true };

  const reduced = maxWidthMm / (chars * CHAR_WIDTH_RATIO * MIN_CONDENSATION);
  const h = Math.max(reduced, minHeightMm);
  return {
    heightMm: round(h),
    scaleX: MIN_CONDENSATION,
    widthMm: round(chars * h * CHAR_WIDTH_RATIO * MIN_CONDENSATION),
    fits: reduced >= minHeightMm,
  };
}

// ─── Technique d'impression (§16.7, TEX-24) ───

/** Épaisseur minimale par défaut, réglable dans le profil atelier. */
export const DEFAULT_MIN_STROKE_MM: Record<PrintTechnique, number> = {
  SCREEN_PRINT: 0.5,
  HEAT_TRANSFER_VINYL: 2,
  FLOCK: 3,
  DTF: 1,
  DTG: 0.5,
  SUBLIMATION: 0.3,
  EMBROIDERY: 1.5,
};

/** Techniques compatibles par famille de style de numéros (§16.4). */
export const STYLE_TECHNIQUES: Record<string, PrintTechnique[]> = {
  CLASSIC_OUTLINE: ['HEAT_TRANSFER_VINYL', 'SCREEN_PRINT', 'DTF', 'SUBLIMATION'],
  GEOMETRIC_INLINE: ['HEAT_TRANSFER_VINYL', 'SCREEN_PRINT', 'DTF', 'SUBLIMATION'],
  NOTCHED: ['HEAT_TRANSFER_VINYL', 'SCREEN_PRINT', 'DTF', 'SUBLIMATION'],
  RIBBON_3D: ['SUBLIMATION', 'DTF', 'DTG'],
};

const CUT_TECHNIQUES: PrintTechnique[] = ['HEAT_TRANSFER_VINYL', 'FLOCK'];
export const MIN_RASTER_DPI = 300;
export const MIN_EMBROIDERY_TEXT_MM = 5;
export const MIN_GARMENT_CONTRAST = 3;

// ─── Couleurs : voir shared/color ───

export { contrastRatio, relativeLuminance };

// ─── Contrôle de conformité (TEX-10, TEX-34, TEX-35, §16.7, §16.9) ───

export interface CheckInput {
  zones: Zone[];
  elements: Element[];
  technique: PrintTechnique;
  garmentColor: string;
  preset?: PresetRules | null;
  minStrokeMm?: Partial<Record<PrintTechnique, number>>; // profil atelier
}

const FULL_ZONE_CONFLICTS: Record<string, string[]> = {
  front_full: ['left_chest', 'right_chest', 'front_sponsor'],
  back_full: ['back_sponsor'],
};

const AD_KINDS: DesignElementKind[] = ['LOGO', 'SPONSOR', 'IMAGE'];

export function checkDesign(input: CheckInput): Issue[] {
  const issues: Issue[] = [];
  const zones = new Map(input.zones.map((z) => [z.key, z]));
  const preset = input.preset ?? null;
  const presetSeverity: Severity = preset?.blocking === false ? 'warning' : 'error';
  const used = new Set(input.elements.map((e) => e.zoneKey));

  for (const [full, conflicts] of Object.entries(FULL_ZONE_CONFLICTS)) {
    const clash = conflicts.filter((c) => used.has(c));
    if (used.has(full) && clash.length) {
      issues.push({
        code: 'ZONE_OVERLAP',
        severity: 'error',
        zoneKey: full,
        message: `La zone ${full} remplace ${clash.join(', ')} : elles ne peuvent pas être utilisées ensemble`,
      });
    }
  }

  for (const el of input.elements) {
    const ref = { elementId: el.id, zoneKey: el.zoneKey };
    const zone = zones.get(el.zoneKey);
    if (!zone) {
      issues.push({
        ...ref,
        code: 'UNKNOWN_ZONE',
        severity: 'error',
        message: `Zone ${el.zoneKey} absente de ce support`,
      });
      continue;
    }

    // Élément dans sa zone (TEX-34)
    if (
      el.offsetXMm < 0 ||
      el.offsetYMm < 0 ||
      el.offsetXMm + el.widthMm > zone.maxWidthMm + 0.5 ||
      el.offsetYMm + el.heightMm > zone.maxHeightMm + 0.5
    ) {
      issues.push({
        ...ref,
        code: 'OUT_OF_ZONE',
        severity: 'error',
        message: `L'élément sort de la zone ${zone.key} (${zone.maxWidthMm} × ${zone.maxHeightMm} mm)`,
      });
    }

    const c = el.content ?? {};

    // Droits (§16.9)
    if (AD_KINDS.includes(el.kind) && c.source === 'upload' && !c.rightsAttested) {
      issues.push({
        ...ref,
        code: 'RIGHTS_REQUIRED',
        severity: 'error',
        message: 'Logo importé : attestez détenir les droits ou l’autorisation de son titulaire',
      });
    }

    // Contraste avec le tissu (TEX-35)
    for (const color of c.colors ?? []) {
      const ratio = contrastRatio(color, input.garmentColor);
      if (ratio < MIN_GARMENT_CONTRAST) {
        issues.push({
          ...ref,
          code: 'LOW_CONTRAST',
          severity: 'warning',
          message: `Contraste faible entre ${color} et le tissu ${input.garmentColor} (${ratio.toFixed(1)}:1)`,
        });
      }
    }

    // Technique (§16.7, TEX-24, TEX-25). Un profil ancien illisible (valeur
    // négative, textuelle, démesurée) retombe sur le défaut au lieu de
    // désactiver le contrôle ; un trait illisible est signalé, jamais ignoré.
    const shopMin = input.minStrokeMm?.[input.technique];
    const minStroke =
      typeof shopMin === 'number' && Number.isFinite(shopMin) && shopMin >= 0.1 && shopMin <= 10
        ? shopMin
        : DEFAULT_MIN_STROKE_MM[input.technique];
    if (
      c.strokeMm !== undefined &&
      !(typeof c.strokeMm === 'number' && Number.isFinite(c.strokeMm) && c.strokeMm >= minStroke)
    ) {
      const readable =
        typeof c.strokeMm === 'number' && Number.isFinite(c.strokeMm) && c.strokeMm > 0;
      issues.push({
        ...ref,
        code: 'STROKE_TOO_THIN',
        severity: 'error',
        message: readable
          ? `Trait de ${c.strokeMm} mm, minimum ${minStroke} mm pour cette technique`
          : `Trait illisible, minimum ${minStroke} mm pour cette technique`,
      });
    }
    if (
      CUT_TECHNIQUES.includes(input.technique) &&
      (el.kind === 'IMAGE' || el.kind === 'PATTERN' || c.gradient)
    ) {
      issues.push({
        ...ref,
        code: 'NOT_CUTTABLE',
        severity: 'error',
        message: 'Le flex et le flocage ne permettent ni image, ni motif, ni dégradé',
      });
    }
    if (
      c.style &&
      STYLE_TECHNIQUES[c.style] &&
      !STYLE_TECHNIQUES[c.style].includes(input.technique)
    ) {
      issues.push({
        ...ref,
        code: 'STYLE_TECHNIQUE',
        severity: 'error',
        message: `Le style ${c.style} n'est pas réalisable avec cette technique`,
      });
    }
    if (
      input.technique === 'EMBROIDERY' &&
      isText(el.kind) &&
      el.heightMm < MIN_EMBROIDERY_TEXT_MM
    ) {
      issues.push({
        ...ref,
        code: 'EMBROIDERY_TEXT',
        severity: 'error',
        message: `Texte brodé d'au moins ${MIN_EMBROIDERY_TEXT_MM} mm de haut`,
      });
    }
    if (c.pixelWidth !== undefined && el.widthMm > 0) {
      const dpi = c.pixelWidth / (el.widthMm / 25.4);
      if (dpi < MIN_RASTER_DPI) {
        issues.push({
          ...ref,
          code: 'LOW_RESOLUTION',
          severity: 'error',
          message: `Image à ${Math.round(dpi)} dpi à taille réelle, ${MIN_RASTER_DPI} dpi requis`,
        });
      }
    }

    // Règlement sportif (§16.3)
    if (preset) issues.push(...checkPresetElement(el, c, preset, presetSeverity));
  }

  if (preset) issues.push(...checkPresetLayout(input.elements, zones, preset, presetSeverity));

  // Sublimation : polyester clair uniquement ; DTG : alerte sur vêtement foncé.
  const lum = relativeLuminance(input.garmentColor);
  if (input.technique === 'SUBLIMATION' && lum < 0.6) {
    issues.push({
      code: 'SUBLIMATION_DARK',
      severity: 'error',
      message: 'La sublimation exige un tissu polyester clair',
    });
  }
  if (input.technique === 'DTG' && lum < 0.2) {
    issues.push({
      code: 'DTG_DARK',
      severity: 'warning',
      message: 'DTG sur tissu foncé : sous-couche blanche nécessaire',
    });
  }

  return issues;
}

function checkPresetElement(
  el: Element,
  c: ElementContent,
  preset: PresetRules,
  severity: Severity,
): Issue[] {
  const issues: Issue[] = [];
  const ref = { elementId: el.id, zoneKey: el.zoneKey };

  if (c.style && preset.forbiddenStyles?.includes(c.style)) {
    issues.push({
      ...ref,
      code: 'STYLE_FORBIDDEN',
      severity,
      message: `Style ${c.style} interdit par le règlement`,
    });
  }

  if (el.kind === 'PLAYER_NUMBER' && preset.numbers) {
    const n = preset.numbers;
    const range = el.zoneKey.startsWith('back')
      ? n.back
      : el.zoneKey.startsWith('shorts')
        ? n.shorts
        : n.front;
    const label = el.zoneKey.startsWith('back')
      ? 'Numéro dos'
      : el.zoneKey.startsWith('shorts')
        ? 'Numéro de short'
        : 'Numéro devant';
    issues.push(
      ...rangeIssues(el.heightMm, range, `${label} : hauteur`, 'NUMBER_HEIGHT', severity, ref),
    );
    if (c.strokeMm !== undefined) {
      issues.push(
        ...rangeIssues(
          c.strokeMm,
          n.stroke,
          'Numéro : épaisseur du trait',
          'NUMBER_STROKE',
          severity,
          ref,
        ),
      );
    }
    if (n.maxColors !== undefined && (c.colors?.length ?? 0) > n.maxColors) {
      issues.push({
        ...ref,
        code: 'NUMBER_COLORS',
        severity,
        message: `Numéro en ${n.maxColors} couleur(s) au maximum`,
      });
    }
  }

  if (el.kind === 'PLAYER_NAME' && preset.names?.height) {
    issues.push(
      ...rangeIssues(
        el.heightMm,
        preset.names.height,
        'Nom au dos : hauteur des lettres',
        'NAME_HEIGHT',
        severity,
        ref,
      ),
    );
  }
  return issues;
}

/** Écarts entre éléments : nom au-dessus du numéro, publicités loin des numéros. */
function checkPresetLayout(
  elements: Element[],
  zones: Map<string, Zone>,
  preset: PresetRules,
  severity: Severity,
): Issue[] {
  const issues: Issue[] = [];
  const abs = (e: Element) => {
    const z = zones.get(e.zoneKey);
    if (!z) return null;
    // X en repère « gauche du porteur positive » : bord gauche de la zone = axe + largeur / 2.
    const left = z.offsetXMm + z.maxWidthMm / 2 - e.offsetXMm;
    const top = z.offsetYMm + e.offsetYMm;
    return { view: z.view, x1: left - e.widthMm, x2: left, y1: top, y2: top + e.heightMm };
  };

  const numbers = elements.filter((e) => e.kind === 'PLAYER_NUMBER');
  const gap = preset.names?.minGapAboveNumberMm;
  if (gap !== undefined) {
    for (const name of elements.filter((e) => e.kind === 'PLAYER_NAME')) {
      const a = abs(name);
      for (const num of numbers) {
        const b = abs(num);
        if (!a || !b || a.view !== b.view) continue;
        const space = b.y1 - a.y2;
        if (space < gap) {
          issues.push({
            elementId: name.id,
            zoneKey: name.zoneKey,
            code: 'NAME_NUMBER_GAP',
            severity,
            message: `Le nom doit être au moins ${gap / 10} cm au-dessus du numéro (écart actuel ${Math.max(0, round(space)) / 10} cm)`,
          });
        }
      }
    }
  }

  const adGap = preset.adsGapFromNumbersMm;
  if (adGap !== undefined) {
    for (const ad of elements.filter((e) => AD_KINDS.includes(e.kind))) {
      const a = abs(ad);
      for (const num of numbers) {
        const b = abs(num);
        if (!a || !b || a.view !== b.view) continue;
        const dx = Math.max(0, a.x1 - b.x2, b.x1 - a.x2);
        const dy = Math.max(0, a.y1 - b.y2, b.y1 - a.y2);
        if (Math.hypot(dx, dy) < adGap) {
          issues.push({
            elementId: ad.id,
            zoneKey: ad.zoneKey,
            code: 'AD_NUMBER_GAP',
            severity,
            message: `Publicités et logos à au moins ${adGap / 10} cm des numéros`,
          });
        }
      }
    }
  }
  return issues;
}

function rangeIssues(
  value: number,
  range: Range | undefined,
  label: string,
  code: string,
  severity: Severity,
  ref: Pick<Issue, 'elementId' | 'zoneKey'>,
): Issue[] {
  if (!range) return [];
  const cm = (mm: number) => `${round(mm / 10, 1)} cm`;
  if (range.min !== undefined && value < range.min) {
    return [
      { ...ref, code, severity, message: `${label} de ${cm(value)}, minimum ${cm(range.min)}` },
    ];
  }
  if (range.max !== undefined && value > range.max) {
    return [
      { ...ref, code, severity, message: `${label} de ${cm(value)}, maximum ${cm(range.max)}` },
    ];
  }
  return [];
}

// ─── Effectif (TEX-11, TEX-41) ───

export interface RosterRow {
  playerName: string;
  displayName: string;
  number?: string | null;
  size: string;
  quantity?: number;
  role?: string | null;
}

export function isNumberAllowed(number: string, preset?: PresetRules | null): boolean {
  const n = preset?.numbers;
  if (!n) return /^\d{1,3}$/.test(number);
  if (n.allowed) return n.allowed.includes(number);
  if (!/^\d{1,2}$/.test(number) || (number.length === 2 && number.startsWith('0'))) return false;
  const v = Number(number);
  return v >= (n.min ?? 0) && v <= (n.max ?? 99);
}

export function checkRoster(
  rows: RosterRow[],
  sizes: string[],
  preset?: PresetRules | null,
): Issue[] {
  const issues: Issue[] = [];
  const seen = new Map<string, string>();
  rows.forEach((r, i) => {
    const line = `Ligne ${i + 1} (${r.playerName || '?'})`;
    if (!r.size) {
      issues.push({
        code: 'SIZE_MISSING',
        severity: 'error',
        message: `${line} : taille manquante`,
      });
    } else if (!sizes.includes(r.size)) {
      issues.push({
        code: 'SIZE_UNKNOWN',
        severity: 'error',
        message: `${line} : taille ${r.size} inconnue pour ce support`,
      });
    }
    if (r.number) {
      const other = seen.get(r.number);
      if (other) {
        issues.push({
          code: 'NUMBER_DUPLICATE',
          severity: 'error',
          message: `${line} : numéro ${r.number} déjà porté par ${other}`,
        });
      } else {
        seen.set(r.number, r.playerName);
      }
      if (!isNumberAllowed(r.number, preset)) {
        issues.push({
          code: 'NUMBER_FORBIDDEN',
          severity: 'error',
          message: `${line} : numéro ${r.number} non autorisé par le règlement`,
        });
      }
    }
  });
  return issues;
}

// ─── Import CSV (TEX-40) ───

const CSV_COLUMNS = ['nom', 'nom_imprime', 'numero', 'taille', 'poste', 'quantite'] as const;

/** Analyse le CSV d'effectif (séparateur , ou ;, guillemets gérés). */
export function parseRosterCsv(csv: string): { rows: RosterRow[]; errors: string[] } {
  const { header, rows: lines } = parseCsv(csv);
  if (!header.length) return { rows: [], errors: ['Fichier vide'] };
  const missing = CSV_COLUMNS.filter(
    (c) => c !== 'poste' && c !== 'quantite' && !header.includes(c),
  );
  if (missing.length) return { rows: [], errors: [`Colonnes manquantes : ${missing.join(', ')}`] };

  // Mêmes bornes que SaveRosterDto/RosterEntryDto : l'import CSV ne doit pas
  // contourner les limites de l'enregistrement direct (lignes, quantité,
  // longueurs) — une quantité démesurée faussait le récapitulatif de
  // production et pouvait dépasser l'entier en base.
  if (lines.length > 500) {
    return {
      rows: [],
      errors: [`Effectif trop grand : 500 lignes maximum (${lines.length} reçues)`],
    };
  }
  const clean = (v: string) => v.trim().replace(/\s+/g, ' ');
  const rows: RosterRow[] = [];
  const errors: string[] = [];
  lines.forEach((get, i) => {
    const quantity = get.quantite ? Number(get.quantite) : 1;
    const playerName = clean(get.nom ?? '');
    const displayName = clean(get.nom_imprime ?? '') || playerName.toUpperCase();
    const size = clean(get.taille ?? '').toUpperCase();
    const role = clean(get.poste ?? '') || null;
    if (!playerName) {
      errors.push(`Ligne ${i + 2} : nom manquant`);
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      errors.push(`Ligne ${i + 2} : quantité invalide (1 à 1000)`);
      return;
    }
    if (playerName.length > 120 || displayName.length > 40) {
      errors.push(`Ligne ${i + 2} : nom trop long (120 caractères, 40 imprimés)`);
      return;
    }
    if (size.length > 20 || (role !== null && role.length > 40)) {
      errors.push(`Ligne ${i + 2} : taille ou poste trop long`);
      return;
    }
    if (get.numero && !/^\d{1,3}$/.test(get.numero)) {
      errors.push(`Ligne ${i + 2} : numéro invalide (1 à 3 chiffres)`);
      return;
    }
    rows.push({
      playerName,
      displayName,
      number: get.numero || null,
      size,
      quantity,
      role,
    });
  });
  return { rows, errors };
}

/** Nom de fichier atelier : NUMERO_NOM_TAILLE (§16.8). */
export function productionFileName(row: RosterRow): string {
  const name = row.displayName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return [row.number ?? 'SANS-NUMERO', name, row.size].join('_');
}

function isText(kind: DesignElementKind) {
  return kind === 'TEXT' || kind === 'PLAYER_NAME' || kind === 'PLAYER_NUMBER';
}

function round(v: number, digits = 1) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
