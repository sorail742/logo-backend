import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DesignElementKind,
  GarmentView,
  PrintTechnique,
  ProductCategory,
  SizeScaling,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateNested,
} from 'class-validator';

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Nom relu dans la liste des tenues : blancs réduits, espaces seuls refusés. */
const normalizeName = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** Couleur collée (« 0B3D91 », « #0B3D91 ») : forme canonique #rrggbb. */
const normalizeHex = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const color = value.trim().toLowerCase();
  return /^[0-9a-f]{6}$/.test(color) ? `#${color}` : color;
};

/** Nom facultatif : espaces seuls = champ absent. */
const normalizeOptionalName = ({ value }: { value: unknown }) => {
  const normalized = normalizeName({ value });
  return normalized === '' ? undefined : normalized;
};

/** Numéro collé (« 10 » avec espaces) : trimé ; espaces seuls = aucun numéro, comme le service. */
const normalizeNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

const normalizeZoneKey = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Énumération textile collée (« dtf », « logo ») : majuscules canoniques. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Énumération facultative : espaces seuls = champ absent (valeur conservée). */
const normalizeOptionalEnum = ({ value }: { value: unknown }) => {
  const normalized = normalizeEnum({ value });
  return normalized === '' ? undefined : normalized;
};

/** Techniques d'atelier collées : majuscules, vides et doublons retirés. */
const normalizeTechniques = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? [...new Set(value.map((v) => (typeof v === 'string' ? v.trim().toUpperCase() : v)).filter(Boolean))]
    : value;

/** Identifiant collé (espaces aux bords, majuscules) : forme canonique minuscule. */
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Identifiant facultatif : espaces seuls = absent ; `null` explicite conservé. */
const normalizeOptionalUuid = ({ value }: { value: unknown }) => {
  const normalized = normalizeUuid({ value });
  return normalized === '' ? undefined : normalized;
};

export class CreateApparelDesignDto {
  @ApiProperty()
  @Transform(normalizeUuid)
  @IsUUID()
  templateId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  rulePresetId?: string;

  @ApiProperty({ example: 'Maillot domicile 2026' })
  @Transform(normalizeName)
  @IsString()
  @Length(1, 120)
  name: string;

  @ApiProperty({ enum: PrintTechnique })
  @Transform(normalizeEnum)
  @IsEnum(PrintTechnique)
  technique: PrintTechnique;

  @ApiProperty({ example: '#0B3D91' })
  @Transform(normalizeHex)
  @Matches(HEX)
  garmentColor: string;
}

export class UpdateApparelDesignDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeName)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  rulePresetId?: string | null;

  @ApiPropertyOptional({ enum: PrintTechnique })
  @IsOptional()
  @Transform(normalizeOptionalEnum)
  @IsEnum(PrintTechnique)
  technique?: PrintTechnique;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(normalizeHex)
  @Matches(HEX)
  garmentColor?: string;
}

export class DesignElementDto {
  @ApiProperty({ example: 'back_number' })
  @Transform(normalizeZoneKey)
  @IsString()
  @Length(1, 40)
  zoneKey: string;

  @ApiProperty({ enum: DesignElementKind })
  @Transform(normalizeEnum)
  @IsEnum(DesignElementKind)
  kind: DesignElementKind;

  @ApiProperty({
    description:
      'text, colors (HEX), strokeMm, style, gradient, pixelWidth, source (library | brand-kit | upload), rightsAttested, assetId…',
  })
  @IsObject()
  content: Record<string, unknown>;

  @ApiProperty() @IsNumber() @Min(1) @Max(1000) widthMm: number;
  @ApiProperty() @IsNumber() @Min(1) @Max(1000) heightMm: number;
  @ApiProperty() @IsNumber() @Min(-1000) @Max(1000) offsetXMm: number;
  @ApiProperty() @IsNumber() @Min(-1000) @Max(1000) offsetYMm: number;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(-360) @Max(360) rotationDeg?: number;
  // 100 éléments max (SaveElementsDto) : ordre 0–99, sinon débordement Int32 en 500.
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(99) zIndex?: number;
}

export class SaveElementsDto {
  @ApiProperty({ type: [DesignElementDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DesignElementDto)
  elements: DesignElementDto[];
}

export class CheckDesignDto {
  @ApiPropertyOptional({ description: 'Profil atelier dont appliquer les épaisseurs minimales' })
  @IsOptional()
  @Transform(normalizeOptionalUuid)
  @IsUUID()
  printShopId?: string;
}

export class RosterImportDto {
  @ApiProperty({
    example: 'nom,nom_imprime,numero,taille,poste,quantite\nMamadou Diallo,DIALLO,10,M,Joueur,1',
  })
  @IsString()
  @MaxLength(200_000)
  csv: string;

  @ApiPropertyOptional({ example: 'Effectif seniors' })
  @IsOptional()
  @Transform(normalizeOptionalName)
  @IsString()
  @Length(1, 120)
  name?: string;
}

export class RosterEntryDto {
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 120) playerName: string;
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 40) displayName: string;

