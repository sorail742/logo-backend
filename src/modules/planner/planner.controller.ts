import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser, WorkspaceContext } from '../../common/auth-user';
import { CurrentUser, CurrentWorkspace, WorkspaceAccess } from '../../common/decorators';
import { CreateScheduledPostDto, UpdateScheduledPostDto } from './planner.dto';
import { PlannerService } from './planner.service';

/** Planificateur de publications du projet, inclus sans mur payant. */
@ApiTags('planner')
@ApiBearerAuth()
@Controller()
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  @Get('projects/:pid/planner')
  @Header('Cache-Control', 'private, no-store')
  @WorkspaceAccess('VIEWER')
  list(@Param('pid', ParseUUIDPipe) pid: string, @CurrentWorkspace() ws: WorkspaceContext) {
    return this.planner.list(pid, ws.workspaceId);
  }

  @Post('projects/:pid/planner')
  @WorkspaceAccess('EDITOR')
  create(
    @Param('pid', ParseUUIDPipe) pid: string,
    @Body() dto: CreateScheduledPostDto,
    @CurrentUser() user: AuthUser,
    @CurrentWorkspace() ws: WorkspaceContext,
  ) {
    return this.planner.create({ projectId: pid, workspaceId: ws.workspaceId, actorId: user.id }, dto);
  }

  @Patch('planner/:id')
  @WorkspaceAccess('EDITOR')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateScheduledPostDto,
    @CurrentWorkspace() ws: WorkspaceContext,
  ) {
    return this.planner.update(id, ws.workspaceId, dto);
  }

  @Delete('planner/:id')
  @WorkspaceAccess('EDITOR')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentWorkspace() ws: WorkspaceContext) {
    return this.planner.remove(id, ws.workspaceId);
  }
}
