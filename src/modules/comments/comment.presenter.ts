import type { Comment } from '@prisma/client';
import { COMMENT_TARGETS, type CommentTarget } from './comments.dto';
import { resolveMentions, type Mentionable } from './mentions';

type CommentRow = Comment & { author: { fullName: string } };

/**
 * Commentaire relu pour l'affichage : mêmes bornes que l'écriture (texte
 * 2 000, épingle page 40 et proportions 0–1, cible dans l'énumération).
 * L'épingle est du JSON en base : hors forme, elle tombe à null au lieu de
 * placer une punaise hors page ou de casser le fil Studio ; le projet
 * interne ne sort jamais.
 */
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max ? value : '';
const nullableText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
const sliced = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';

function presentAnchor(raw: unknown): { pageId: string; x: number; y: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const anchor = raw as Record<string, unknown>;
  const pageId = typeof anchor.pageId === 'string' ? anchor.pageId.trim() : '';
  const proportion = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
      ? value
      : null;
  const x = proportion(anchor.x);
  const y = proportion(anchor.y);
  if (!pageId || pageId.length > 40 || x === null || y === null) return null;
  return { pageId, x, y };
}

/** Commentaire (type Comment du front), avec les membres mentionnés. */
export function toCommentDto(comment: CommentRow, members: Mentionable[]) {
  const row = comment as unknown as Record<string, unknown>;
  const body = sliced(row.body, 2000);
  return {
    id: text(row.id, 80),
    authorId: text(row.authorId, 80),
    authorName: sliced(comment.author?.fullName, 120),
    targetType: (COMMENT_TARGETS as readonly string[]).includes(row.targetType as string)
      ? (row.targetType as CommentTarget)
      : 'PROJECT',
    targetId: text(row.targetId, 80),
    body,
    mentions: resolveMentions(body, members)
      .slice(0, 50)
      .map((m) => ({ userId: text(m.userId, 80), fullName: sliced(m.fullName, 120) }))
      .filter((m) => m.userId),
    anchor: presentAnchor(row.anchor),
    parentId: nullableText(row.parentId, 80),
    resolvedAt: comment.resolvedAt ?? null,
    resolvedById: nullableText(row.resolvedById, 80),
    createdAt: comment.createdAt,
  };
}
