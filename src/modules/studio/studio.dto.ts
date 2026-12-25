import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IMAGE_ASPECTS, IMAGE_FORMATS, IMAGE_STYLES } from '../../shared/ai-schemas';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  ValidateIf,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Aperçu PNG ou JPEG produit par l'éditeur (400 px de côté environ). */
const THUMBNAIL = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;

/** Énumération collée (« FLYER », « Portrait ») : forme canonique minuscule. */
const normalizeEnum = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;
/** Idem, mais espaces seuls = champ absent (format optionnel du main IA). */
const normalizeOptionalEnum = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  return normalized === '' ? undefined : normalized;
};
/** Langue collée (« FR », « fr-FR », « en_US ») : sous-tag primaire, espaces seuls = absent. */
const normalizeOptionalLanguage = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase().split(/[-_]/)[0];
  return normalized === '' ? undefined : normalized;
};

export class CreateStudioDesignDto {
  // Nom relu = nom stocké : blancs réduits, espaces seuls refusés
  // (MinLength ne voyait que la longueur brute).
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @Transform(normalizeEnum)
  @Matches(/^[a-z0-9-]{1,40}$/)
  format!: string;

  /** Document validé par le service (schéma zod partagé avec le rendu). */
  @IsObject()
  doc!: Record<string, unknown>;

  @IsOptional()
  @MaxLength(600_000)
  @Matches(THUMBNAIL)
  thumbnail?: string;
}

export class UpdateStudioDesignDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsObject()
  doc?: Record<string, unknown>;

  @IsOptional()
  @MaxLength(600_000)
  @Matches(THUMBNAIL)
  thumbnail?: string;

  /**
   * Session de présence de l'éditeur : ignorée par la sauvegarde, elle sert
   * à ne pas s'annoncer sa propre sauvegarde aux autres sessions.
   */
  @ApiPropertyOptional({ description: 'Session de présence (annonce de sauvegarde)' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  sessionId?: string;

  /**
   * Version sur laquelle reposent les modifications envoyées (co-édition) :
   * si un autre membre a enregistré entre-temps, la sauvegarde est refusée
   * en 409 au lieu d'écraser son travail, l'éditeur fusionne alors les
   * deux versions et réenregistre sur la nouvelle base.
   */
  @ApiPropertyOptional({ description: 'Version de base des modifications (co-édition)' })
  @IsOptional()
  @MaxLength(40)
  @IsISO8601()
  baseUpdatedAt?: string;
}

/** Curseur de présence, en coordonnées du document (bornées des deux côtés). */
export class StudioPresenceCursorDto {
  @IsNumber()
  @Min(-2_000)
  @Max(20_000)
  x!: number;

  @IsNumber()
  @Min(-2_000)
  @Max(20_000)
  y!: number;
}

/** Battement de présence temps réel : page, curseur et sélection courants. */
export class StudioPresenceDto {
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  sessionId!: string;

  @IsInt()
  @Min(0)
  @Max(999)
  pageIndex!: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => StudioPresenceCursorDto)
  cursor?: StudioPresenceCursorDto | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  selectionCount?: number;
}

/** Booléen de requête collé (« TRUE », « false ») ; autre texte refusé par IsBoolean. */
const normalizeBooleanQuery = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return undefined;
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return value;
};

/** Liste des créations d'un projet ; ?trash=true = corbeille seulement. */
export class ListStudioDesignsDto {
  @ApiPropertyOptional({ description: 'Afficher la corbeille' })
  @Transform(normalizeBooleanQuery)
  @IsOptional()
  @IsBoolean()
  trash?: boolean;
}

/** Marquer / démarquer une création comme favorite. */
export class FavoriteStudioDesignDto {
  @IsBoolean()
  isFavorite!: boolean;
}

/**
 * Mot de passe du site web publié depuis le Studio : 4 à 72 caractères,
 * ou null pour retirer la protection. Jamais journalisé ni renvoyé.
 */
export class SetWebPasswordDto {
  @ValidateIf((dto: SetWebPasswordDto) => dto.password !== null)
  @IsString()
  @MinLength(4)
  @MaxLength(72)
  password!: string | null;
}

/** Domaine personnalisé du site publié, ou null pour le retirer. */
export class SetWebDomainDto {
  @ValidateIf((dto: SetWebDomainDto) => dto.domain !== null)
  @IsString()
  @MinLength(4)
  @MaxLength(253)
  domain!: string | null;
}

export class ExportStudioDesignDto {
  @Transform(normalizeEnum)
  @IsIn(['pdf', 'svg', 'jpg', 'gif'])
  format!: 'pdf' | 'svg' | 'jpg' | 'gif';

  @ApiPropertyOptional({
    description:
      'Pages à exporter (indices à partir de 0) ; toutes les pages visibles par défaut, pages masquées toujours exclues',
  })
  // Doublons retirés et ordre croissant dès l'entrée : la sélection relue est
  // exactement celle qui sera exportée.
  @Transform(({ value }) =>
    Array.isArray(value) ? [...new Set(value)].sort((a, b) => (a as number) - (b as number)) : value,
  )
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(29, { each: true })
  pages?: number[];