  @ApiPropertyOptional({ description: 'Texte, pour accepter 0 et 00' })
  @IsOptional()
  @Transform(normalizeNumber)
  @Matches(/^\d{1,3}$/)
  number?: string | null;

  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 20) size: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity?: number;

  @ApiPropertyOptional() @IsOptional() @Transform(normalizeOptionalName) @IsString() @MaxLength(40) role?: string | null;
}

export class SaveRosterDto {
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 120) name: string;

  @ApiProperty({ type: [RosterEntryDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => RosterEntryDto)
  entries: RosterEntryDto[];
}

export class ProofDto {
  @ApiPropertyOptional({ description: 'Révoquer le lien existant' })
  @IsOptional()
  @IsBoolean()
  revoke?: boolean;
}

export class ApproveProofDto {
  @ApiProperty({ example: 'Mamadou Diallo, président du club' })
  @Transform(normalizeName)
  @IsString()
  @Length(2, 120)
  approverName: string;
}

const PRINT_TECHNIQUES = new Set<string>(Object.values(PrintTechnique));
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Trait minimum par technique : seules les techniques connues, valeurs finies
 * de 0,1 à 10 mm (défauts 0,3–3). Une valeur négative, textuelle ou démesurée
 * désactiverait silencieusement le contrôle STROKE_TOO_THIN.
 */
const IsMinStrokeMm = () =>
  ValidateBy({
    name: 'isMinStrokeMm',
    validator: {
      validate: (value: unknown) =>
        isPlainObject(value) &&
        Object.entries(value).every(
          ([technique, mm]) =>
            PRINT_TECHNIQUES.has(technique) &&
            typeof mm === 'number' &&
            Number.isFinite(mm) &&
            mm >= 0.1 &&
            mm <= 10,
        ),
      defaultMessage: () =>
        'minStrokeMm : techniques connues seulement, valeurs entre 0,1 et 10 mm',
    },
  });

/** Mesures fournisseur libres mais bornées : 50 clés, 8 Ko sérialisés au plus. */
const IsBoundedSizes = () =>
  ValidateBy({
    name: 'isBoundedSizes',
    validator: {
      validate: (value: unknown) => {
        if (!isPlainObject(value)) return false;
        const keys = Object.keys(value);
        return (
          keys.length <= 50 &&
          keys.every((key) => key.length >= 1 && key.length <= 40) &&
          JSON.stringify(value).length <= 8192
        );
      },
      defaultMessage: () => 'garmentSizes : 50 mesures au plus, 8 Ko au plus',
    },
  });

export class VinylColorDto {
  @ApiProperty({ example: 'Blanc' })
  @Transform(normalizeName)
  @IsString()
  @Length(1, 80)
  name: string;

  @ApiProperty({ example: '#FFFFFF' })
  @Transform(normalizeHex)
  @Matches(HEX)
  hex: string;

  @ApiPropertyOptional({ example: 'Poli-Flex 4410' })
  @Transform(normalizeOptionalName)
  @IsOptional()
  @IsString()
  @Length(1, 80)
  ref?: string;
}

export class PrintShopDto {
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 120) name: string;

  @ApiProperty({ enum: PrintTechnique, isArray: true })
  @Transform(normalizeTechniques)
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(PrintTechnique, { each: true })
  techniques: PrintTechnique[];

  @ApiProperty() @IsInt() @Min(50) @Max(3000) maxPrintWMm: number;
  @ApiProperty() @IsInt() @Min(50) @Max(3000) maxPrintHMm: number;

  @ApiPropertyOptional({ example: { HEAT_TRANSFER_VINYL: 2, DTF: 1 } })
  @IsOptional()
  @IsMinStrokeMm()
  minStrokeMm?: Partial<Record<PrintTechnique, number>>;

  @ApiPropertyOptional({
    type: [VinylColorDto],
    example: [{ name: 'Blanc', hex: '#FFFFFF', ref: 'Poli-Flex 4410' }],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => VinylColorDto)
  vinylColors?: VinylColorDto[];

  @ApiPropertyOptional({ description: 'Mesures réelles des vêtements du fournisseur' })
  @IsOptional()
  @IsBoundedSizes()
  garmentSizes?: Record<string, unknown>;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() mirrorDefault?: boolean;
}

// ─── Administration des supports (TEX-04) ───

export class AdminSizeDto {
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 20) label: string;
  @ApiProperty() @IsInt() @Min(100) @Max(2000) chestWidthMm: number;
  @ApiProperty() @IsInt() @Min(100) @Max(2000) bodyLengthMm: number;
  // 50 tailles max (AdminTemplateDto) : ordre 0–49, sinon débordement Int32 en 500.
  @ApiProperty() @IsInt() @Min(0) @Max(49) sortOrder: number;
}

