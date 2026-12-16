import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import type {
  BlueprintAvailabilityReport,
  BlueprintRecord,
  BlueprintsPage,
} from './blueprints.types.js';
import { BlueprintsService } from './blueprints.service.js';
import {
  CheckBlueprintAvailabilityDto,
  CloneBlueprintDto,
  CreateBlueprintDto,
  ListBlueprintsQueryDto,
  UpdateBlueprintDto,
  UpdateBlueprintStatusDto,
} from './dto/blueprint.dto.js';

@Controller('blueprints')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class BlueprintsController {
  constructor(private readonly blueprintsService: BlueprintsService) {}

  @Get()
  @RequirePermissions('blueprints.view')
  list(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListBlueprintsQueryDto,
  ): Promise<BlueprintsPage> {
    return this.blueprintsService.list(auth, query);
  }

  @Post('check-availability')
  @RequirePermissions('blueprints.view')
  @HttpCode(HttpStatus.OK)
  checkAvailability(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: CheckBlueprintAvailabilityDto,
  ): Promise<BlueprintAvailabilityReport> {
    return this.blueprintsService.checkDraftAvailability(auth, dto);
  }

  @Get(':id')
  @RequirePermissions('blueprints.view')
  get(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<BlueprintRecord> {
    return this.blueprintsService.getById(auth, id);
  }

  @Get(':id/availability')
  @RequirePermissions('blueprints.view')
  getAvailability(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<BlueprintAvailabilityReport> {
    return this.blueprintsService.getSavedAvailability(auth, id);
  }

  @Post()
  @RequirePermissions('blueprints.manage')
  create(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: CreateBlueprintDto,
  ): Promise<BlueprintRecord> {
    return this.blueprintsService.create(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions('blueprints.manage')
  update(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: UpdateBlueprintDto,
  ): Promise<BlueprintRecord> {
    return this.blueprintsService.update(auth, id, dto);
  }

  @Patch(':id/status')
  @RequirePermissions('blueprints.manage')
  updateStatus(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: UpdateBlueprintStatusDto,
  ): Promise<BlueprintRecord> {
    return this.blueprintsService.updateStatus(auth, id, dto);
  }

  @Post(':id/clone')
  @RequirePermissions('blueprints.manage')
  clone(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: CloneBlueprintDto,
  ): Promise<BlueprintRecord> {
    return this.blueprintsService.clone(auth, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('blueprints.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<void> {
    return this.blueprintsService.softDelete(auth, id);
  }
}
