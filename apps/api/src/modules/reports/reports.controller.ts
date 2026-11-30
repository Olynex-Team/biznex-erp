import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReportsService } from './reports.service';

@ApiTags('Executive Reports & Excel Exports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('businesses/:businessId/reports/export/financials.xlsx')
  @RequirePermissions('reports:export')
  @ApiOperation({
    summary:
      'Download Bangla-safe multi-sheet Excel (.xlsx) financial statements (P&L, Balance Sheet, Cash Flow, Trial Balance, Journals)',
  })
  async exportBusinessFinancials(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Res() res: Response,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const { filename, buffer } =
      await this.reportsService.buildBusinessFinancialsWorkbook(
        user.organizationId,
        businessId,
        from,
        to,
      );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('mother/reports/export/portfolio.xlsx')
  @RequirePermissions('mother:view')
  @ApiOperation({
    summary:
      'Download consolidated Mother Portfolio Excel (.xlsx) workbook (Group Summary, Business Comparison, Mother HQ Expenses)',
  })
  async exportMotherPortfolio(
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const { filename, buffer } =
      await this.reportsService.buildMotherPortfolioWorkbook(user);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
