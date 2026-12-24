/**
 * Textile relu pour l'affichage : les lignes relues en base partaient
 * telles quelles — la liste des tenues exposait le jeton du BAT public,
 * les préréglages leurs règles JSON brutes, les supports leurs clés de
 * stockage et les effectifs leurs identifiants internes. Seuls les
 * champs du contrat front sortent, bornés aux mêmes limites que
 * l'écriture (apparel.dto.ts) ; une énumération inconnue retombe sur un
 * repli sûr, jamais un champ interne ni une valeur inventée.
 */
type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
const intIn = (value: unknown, min: number, max: number, fallback: number) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max
    ? (value as number)
    : fallback;
const numIn = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : fallback;
const isoOrNull = (value: unknown) => {
  const date =
    value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};
const hexOr = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : fallback;

const CATEGORIES = [
  'TSHIRT',
  'POLO',
  'FOOTBALL_JERSEY',
  'BASKETBALL_JERSEY',
  'SHORTS',
  'HOODIE',
  'CAP',
  'BAG',
  'OTHER',
] as const;
const VIEWS = ['FRONT', 'BACK', 'LEFT_SLEEVE', 'RIGHT_SLEEVE', 'SHORTS_FRONT', 'OTHER'] as const;
const TECHNIQUES = [
  'SCREEN_PRINT',
  'HEAT_TRANSFER_VINYL',
  'FLOCK',
  'DTF',
  'DTG',
  'SUBLIMATION',
  'EMBROIDERY',
] as const;
const STATUSES = ['DRAFT', 'PROOF_SENT', 'APPROVED', 'IN_PRODUCTION'] as const;
const KINDS = ['LOGO', 'SPONSOR', 'TEXT', 'PLAYER_NAME', 'PLAYER_NUMBER', 'IMAGE', 'PATTERN'] as const;

/** Support (type ApparelTemplate du front) : ni vues/clés de stockage, ni identifiants de lignes. */
export function toTemplateDto(raw: unknown) {
  const tpl = asRow(raw);
  const sizes = Array.isArray(tpl.sizes) ? tpl.sizes.slice(0, 50) : [];
  const zones = Array.isArray(tpl.zones) ? tpl.zones.slice(0, 50) : [];
  return {
    id: sliced(tpl.id, 80),
    category: oneOf(tpl.category, CATEGORIES, 'OTHER'),
    name: sliced(tpl.name, 80),
    sizes: sizes.map((entry, i) => {
      const size = asRow(entry);
      return {
        label: sliced(size.label, 20),
        chestWidthMm: intIn(size.chestWidthMm, 100, 2000, 0),
        bodyLengthMm: intIn(size.bodyLengthMm, 100, 2000, 0),
        sortOrder: intIn(size.sortOrder, 0, 49, i),
      };
    }),
    zones: zones.flatMap((entry) => {
      const zone = asRow(entry);
      if (typeof zone.key !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(zone.key)) return [];
      return [
        {
          key: zone.key,
          view: oneOf(zone.view, VIEWS, 'OTHER'),
          label: sliced(zone.label, 80),
          offsetXMm: intIn(zone.offsetXMm, -1000, 1000, 0),
          offsetYMm: intIn(zone.offsetYMm, 0, 2000, 0),
          maxWidthMm: intIn(zone.maxWidthMm, 5, 2000, 5),
          maxHeightMm: intIn(zone.maxHeightMm, 5, 2000, 5),
          scaling: oneOf(zone.scaling, ['FIXED', 'PROPORTIONAL'] as const, 'PROPORTIONAL'),
        },
      ];
    }),
  };
}

/** Préréglage (type RulePreset du front) : les règles JSON ne sortent jamais. */
export function toRulePresetDto(raw: unknown) {
  const preset = asRow(raw);
  return {
    id: sliced(preset.id, 80),
    code: sliced(preset.code, 40),
    name: sliced(preset.name, 120),
  };
}

