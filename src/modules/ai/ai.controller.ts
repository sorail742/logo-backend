import { Controller, Get, Header } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AiStatusService } from './ai-status.service';
import { toAiStatusDto } from './ai.presenter';

/**
 * État de configuration IA, authentifié (garde JWT globale, pas de @Public) :
 * booléens seulement, aucun secret exposé.
 */
@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly statusService: AiStatusService) {}

  @Get('status')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  status() {
    return toAiStatusDto(this.statusService.status());
  }
}
