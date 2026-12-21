import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IMAGE_ASPECTS, IMAGE_FORMATS, IMAGE_STYLES } from '../../shared/ai-schemas';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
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
}

export class ExportStudioDesignDto {
  @Transform(normalizeEnum)
  @IsIn(['pdf', 'svg'])
  format!: 'pdf' | 'svg';

  @ApiPropertyOptional({
    description: 'Pages à exporter (indices à partir de 0) ; toutes par défaut',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  @Min(0, { each: true })
  pages?: number[];

  @ApiPropertyOptional({ description: 'Traits de coupe (formats imprimés)' })
  @IsOptional()
  @IsBoolean()
  cropMarks?: boolean;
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
