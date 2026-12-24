import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

/**
 * Lecture bornée d'un corps de réponse tiers : le délai borne l'attente, pas
 * la taille — un service externe qui répondrait des centaines de Mo (panne ou
 * compromission) ne doit ni saturer la mémoire ni finir en cache.
 * Renvoie null si le corps est absent ou dépasse la borne ; l'appelant
 * traduit en son erreur habituelle. Quitter la boucle annule le flux.
 */
export async function readLimitedBytes(
  response: Response,
  maxBytes: number,
): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of Readable.fromWeb(response.body as WebReadableStream<Uint8Array>)) {
    const bytes = chunk as Buffer;
    size += bytes.byteLength;
    if (size > maxBytes) return null;
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

/** Préfixe texte borné (détail d'erreur fournisseur) : lit au plus
 * maxBytes puis annule le flux, au lieu de charger tout le corps pour
 * n'en garder que quelques centaines de caractères. */
export async function readLimitedTextPrefix(
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of Readable.fromWeb(response.body as WebReadableStream<Uint8Array>)) {
    const bytes = chunk as Buffer;
    if (size + bytes.byteLength > maxBytes) {
      chunks.push(bytes.subarray(0, maxBytes - size));
      break;
    }
    size += bytes.byteLength;
    chunks.push(bytes);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** JSON tiers borné : null si trop lourd, absent ou illisible. */
export async function readLimitedJson(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  const bytes = await readLimitedBytes(response, maxBytes);
  if (!bytes) return null;
  return parseLimitedJsonText(bytes.toString('utf8'), maxBytes);
}

/**
 * JSON déjà en mémoire (cache Redis) borné avant parsing : une valeur
 * corrompue ou démesurée dans le cache ne doit ni planter l'appelant ni
 * être parsée en entier. null si absent, trop long ou illisible —
 * l'appelant traite alors le cache comme vide et redemande la source.
 * La borne est en caractères, toujours inférieure ou égale aux octets
 * UTF-8 de la valeur écrite sous la même borne.
 */
export function parseLimitedJsonText(
  text: string | null | undefined,
  maxChars: number,
): unknown {
  if (!text || text.length > maxChars) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
