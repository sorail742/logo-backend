import type { Prisma } from '@prisma/client';
import { presentSignatureData } from './signature-data';

/** Modèle exposé par sa clé stable (« classic », « round »…), partagée avec le front. */
export const SIGNATURE_INCLUDE = {
  template: { select: { key: true } },
} satisfies Prisma.SignatureInclude;

type SignatureRow = Prisma.SignatureGetPayload<{ include: typeof SIGNATURE_INCLUDE }>;

/** Signature (type Signature du front) ; l'emplacement du fichier privé n'est jamais exposé. */
export function toSignatureDto({ template, fileKey: _fileKey, data, ...signature }: SignatureRow) {
  return {
    ...signature,
    data: presentSignatureData(signature.kind, data),
    templateId: template?.key ?? null,
  };
}

/**
 * HTML et texte d'une signature e-mail relus avant envoi : bornés (le HTML
 * peut porter le logo en data URI), jamais un champ de plus. Hors forme =
 * chaîne vide, le front le dit en clair plutôt que de copier n'importe quoi.
 */
export function toSignatureHtmlDto(raw: { html: unknown; text: unknown }) {
  return {
    html: typeof raw.html === 'string' && raw.html.length <= 2_000_000 ? raw.html : '',
    text: typeof raw.text === 'string' && raw.text.length <= 10_000 ? raw.text : '',
  };
}

/**
 * Liens signés du paraphe/cachet relus avant envoi : http(s) bornés
 * seulement (jamais un autre schéma), expiration en ISO. Un lien hors
 * forme devient vide plutôt que d'être ouvert tel quel côté front.
 */
export function toSignatureFileDto(raw: { url: unknown; svgUrl: unknown; expiresAt: unknown }) {
  const link = (value: unknown) =>
    typeof value === 'string' && value.length <= 4_096 && /^https?:\/\//.test(value) ? value : '';
  return {
    url: link(raw.url),
    svgUrl: link(raw.svgUrl),
    expiresAt:
      typeof raw.expiresAt === 'string' &&
      raw.expiresAt.length <= 40 &&
      !Number.isNaN(Date.parse(raw.expiresAt))
        ? raw.expiresAt
        : '',
  };
}
