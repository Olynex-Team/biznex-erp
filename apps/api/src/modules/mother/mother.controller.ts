import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MotherService } from './mother.service';
import { CreateHqExpenseDto, PostHqCapitalDto, VoidHqExpenseDto } from './mother.dto';

@ApiTags('Mother Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions('mother:view')
@Controller('mother')
export class MotherController {
  constructor(private readonly motherService: MotherService) {}

  @Get('overview')
  @ApiOperation({
    summary:
      'Consolidated Mother Dashboard KPIs, Cash Bridge, Business Comparison, HQ Overhead & Audit Trail',
  })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.motherService.getOverview(user, { period, from, to });
  }

  @Get('insights')
  @ApiOperation({
    summary:
      'Mother Smart Insights: Group Health Score, Top Performer, Attention Brand & Onboarding Progress',
  })
  insights(@CurrentUser() user: AuthenticatedUser) {
    return this.motherService.getMotherInsights(user);
  }

  @Get('analytics')
  @ApiOperation({
    summary:
      'Mother BI Analytics: Monthly Revenue vs Costs trend, Business Leaderboard & Expense Breakdown',
  })
  analytics(
    @CurrentUser() user: AuthenticatedUser,
    @Query('months') months?: string,
  ) {
    return this.motherService.getAnalytics(user, Number(months || 6));
  }

  @Get('search')
  @ApiOperation({
    summary: 'Global Command Palette search across Businesses, Orders, SKUs & Fraud List',
  })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') q?: string,
  ) {
    return this.motherService.searchGlobal(user, q || '');
  }

  @Get('hq-expenses')
  @ApiOperation({ summary: 'List Mother HQ Group-Level Expense Ledger (e.g. ERP Hosting, Group Legal)' })
  listHqExpenses(@CurrentUser() user: AuthenticatedUser) {
    return this.motherService.listHqExpenses(user.organizationId);
  }

  @Post('hq-expenses')
  @RequirePermissions('mother:manage_hq_expenses')
  @ApiOperation({
    summary:
      'Record a Mother HQ Group-Level Expense (auto-posts balanced HQ Double-Entry Journal)',
  })
  createHqExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateHqExpenseDto,
  ) {
    return this.motherService.createHqExpense(user, dto);
  }

  @Post('hq-expenses/:expenseId/void')
  @RequirePermissions('mother:manage_hq_expenses')
  @ApiOperation({
    summary:
      'Soft-void a Mother HQ Expense and post balanced HQ Journal reversal',
  })
  voidHqExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('expenseId') expenseId: string,
    @Body() dto: VoidHqExpenseDto,
  ) {
    return this.motherService.voidHqExpense(user, expenseId, dto);
  }

  @Get('hq-ledger')
  @ApiOperation({
    summary:
      'Mother HQ Double-Entry Ledger: HQ Trial Balance, HQ Cash/Bank balances & recent HQ vouchers',
  })
  hqLedger(@CurrentUser() user: AuthenticatedUser) {
    return this.motherService.getHqLedgerSummary(user.organizationId);
  }

  @Post('hq-ledger/capital')
  @RequirePermissions('mother:manage_hq_expenses')
  @ApiOperation({
    summary:
      'Fund or withdraw Mother HQ Cash/Bank/MFS account (balanced Dr/Cr 10xx vs 3000 HQ Capital)',
  })
  postHqCapital(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PostHqCapitalDto,
  ) {
    return this.motherService.postHqCapitalEntry(user, dto);
  }
}
