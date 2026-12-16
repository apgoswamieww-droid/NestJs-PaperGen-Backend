import { Controller, Get, UseGuards } from '@nestjs/common';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { DashboardService } from './dashboard.service.js';
import type { SchoolDashboardSummary } from './dashboard.types.js';

@Controller('dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  getSummary(
    @CurrentUser() auth: AuthIdentity,
  ): Promise<SchoolDashboardSummary> {
    return this.dashboardService.getSummary(auth);
  }
}
