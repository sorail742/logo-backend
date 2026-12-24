import { BadRequestException } from '@nestjs/common';
import { SignatureKind } from '@prisma/client';
import { z } from 'zod';
import { normalizeText } from '../moderation/moderation.service';
import { HEX_COLOR } from '../../render/color';
import {
  EMAIL_TEMPLATE_KEYS,
  emailSignatureDataSchema,
  type EmailSignatureData,
  type EmailTemplateKey,
} from '../../render/email-signature';
import {
  handwrittenDataSchema,
  stampDataSchema,
  findOfficialTerms,
  type HandwrittenData,
  type StampData,
} from '../../render/stamp';

export type SignatureData =
  | { kind: 'EMAIL'; data: EmailSignatureData }
  | { kind: 'HANDWRITTEN'; data: HandwrittenData }
  | { kind: 'STAMP'; data: StampData };

const SCHEMAS = {
  EMAIL: emailSignatureDataSchema,
  HANDWRITTEN: handwrittenDataSchema,
  STAMP: stampDataSchema,
} as const;

function invalid(error: z.ZodError, message: string): never {
  throw new BadRequestException({
    message,
    errors: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  });
}

/** Valide les champs d'une signature selon son type ; erreurs au format problem+json. */
export function parseSignatureData(kind: SignatureKind, raw: unknown): SignatureData {
  const parsed = SCHEMAS[kind].safeParse(raw);
  if (!parsed.success) invalid(parsed.error, 'Données de signature invalides');
  return { kind, data: parsed.data } as SignatureData;
}

/**
 * Données relues en base pour l'affichage : validées par le même schéma que
 * l'écriture ; hors forme (corruption, ancien format) = repli vide du type,
 * jamais un cast qui casse l'écran des signatures. Les chemins qui produisent
 * un fichier restent stricts (parseSignatureData).
 */
export function presentSignatureData(
  kind: SignatureKind,
  raw: unknown,
): EmailSignatureData | HandwrittenData | StampData {
  const parsed = SCHEMAS[kind].safeParse(raw);
  if (parsed.success) return parsed.data;
  if (kind === 'EMAIL')
    return {
      fullName: '',
      jobTitle: '',
      phones: [],
      email: '',
      website: '',
      address: '',
      socials: [],
      photoUrl: '',
      legal: '',
    };
  if (kind === 'STAMP')
    return {
      shape: 'round',
      ringText: '',
      bottomText: '',
      centerText: '',
      centerMode: 'acronym',
      ink: 'blue',
      inkEffect: false,
    };
  return { text: '', fontId: 'montserrat', ink: 'blue' };
}

export function emailTemplateKey(key?: string | null): EmailTemplateKey {
  const normalized = key?.trim().toLowerCase();
  if (!normalized) return 'classic';
  if (!(EMAIL_TEMPLATE_KEYS as readonly string[]).includes(normalized)) {
    throw new BadRequestException(`Modèle de signature inconnu : ${normalized}`);
  }
  return normalized as EmailTemplateKey;
}

/** Marque fournie par le formulaire public (signature e-mail sans compte). */
export const publicBrandSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slogan: z.string().trim().max(120).optional(),
  primary: z.string().regex(HEX_COLOR),
  secondary: z.string().regex(HEX_COLOR),
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^https:\/\//, 'URL HTTPS absolue attendue')
    .nullish(),
});

export function parsePublicBrand(raw: unknown) {
  const parsed = publicBrandSchema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error, 'Marque invalide');
  return parsed.data;
}

export interface CsvMember {
  fullName: string;
  jobTitle: string;
  email: string;
  phone: string;
}

/** Lecture CSV simple (séparateur , ou ;, guillemets doubles), comme l'import du front. */
export function parseMembersCsv(source: string): CsvMember[] {
  const text = source.replace(/^\uFEFF/, '');
  const separator = (text.split('\n')[0] ?? '').includes(';') ? ';' : ',';
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const cells: string[] = [];
      let current = '';
      let quoted = false;
      for (const char of line) {
        if (char === '"') quoted = !quoted;
        else if (char === separator && !quoted) {
          cells.push(current.trim());
          current = '';
        } else current += char;
      }
      cells.push(current.trim());
      return cells;
    });
  const [header = [], ...data] = rows;
  // En-têtes Excel FR (« Nom complet », « Adresse e-mail », « Numéro de
  // téléphone », « Tél. ») : accents et séparateurs retirés avant recherche.
  const normalizeHeader = (h: string) =>
    h
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  const index = (...keys: string[]) =>
    header.findIndex((h) => keys.includes(normalizeHeader(h)));
  const cols = {
    name: index('nom', 'nomcomplet', 'name', 'fullname'),
    title: index('fonction', 'title', 'jobtitle', 'poste'),
    email: index('email', 'adresseemail', 'adressemail', 'mail', 'courriel'),
    phone: index('telephone', 'numerodetelephone', 'phone', 'tel', 'mobile', 'portable'),
  };
  const cell = (cells: string[], i: number) => (i >= 0 ? (cells[i] ?? '') : '');
  const collapse = (value: string) => value.trim().replace(/\s+/g, ' ');
  return data
    .map((cells) => ({
      fullName: collapse(cell(cells, cols.name)).slice(0, 80),
      jobTitle: collapse(cell(cells, cols.title)).slice(0, 80),
      // E-mail canonique comme l'authentification : minuscules.
      email: cell(cells, cols.email).trim().toLowerCase().slice(0, 120),
      phone: collapse(cell(cells, cols.phone)).slice(0, 30),
    }))
    .filter((r) => r.fullName);
}

/** Textes d'un cachet soumis au contrôle des termes officiels (§6.4). */
export function stampTerms(data: StampData) {
  return [data.ringText, data.bottomText, data.centerText];
}

/**
 * Termes qui soumettent un cachet à validation : liste noire STAMP puis termes officiels,
 * sans doublon à la casse et aux accents près.
 */
export function stampReviewTerms(data: StampData, blocked: string[]) {
  const seen = new Set<string>();
  return [...blocked, ...findOfficialTerms(...stampTerms(data))].filter((term) => {
    const key = normalizeText(term).trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