function toElementDto(raw: unknown, index: number) {
  const el = asRow(raw);
  if (typeof el.zoneKey !== 'string' || !el.zoneKey || el.zoneKey.length > 40) return null;
  if (typeof el.kind !== 'string' || !(KINDS as readonly string[]).includes(el.kind)) return null;
  // Contenu libre de l'éditeur : objet seulement, borné (SVG/photo y vivent).
  let content: Row = {};
  if (el.content && typeof el.content === 'object' && !Array.isArray(el.content)) {
    try {
      if (JSON.stringify(el.content).length <= 20_000_000) content = el.content as Row;
    } catch {
      content = {};
    }
  }
  return {
    ...(typeof el.id === 'string' && el.id.length <= 80 ? { id: el.id } : {}),
    zoneKey: el.zoneKey,
    kind: el.kind,
    content,
    widthMm: numIn(el.widthMm, 1, 1000, 1),
    heightMm: numIn(el.heightMm, 1, 1000, 1),
    offsetXMm: numIn(el.offsetXMm, -1000, 1000, 0),
    offsetYMm: numIn(el.offsetYMm, -1000, 1000, 0),
    rotationDeg: numIn(el.rotationDeg, -360, 360, 0),
    zIndex: intIn(el.zIndex, 0, 99, index),
  };
}

const toElements = (raw: unknown) =>
  (Array.isArray(raw) ? raw.slice(0, 100) : []).flatMap((entry, i) => {
    const el = toElementDto(entry, i);
    return el ? [el] : [];
  });

function toRosterEntryDto(raw: unknown) {
  const entry = asRow(raw);
  return {
    playerName: sliced(entry.playerName, 120),
    displayName: sliced(entry.displayName, 40),
    number:
      typeof entry.number === 'string' && /^\d{1,3}$/.test(entry.number) ? entry.number : null,
    size: sliced(entry.size, 20),
    quantity: intIn(entry.quantity, 1, 1000, 1),
    role: typeof entry.role === 'string' && entry.role ? entry.role.slice(0, 40) : null,
  };
}

/** Effectif (type ApparelRoster du front) : ni identifiant de ligne, ni designId. */
export function toRosterDto(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const roster = asRow(raw);
  return {
    name: sliced(roster.name, 120),
    entries: (Array.isArray(roster.entries) ? roster.entries.slice(0, 500) : []).map(
      toRosterEntryDto,
    ),
  };
}

const toTemplateRef = (raw: unknown) => {
  const tpl = asRow(raw);
  return {
    ...(typeof tpl.id === 'string' && tpl.id.length <= 80 ? { id: tpl.id } : {}),
    name: sliced(tpl.name, 80),
    category: oneOf(tpl.category, CATEGORIES, 'OTHER'),
  };
};

/** Tenue complète (type ApparelDesign du front) : jeton du BAT borné à sa forme émise. */
export function toDesignDto(raw: unknown) {
  const design = asRow(raw);
  return {
    id: sliced(design.id, 80),
    projectId: sliced(design.projectId, 80),
    templateId: sliced(design.templateId, 80),
    rulePresetId:
      typeof design.rulePresetId === 'string' && design.rulePresetId.length <= 80
        ? design.rulePresetId
        : null,
    name: sliced(design.name, 120),
    technique: oneOf(design.technique, TECHNIQUES, 'DTF'),
    garmentColor: hexOr(design.garmentColor, '#FFFFFF'),
    // Statut inconnu = brouillon : jamais présenté comme approuvé.
    status: oneOf(design.status, STATUSES, 'DRAFT'),
    proofToken:
      typeof design.proofToken === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(design.proofToken)
        ? design.proofToken
        : null,
    approvedAt: isoOrNull(design.approvedAt),
    createdAt: isoOrNull(design.createdAt) ?? '',
    updatedAt: isoOrNull(design.updatedAt) ?? '',
    template: toTemplateRef(design.template),
    rulePreset: design.rulePreset ? toRulePresetDto(design.rulePreset) : null,
    elements: toElements(design.elements),
    roster: toRosterDto(design.roster),
  };
}

