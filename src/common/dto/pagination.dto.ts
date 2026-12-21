import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** Pagination par curseur : ?cursor=<id>&limit=20 (100 max, §13.1). */
const normalizeCursor = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim().toLowerCase();
  return normalized === '' ? undefined : normalized;
};

/** Limite collée (« 20 ») ; vide = défaut, texte illisible refusé par IsInt. */
const normalizeLimit = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  return normalized === '' ? 20 : Number(normalized);
};

export class CursorPaginationDto {
  @ApiPropertyOptional()
  @Transform(normalizeCursor)
  @IsOptional()
  @IsUUID()
  cursor?: string;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @Type(() => Number)
  @Transform(normalizeLimit)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Lit limit+1 éléments pour savoir s'il reste une page. */
export function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
}

export function cursorArgs(p: CursorPaginationDto) {
  return {
    take: p.limit + 1,
    ...(p.cursor ? { cursor: { id: p.cursor }, skip: 1 } : {}),
  };
}
