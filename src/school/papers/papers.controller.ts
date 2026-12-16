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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthIdentity } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../auth/guards/permissions.guard.js';
import { ExportPaperPdfDto } from './dto/export-paper-pdf.dto.js';
import {
  GeneratePaperDto,
  ListPapersQueryDto,
  RegeneratePaperDto,
  SwapPaperSlotDto,
  UpdatePaperDto,
} from './dto/paper.dto.js';
import { PaperPdfService, sanitizePdfFileName } from './paper-pdf.service.js';
import { PapersService } from './papers.service.js';
import type {
  GeneratedPaperRecord,
  PapersPage,
  SwapCandidateItem,
} from './papers.types.js';

@Controller('papers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PapersController {
  constructor(
    private readonly papersService: PapersService,
    private readonly paperPdfService: PaperPdfService,
  ) {}

  @Get()
  @RequirePermissions('papers.view')
  list(
    @CurrentUser() auth: AuthIdentity,
    @Query() query: ListPapersQueryDto,
  ): Promise<PapersPage> {
    return this.papersService.list(auth, query);
  }

  @Get(':id')
  @RequirePermissions('papers.view')
  get(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.getById(auth, id);
  }

  @Post(':id/export-pdf')
  @RequirePermissions('papers.view')
  @HttpCode(HttpStatus.OK)
  async exportPdf(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: ExportPaperPdfDto,
    @Res() res: Response,
  ): Promise<void> {
    const paper = await this.papersService.getById(auth, id);
    const pdfBuffer = await this.paperPdfService.renderHtmlToPdf(dto.html);
    const filename = sanitizePdfFileName(dto.fileName, paper.paperCode);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
  }

  @Post('generate')
  @RequirePermissions('papers.manage')
  generate(
    @CurrentUser() auth: AuthIdentity,
    @Body() dto: GeneratePaperDto,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.generate(auth, dto);
  }

  @Patch(':id')
  @RequirePermissions('papers.manage')
  update(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: UpdatePaperDto,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.update(auth, id, dto);
  }

  @Get(':id/slots/:slotId/candidates')
  @RequirePermissions('papers.manage')
  getCandidates(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
  ): Promise<SwapCandidateItem[]> {
    return this.papersService.getSwapCandidates(auth, id, slotId);
  }

  @Post(':id/slots/:slotId/swap')
  @RequirePermissions('papers.manage')
  swapSlot(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Body() dto: SwapPaperSlotDto,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.swapSlot(auth, id, slotId, dto);
  }

  @Post(':id/regenerate')
  @RequirePermissions('papers.manage')
  regenerate(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
    @Body() dto: RegeneratePaperDto,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.regenerate(auth, id, dto);
  }

  @Post(':id/finalize')
  @RequirePermissions('papers.manage')
  @HttpCode(HttpStatus.OK)
  finalize(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.finalize(auth, id);
  }

  @Post(':id/duplicate')
  @RequirePermissions('papers.manage')
  duplicate(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<GeneratedPaperRecord> {
    return this.papersService.duplicate(auth, id);
  }

  @Delete(':id')
  @RequirePermissions('papers.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() auth: AuthIdentity,
    @Param('id') id: string,
  ): Promise<void> {
    return this.papersService.softDelete(auth, id);
  }
}