  @ApiPropertyOptional({ description: 'Traits de coupe (formats imprimés)' })
  @IsOptional()
  @IsBoolean()
  cropMarks?: boolean;

  @ApiPropertyOptional({
    description: 'Joindre les notes des pages exportées (pages de fin en PDF, notes.txt sinon)',
  })
  @IsOptional()
  @IsBoolean()
  includeNotes?: boolean;

  @ApiPropertyOptional({ description: 'Qualité JPG (40 à 100) ; 92 par défaut' })
  @IsOptional()
  @IsInt()
  @Min(40)
  @Max(100)
  quality?: number;

  @ApiPropertyOptional({
    description: 'GIF animé : durée par page en secondes (0,5 à 4) ; 2 par défaut',
  })
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(4)
  gifSeconds?: number;

  @ApiPropertyOptional({
    description: 'GIF animé : côté le plus long en px (240 à 720) ; 720 par défaut',
  })
  @IsOptional()
  @IsInt()
  @Min(240)
  @Max(720)
  gifSide?: number;
}

/**
 * Plan de l'export vidéo monté : pages choisies et côté le plus long.
 * Le serveur relit le document enregistré et rend durées et pistes exactes.
 */
export class VideoPlanStudioDesignDto {
  @Transform(({ value }) =>
    Array.isArray(value) ? [...new Set(value)].sort((a, b) => (a as number) - (b as number)) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(29, { each: true })
  pages!: number[];

  @ApiPropertyOptional({ description: 'Côté le plus long en px (240 à 1080) ; 720 par défaut' })
  @IsOptional()
  @IsInt()
  @Min(240)
  @Max(1080)
  maxSide?: number;
}

/** Traduction des textes d'une création (FR ↔ EN, jamais de fait inventé). */
export class StudioTranslateDto {
  // Textes trimés un par un, ordre et nombre conservés (correspondance
  // texte ↔ élément) ; un texte fait seulement d'espaces est refusé au
  // lieu de partir en traduction pour rien.
  @Transform(({ value }) =>
    Array.isArray(value)
      ? value.map((text) => (typeof text === 'string' ? text.trim() : text))
      : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(80)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(500, { each: true })
  texts!: string[];

  // Langue régionale collée (« fr-FR ») : sous-tag primaire, comme
  // l'écriture magique ; vide ou inconnue toujours refusée.
  @Transform(normalizeOptionalLanguage)
  @IsIn(['fr', 'en'])
  target!: 'fr' | 'en';
}

/** Lot de 4 images pour le Studio (fournisseur IA ; démonstration générative par défaut). */
export class GenerateStudioImagesDto {
  // Espaces seuls refusés, blancs internes réduits : le prompt stocké et
  // envoyé au fournisseur est exactement celui que l'utilisateur a relu.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  )
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  prompt!: string;

  @Transform(normalizeEnum)
  @IsIn(['auto', ...IMAGE_STYLES])
  style!: 'auto' | (typeof IMAGE_STYLES)[number];

  @Transform(normalizeEnum)
  @IsIn(IMAGE_ASPECTS)
  aspect!: (typeof IMAGE_ASPECTS)[number];

  @ApiPropertyOptional({ description: 'Format du design (main IA) ; le brief s y adapte' })
  @Transform(normalizeOptionalEnum)
  @IsOptional()
  @IsIn(IMAGE_FORMATS)
  format?: (typeof IMAGE_FORMATS)[number];

  @ApiPropertyOptional({ description: 'Nombre d images (1 = main IA façon Canva, 4 = lot Studio)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  count?: number;

  @ApiPropertyOptional({ description: 'Couleurs (#rrggbb) ; par défaut, celles du logo favori' })
  // Même couleur répétée (casse différente incluse) : un seul exemplaire,
  // en minuscules — le brief envoyé au fournisseur ne gaspille pas
  // d'emplacement et la palette relue est celle réellement utilisée.
  // Une palette réduite à une seule couleur distincte est refusée (min 2).
  @Transform(({ value }) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.map((c) => {
              if (typeof c !== 'string') return c;
              const color = c.trim().toLowerCase();
              return /^[0-9a-f]{6}$/.test(color) ? `#${color}` : color;
            }),
          ),
        ]
      : value,
  )
  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @Matches(/^#[0-9a-fA-F]{6}$/, { each: true })
  palette?: string[];
}

/** Photo à détourer (data URL PNG ou JPEG, 4 Mo au plus une fois décodée). */
export class CutoutStudioImageDto {
  @IsString()
  @MaxLength(5_600_000)
  @Matches(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)
  image!: string;
}

/** « Écriture magique » : réécrire, raccourcir, allonger ou titrer un texte du Studio. */
export class StudioWritingDto {
  // Blancs de bord retirés, retours à la ligne conservés (texte de la création).
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  text!: string;

  @Transform(normalizeEnum)
  @IsIn(['rewrite', 'shorten', 'lengthen', 'title'])
  action!: 'rewrite' | 'shorten' | 'lengthen' | 'title';

  @Transform(normalizeOptionalLanguage)
  @IsOptional()
  @IsIn(['fr', 'en'])
  language?: 'fr' | 'en';
}
