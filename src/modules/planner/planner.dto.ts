import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Réseaux visés par le planificateur (publication manuelle guidée, aucun compte connecté). */
export const PLANNER_CHANNELS = [
  'FACEBOOK',
  'INSTAGRAM',
  'WHATSAPP',
  'TIKTOK',
  'PINTEREST',
  'LINKEDIN',
  'X',
] as const;
export type PlannerChannel = (typeof PLANNER_CHANNELS)[number];

export const PLANNER_STATUSES = ['PLANNED', 'PUBLISHED', 'CANCELLED'] as const;
export type PlannerStatus = (typeof PLANNER_STATUSES)[number];

const normalizeUpper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;
const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const normalizeUuid = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class CreateScheduledPostDto {
  @Transform(normalizeUuid)
  @IsUUID()
  designId!: string;

  @Transform(normalizeUpper)
  @IsIn(PLANNER_CHANNELS)
  channel!: PlannerChannel;

  @ApiPropertyOptional({ description: 'Légende prête à coller dans le réseau' })
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(2200)
  caption?: string;

  /** Instant visé, ISO 8601 avec fuseau. */
  @IsDateString()
  scheduledAt!: string;
}

export class UpdateScheduledPostDto {
  @ApiPropertyOptional({ enum: PLANNER_CHANNELS })
  @IsOptional()
  @Transform(normalizeUpper)
  @IsIn(PLANNER_CHANNELS)
  channel?: PlannerChannel;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(2200)
  caption?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @ApiPropertyOptional({ enum: PLANNER_STATUSES })
  @IsOptional()
  @Transform(normalizeUpper)
  @IsIn(PLANNER_STATUSES)
  status?: PlannerStatus;
}
