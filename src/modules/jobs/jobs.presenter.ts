/**
 * Tâche, lot d'images, idées, compteurs et détail d'image relus pour
 * l'affichage : les images elles-mêmes étaient assainies, mais l'enveloppe
 * de la tâche partait telle quelle (résultat JSON étalé, clé de stockage
 * possible, statut inconnu sondé sans fin), l'idée sans borne, et les
 * compteurs sans contrôle. Seuls les champs du contrat front sortent,
 * bornés ; jamais `storageKey`, `assetId` du résultat ni l'input.
 */
type Row = Record<string, unknown>;
const asRow = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';
const nullable = (value: unknown, max: number) => {
  const text = sliced(value, max);
  return text ? text : null;
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
const count = (value: unknown, max: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : 0;
const nullableCount = (value: unknown, max: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
    ? (value as number)
    : null;
const isoOrNull = (value: unknown) => {
  const date =
    value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};
/** Lien signé calculé par le serveur : http(s) borné, sinon absent. */
const link = (value: unknown) => {
  const text = sliced(value, 8192);
  return /^https?:\/\//.test(text) ? text : '';
};
const palette = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const colors = value.filter(
    (color): color is string => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color),
  );
  return colors.length >= 2 ? colors.slice(0, 6) : [];
};

/** Idée relue : bornée largement au-delà des 300 caractères de l'écriture. */
export const boundPrompt = (value: unknown) => sliced(value, 2000);

const JOB_KINDS = [
  'NAMES', 'LOGOS', 'LOGO_EXPORT', 'SLOGANS', 'SIGNATURE',
  'BRAND_GUIDE', 'EXPORT_ZIP', 'DESIGN_EXPORT', 'STUDIO_IMAGES',
] as const;
const JOB_STATUSES = ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED'] as const;
const ASPECTS = ['square', 'portrait', 'landscape'] as const;
const MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** Image d'un lot (mêmes bornes que le nettoyage front de la grille). */
export function toJobImageDto(raw: unknown) {
  const image = asRow(raw);
  const url = typeof image.url === 'string' && /^(https?:|data:image\/)/.test(image.url)
    ? image.url.slice(0, 8192)
    : '';
  if (!url) return null;
  const downloadUrl = link(image.downloadUrl);
  const dimension = (value: unknown) =>
    Number.isInteger(value) && (value as number) > 0 && (value as number) <= 8192
      ? (value as number)
      : 0;
  return {
    ...(nullable(image.assetId, 80) ? { assetId: sliced(image.assetId, 80) } : {}),
    url,
    ...(downloadUrl ? { downloadUrl } : {}),
    width: dimension(image.width),
    height: dimension(image.height),
    favorite: image.favorite === true,
    title: typeof image.title === 'string' && image.title.length <= 60 ? image.title : null,
    sizeBytes: nullableCount(image.sizeBytes, 100_000_000) || null,
    mimeType: oneOf(image.mimeType, MIME_TYPES, 'image/png') === image.mimeType
      ? (image.mimeType as string)
      : null,
  };
}

/** Résultat d'une tâche : champs du contrat seulement, jamais la clé de stockage. */
export function toJobResultDto(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const result = asRow(raw);
  const downloadUrl = link(result.downloadUrl);
  const images = Array.isArray(result.images)
    ? result.images.slice(0, 16).flatMap((entry) => {
        const image = toJobImageDto(entry);
        return image ? [image] : [];
      })
    : undefined;
  return {
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(nullable(result.fileName, 200) ? { fileName: sliced(result.fileName, 200) } : {}),
    ...(result.files !== undefined ? { files: count(result.files, 100_000) } : {}),
    ...(result.restricted === true ? { restricted: true } : {}),
    ...(result.expired === true ? { expired: true } : {}),
    ...(images ? { images } : {}),
    ...(nullable(result.provider, 60) ? { provider: sliced(result.provider, 60) } : {}),
    ...(result.demo === true ? { demo: true } : {}),
    ...(oneOf(result.demoReason, ['not-configured', 'provider-quota', 'provider-error'] as const, 'provider-error') === result.demoReason
      ? { demoReason: result.demoReason as string }
      : {}),
  };
}

/** Accusé d'acceptation d'une tâche : identifiant et coût bornés, rien d'autre. */
export function toJobAcceptedDto(raw: unknown) {
  const ack = asRow(raw);
  return {
    jobId: sliced(ack.jobId, 80),
    costCredits: count(ack.costCredits, 1000),
    ...(typeof ack.restricted === 'boolean' ? { restricted: ack.restricted } : {}),
  };
}

/**
 * Accusés d'action sur une tâche/image (annulation, favori, titre,
 * suppression) relus avant envoi : identifiant borné, statut d'annulation
 * seulement CANCELED (les autres cas sont des conflits, jamais un accusé),
 * favori booléen strict, titre aux bornes d'écriture (1–60, sans contrôle)
 * ou null, suppression seulement vraie. Aucun champ de plus ne sort.
 */
export function toJobCanceledDto(raw: unknown) {
  const ack = asRow(raw);
  return { id: sliced(ack.id, 80), status: 'CANCELED' as const };
}
export function toImageFavoriteDto(raw: unknown) {
  const ack = asRow(raw);
  return { id: sliced(ack.id, 80), favorite: ack.favorite === true };
}
export function toImageTitleDto(raw: unknown) {
  const ack = asRow(raw);
  const title = typeof ack.title === 'string' ? ack.title : null;
  const valid =
    title !== null &&
    title.length >= 1 &&
    title.length <= 60 &&
    ![...title].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
  return { id: sliced(ack.id, 80), title: valid ? title : null };
}
export function toImageDeletedDto(raw: unknown) {
  const ack = asRow(raw);
  return { id: sliced(ack.id, 80), deleted: true as const };
}

/** Enveloppe d'une tâche sondée pendant la génération : statut inconnu = échec (la sonde s'arrête). */
export function toJobDto(raw: unknown, result: unknown) {
  const job = asRow(raw);
  return {
    id: sliced(job.id, 80),
    projectId: sliced(job.projectId, 80),
    kind: oneOf(job.kind, JOB_KINDS, 'STUDIO_IMAGES'),
    status: oneOf(job.status, JOB_STATUSES, 'FAILED'),
    costCredits: count(job.costCredits, 1000),
    provider: nullable(job.provider, 60),
    error: nullable(job.error, 1000),
    result: toJobResultDto(result),
    createdAt: isoOrNull(job.createdAt) ?? '',
    startedAt: isoOrNull(job.startedAt),
    finishedAt: isoOrNull(job.finishedAt),
  };
}

/** Lot d'images récent (historique du main IA). */
export function toRecentImageJobDto(raw: unknown) {
  const lot = asRow(raw);
  return {
    id: sliced(lot.id, 80),
    prompt: boundPrompt(lot.prompt),
    style: sliced(lot.style, 40) || 'auto',
    aspect: oneOf(lot.aspect, ASPECTS, 'square'),
    provider: nullable(lot.provider, 60),
    palette: palette(lot.palette),
    costCredits: nullableCount(lot.costCredits, 1000),
    durationMs: nullableCount(lot.durationMs, 3_600_000),
    createdAt: isoOrNull(lot.createdAt) ?? '',
    images: Array.isArray(lot.images)
      ? lot.images.slice(0, 16).flatMap((entry) => {
          const image = toJobImageDto(entry);
          return image ? [image] : [];
        })
      : [],
  };
}

/** Idée déjà générée, proposée à relancer. */
export function toRecentPromptDto(raw: unknown) {
  const entry = asRow(raw);
  return {
    prompt: boundPrompt(entry.prompt),
    style: sliced(entry.style, 40) || 'auto',
    aspect: oneOf(entry.aspect, ASPECTS, 'square'),
    palette: palette(entry.palette),
    lastUsedAt: isoOrNull(entry.lastUsedAt) ?? '',
    count: Math.max(1, count(entry.count, 100)),
  };
}

const percent = (value: unknown) => nullableCount(value, 100);
const dayCount = (raw: unknown) => {
  const day = asRow(raw);
  const date = sliced(day.date, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date, count: count(day.count, 1_000_000) } : null;
};

/** Compteurs du projet : aucun compteur négatif ou démesuré ne sort. */
export function toImageStatsDto(raw: unknown) {
  const stats = asRow(raw);
  const big = (value: unknown) => count(value, 1_000_000_000);
  const topStyle = asRow(stats.topStyle);
  const topAspect = asRow(stats.topAspect);
  const topPalette = asRow(stats.topPalette);
  const trend = asRow(stats.activityTrend);
  const summary = asRow(stats.activitySummary);
  const bestDay = dayCount(summary.bestDay);
  return {
    generations: big(stats.generations),
    freeGenerations: big(stats.freeGenerations),
    paidGenerations: big(stats.paidGenerations),
    creditsSpent: big(stats.creditsSpent),
    generationsToday: big(stats.generationsToday),
    aiGenerations: big(stats.aiGenerations),
    demoGenerations: big(stats.demoGenerations),
    failedGenerations: big(stats.failedGenerations),
    successRatePercent: percent(stats.successRatePercent),
    lastGenerationAt: isoOrNull(stats.lastGenerationAt),
    firstGenerationAt: isoOrNull(stats.firstGenerationAt),
    images: big(stats.images),
    favorites: big(stats.favorites),
    favoriteRatePercent: percent(stats.favoriteRatePercent),
    titled: big(stats.titled),
    storageBytes: nullableCount(stats.storageBytes, 100_000_000_000),
    averageDurationMs: nullableCount(stats.averageDurationMs, 3_600_000),
    topStyle: nullable(topStyle.style, 40)
      ? { style: sliced(topStyle.style, 40), count: count(topStyle.count, 100) }
      : null,
    topAspect: oneOf(topAspect.aspect, ASPECTS, 'square') === topAspect.aspect
      ? { aspect: topAspect.aspect as string, count: count(topAspect.count, 100) }
      : null,
    topPalette: palette(topPalette.colors).length >= 2
      ? { colors: palette(topPalette.colors), count: count(topPalette.count, 100) }
      : null,
    activityTrend: {
      last7Days: count(trend.last7Days, 1_000_000),
      previous7Days: count(trend.previous7Days, 1_000_000),
      changePercent:
        Number.isInteger(trend.changePercent) &&
        (trend.changePercent as number) >= -100 &&
        (trend.changePercent as number) <= 100_000
          ? (trend.changePercent as number)
          : null,
    },
    activitySummary: {
      activeDays: count(summary.activeDays, 7),
      bestDay,
      currentStreak: count(summary.currentStreak, 7),
    },
    activityLast7Days: Array.isArray(stats.activityLast7Days)
      ? stats.activityLast7Days.slice(0, 7).flatMap((entry) => {
          const day = dayCount(entry);
          return day ? [day] : [];
        })
      : [],
  };
}

/** Détail d'une image (visionneuse) : liens signés bornés, voisines et lot bornés. */
export function toImageDetailDto(raw: unknown) {
  const detail = asRow(raw);
  const dimension = (value: unknown) =>
    Number.isInteger(value) && (value as number) > 0 && (value as number) <= 8192
      ? (value as number)
      : null;
  const total = Math.max(1, count(detail.total, 1_000_000));
  return {
    id: sliced(detail.id, 80),
    url: link(detail.url),
    downloadUrl: link(detail.downloadUrl),
    prompt: boundPrompt(detail.prompt),
    style: sliced(detail.style, 40) || 'auto',
    aspect: oneOf(detail.aspect, ASPECTS, 'square'),
    palette: palette(detail.palette),
    provider: nullable(detail.provider, 60),
    favorite: detail.favorite === true,
    title: typeof detail.title === 'string' && detail.title.length <= 60 ? detail.title : null,
    width: dimension(detail.width),
    height: dimension(detail.height),
    sizeBytes: nullableCount(detail.sizeBytes, 100_000_000) || null,
    mimeType: oneOf(detail.mimeType, MIME_TYPES, 'image/png') === detail.mimeType
      ? (detail.mimeType as string)
      : null,
    createdAt: isoOrNull(detail.createdAt) ?? '',
    olderAssetId: nullable(detail.olderAssetId, 80),
    newerAssetId: nullable(detail.newerAssetId, 80),
    position: Math.min(total, Math.max(1, count(detail.position, 1_000_000))),
    total,
    batch: Array.isArray(detail.batch)
      ? detail.batch.slice(0, 8).flatMap((entry) => {
          const sibling = asRow(entry);
          const url = link(sibling.url);
          return nullable(sibling.id, 80) && url
            ? [{ id: sliced(sibling.id, 80), url, favorite: sibling.favorite === true }]
            : [];
        })
      : [],
    costCredits: nullableCount(detail.costCredits, 1000),
    durationMs: nullableCount(detail.durationMs, 3_600_000),
  };
}
