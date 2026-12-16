import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import { AutoMcqService } from './auto-mcq.service.js';
import type {
  AutoMcqRunLogRecord,
  AutoMcqRunsPage,
  AutoMcqStatusResponse,
} from './auto-mcq.types.js';
import {
  ListAutoMcqRunsQueryDto,
  RunNowAutoMcqDto,
  UpdateAutoMcqConfigDto,
} from './dto/auto-mcq.dto.js';

@Controller('ai-questions/auto')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AutoMcqController {
  constructor(private readonly autoMcqService: AutoMcqService) {}

  @Get('config')
  @RequirePermissions('questions.manage')
  getStatus(@CurrentUser() auth: AuthIdentity): Promise<AutoMcqStatusResponse> {
    return this.autoMcqService.getStatus(auth);
  }

  @Put('config')
  @RequirePermissions('questions.manage')
  updateConfig(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: UpdateAutoMcqConfigDto,
  ): Promise<AutoMcqStatusResponse> {
    return this.autoMcqService.updateConfig(auth, dto);
  }

  @Post('run-now')
  @RequirePermissions('questions.manage')
  @HttpCode(HttpStatus.OK)
  runNow(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: RunNowAutoMcqDto,
  ): Promise<AutoMcqRunLogRecord> {
    return this.autoMcqService.runNow(auth, dto.count);
  }

  @Get('runs')
  @RequirePermissions('questions.manage')
  listRuns(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListAutoMcqRunsQueryDto,
  ): Promise<AutoMcqRunsPage> {
    return this.autoMcqService.listRuns(auth, query);
  }
}
