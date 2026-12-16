import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import {
  ExportQuestionBankReportQueryDto,
  QuestionBankReportQueryDto,
} from './dto/question-bank-report-query.dto.js';
import { buildQuestionBankReportWorkbook } from './reports-excel.js';
import { ReportsService } from './reports.service.js';
import type { QuestionBankReportResponse } from './reports.types.js';

@Controller('reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('question-bank')
  @RequirePermissions('reports.view')
  getQuestionBankReport(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: QuestionBankReportQueryDto,
  ): Promise<QuestionBankReportResponse> {
    return this.reportsService.getQuestionBankReport(auth, query);
  }

  @Get('question-bank/export')
  @RequirePermissions('reports.view')
  async exportQuestionBankReport(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ExportQuestionBankReportQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const report = await this.reportsService.getQuestionBankReport(auth, query);
    const buffer = await buildQuestionBankReportWorkbook(report);
    const dateStamp = new Date().toISOString().slice(0, 10);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="question-bank-report-${dateStamp}.xlsx"`,
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  }
}