/** Liste des tenues (type ApparelDesignSummary) : jamais le jeton du BAT. */
export function toDesignSummaryDto(raw: unknown) {
  const design = asRow(raw);
  const count = asRow(design._count);
  return {
    id: sliced(design.id, 80),
    templateId: sliced(design.templateId, 80),
    name: sliced(design.name, 120),
    technique: oneOf(design.technique, TECHNIQUES, 'DTF'),
    garmentColor: hexOr(design.garmentColor, '#FFFFFF'),
    status: oneOf(design.status, STATUSES, 'DRAFT'),
    updatedAt: isoOrNull(design.updatedAt) ?? '',
    template: toTemplateRef(design.template),
    _count: { elements: intIn(count.elements, 0, 100, 0) },
  };
}

/** BAT public : aucun identifiant, aucun nom de joueur, zones bornées comme le support. */
export function toPublicProofDto(raw: unknown) {
  const proof = asRow(raw);
  const tpl = asRow(proof.template);
  const roster = proof.roster ? asRow(proof.roster) : null;
  return {
    name: sliced(proof.name, 120),
    technique: oneOf(proof.technique, TECHNIQUES, 'DTF'),
    garmentColor: hexOr(proof.garmentColor, '#FFFFFF'),
    status: oneOf(proof.status, STATUSES, 'DRAFT'),
    approvedAt: isoOrNull(proof.approvedAt),
    template: {
      name: sliced(tpl.name, 80),
      category: oneOf(tpl.category, CATEGORIES, 'OTHER'),
      zones: toTemplateDto({ zones: tpl.zones }).zones,
    },
    elements: toElements(proof.elements),
    roster: roster
      ? {
          name: sliced(roster.name, 120),
          entries: (Array.isArray(roster.entries) ? roster.entries.slice(0, 500) : []).map(
            (entry) => {
              const e = toRosterEntryDto(entry);
              return {
                displayName: e.displayName,
                number: e.number,
                size: e.size,
                quantity: e.quantity,
              };
            },
          ),
        }
      : null,
  };
}

/** Profil atelier : techniques connues, JSON relus bornés comme à l'écriture. */
export function toPrintShopDto(raw: unknown) {
  const shop = asRow(raw);
  const minStroke: Record<string, number> = {};
  for (const [technique, mm] of Object.entries(asRow(shop.minStrokeMm))) {
    if (
      (TECHNIQUES as readonly string[]).includes(technique) &&
      typeof mm === 'number' &&
      Number.isFinite(mm) &&
      mm >= 0.1 &&
      mm <= 10
    )
      minStroke[technique] = mm;
  }
  const vinylColors = (Array.isArray(shop.vinylColors) ? shop.vinylColors.slice(0, 64) : []).flatMap(
    (entry) => {
      const color = asRow(entry);
      if (typeof color.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(color.hex.trim())) return [];
      return [
        {
          name: sliced(color.name, 80),
          hex: color.hex.trim(),
          ...(typeof color.ref === 'string' && color.ref
            ? { ref: color.ref.slice(0, 80) }
            : {}),
        },
      ];
    },
  );
  let garmentSizes: Row | null = null;
  const sizes = asRow(shop.garmentSizes);
  if (Object.keys(sizes).length <= 50) {
    try {
      if (JSON.stringify(sizes).length <= 8192) garmentSizes = sizes;
    } catch {
      garmentSizes = null;
    }
  }
  return {
    id: sliced(shop.id, 80),
    name: sliced(shop.name, 120),
    techniques: (Array.isArray(shop.techniques) ? shop.techniques : []).filter(
      (t): t is string => typeof t === 'string' && (TECHNIQUES as readonly string[]).includes(t),
    ),
    maxPrintWMm: intIn(shop.maxPrintWMm, 50, 3000, 50),
    maxPrintHMm: intIn(shop.maxPrintHMm, 50, 3000, 50),
    minStrokeMm: Object.keys(minStroke).length ? minStroke : null,
    vinylColors: vinylColors.length ? vinylColors : null,
    garmentSizes,
    mirrorDefault: shop.mirrorDefault === true,
  };
}