export class AdminZoneDto {
  @ApiProperty() @Matches(/^[a-z][a-z0-9_]{1,39}$/) key: string;
  @ApiProperty({ enum: GarmentView }) @Transform(normalizeEnum) @IsEnum(GarmentView) view: GarmentView;
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 80) label: string;
  @ApiProperty() @IsInt() @Min(-1000) @Max(1000) offsetXMm: number;
  @ApiProperty() @IsInt() @Min(0) @Max(2000) offsetYMm: number;
  @ApiProperty() @IsInt() @Min(5) @Max(2000) maxWidthMm: number;
  @ApiProperty() @IsInt() @Min(5) @Max(2000) maxHeightMm: number;
  @ApiProperty({ enum: SizeScaling }) @Transform(normalizeEnum) @IsEnum(SizeScaling) scaling: SizeScaling;
  @ApiPropertyOptional() @IsOptional() @IsObject() rules?: Record<string, unknown>;
}

export class AdminTemplateDto {
  @ApiProperty({ enum: ProductCategory }) @Transform(normalizeEnum) @IsEnum(ProductCategory) category: ProductCategory;
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 80) name: string;

  @ApiProperty({
    description: 'Clé de stockage du SVG par vue',
    example: { FRONT: 'templates/cap/front.svg' },
  })
  @IsObject()
  views: Record<string, string>;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;

  @ApiProperty({ type: [AdminSizeDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AdminSizeDto)
  sizes: AdminSizeDto[];

  @ApiProperty({ type: [AdminZoneDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AdminZoneDto)
  zones: AdminZoneDto[];
}

export class AdminRulePresetDto {
  @ApiProperty({ example: 'LOCAL_LIGUE_CONAKRY' }) @Matches(/^[A-Z][A-Z0-9_]{1,39}$/) code: string;
  @ApiProperty() @Transform(normalizeName) @IsString() @Length(1, 120) name: string;
  @ApiProperty({ description: 'Voir PresetRules' }) @IsObject() rules: Record<string, unknown>;
}

// ─── Planches maillots : noms et numéros sur papier blanc (miroir presse) ───

export class JerseyPlayerDto {
  @ApiPropertyOptional({ example: 'KEITA' })
  @Transform(normalizeOptionalName)
  @IsOptional()
  @IsString()
  @MaxLength(24)
  @Matches(/^[\p{L}0-9 .'-]*$/u)
  name?: string;

  @ApiProperty({ example: '10' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^[0-9]{1,3}$/)
  number: string;
}

export class JerseySheetDto {
  @ApiProperty({ type: [JerseyPlayerDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => JerseyPlayerDto)
  players: JerseyPlayerDto[];

  @ApiProperty({ example: 'contour-double-bloc' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Matches(
    /^(contour-double-bloc|contour-double-arrondi|bloc-angulaire|varsity|serif-elegant|italique-vitesse|neon-contour|degrade-flamme|metal-dore|halftone|lignes-geometriques|plein-classique)$/,
  )
  styleId: string;

  @ApiProperty({ example: '#ffffff' })
  @Transform(normalizeHex)
  @Matches(HEX)
  fillColor: string;

  @ApiProperty({ example: '#0b3d91' })
  @Transform(normalizeHex)
  @Matches(HEX)
  outlineColor: string;

  @ApiProperty({ example: 25, description: 'Hauteur réelle du numéro, en centimètres' })
  @IsNumber()
  @Min(8)
  @Max(35)
  numberHeightCm: number;

  @ApiProperty({ enum: ['A4', 'A3'] })
  @Transform(normalizeEnum)
  @Matches(/^(A4|A3)$/)
  sheet: string;

  @ApiProperty({ description: 'Miroir pour presse à chaud (défaut front : activé)' })
  @IsBoolean()
  mirror: boolean;

  @ApiProperty({ description: 'Nom en arc au-dessus du numéro' })
  @IsBoolean()
  nameArc: boolean;
}
