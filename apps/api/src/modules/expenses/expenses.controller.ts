import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ExpensesService } from './expenses.service';
import { CreateExpenseDto, RejectApprovalDto, VoidExpenseDto } from './expenses.dto';

@ApiTags('Expenses & Business Overview')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get('expenses')
  @RequirePermissions('expenses:read')
  @ApiOperation({ summary: 'List per-business operating expenses and category totals' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.expensesService.listExpenses(user.organizationId, businessId);
  }

  @Post('expenses')
  @RequirePermissions('expenses:write')
  @ApiOperation({
    summary:
      'Record per-business expense (auto-posts GL or queues for approval if above threshold)',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.createExpense(user, businessId, dto);
  }

  @Post('expenses/:expenseId/approve')
  @RequirePermissions('expenses:approve')
  @ApiOperation({ summary: 'Approve a pending expense and atomically post its double-entry GL voucher' })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('expenseId') expenseId: string,
  ) {
    return this.expensesService.approveExpense(user, businessId, expenseId);
  }

  @Post('expenses/:expenseId/reject')
  @RequirePermissions('expenses:approve')
  @ApiOperation({ summary: 'Reject a pending expense request with reason (no GL posting)' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('expenseId') expenseId: string,
    @Body() dto: RejectApprovalDto,
  ) {
    return this.expensesService.rejectExpense(user, businessId, expenseId, dto);
  }

  @Post('expenses/:expenseId/void')
  @RequirePermissions('expenses:write')
  @ApiOperation({
    summary:
      'Soft-void an expense with reason and post balanced journal reversal (never hard-deletes financial records)',
  })
  voidExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('expenseId') expenseId: string,
    @Body() dto: VoidExpenseDto,
  ) {
    return this.expensesService.voidExpense(user, businessId, expenseId, dto.reason);
  }

  @Delete('expenses/:expenseId')
  @RequirePermissions('expenses:write')
  @ApiOperation({
    summary:
      'Soft-void expense entry and post balanced journal reversal (preserves audit trail)',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('expenseId') expenseId: string,
  ) {
    return this.expensesService.voidExpense(
      user,
      businessId,
      expenseId,
      'Voided via delete action',
    );
  }

  @Get('overview')
  @ApiOperation({ summary: 'Business Dashboard Overview: P&L, Cash/COD, Order Funnel, Low Stock & Return Alerts' })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.expensesService.getBusinessOverview(user, businessId, {
      period,
      from,
      to,
    });
  }

  @Get('insights')
  @ApiOperation({ summary: 'Smart Business Insights: Health Score, 30d Velocity Reorder Forecast & Onboarding Checklist' })
  insights(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.expensesService.getBusinessInsights(user, businessId);
  }

  @Get('analytics')
  @ApiOperation({ summary: 'Business BI Analytics: monthly trend, courier success, source breakdown & top SKUs' })
  analytics(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('months') months?: string,
  ) {
    return this.expensesService.getBusinessAnalytics(
      user,
      businessId,
      Number(months || 6),
    );
  }

  @Get('notifications')
  @ApiOperation({ summary: 'Actionable alerts for header Notification Bell' })
  notifications(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.expensesService.getNotifications(user, businessId);
  }

  @Get('search')
  @ApiOperation({ summary: 'Workspace-scoped global search for Ctrl+K Command Palette' })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('q') q?: string,
  ) {
    return this.expensesService.searchWorkspace(user, businessId, q || '');
  }
}
