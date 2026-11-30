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
import { CreateExpenseDto } from './expenses.dto';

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
  @ApiOperation({ summary: 'Record per-business expense (auto-posts double-entry ledger)' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.expensesService.createExpense(user, businessId, dto);
  }

  @Delete('expenses/:expenseId')
  @RequirePermissions('expenses:write')
  @ApiOperation({ summary: 'Delete expense entry and post balanced journal reversal' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('expenseId') expenseId: string,
  ) {
    return this.expensesService.deleteExpense(user, businessId, expenseId);
  }

  @Get('overview')
  @ApiOperation({ summary: 'Business Dashboard Overview: P&L, Cash/COD, Order Funnel, Low Stock & Return Alerts' })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.expensesService.getBusinessOverview(user, businessId);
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
