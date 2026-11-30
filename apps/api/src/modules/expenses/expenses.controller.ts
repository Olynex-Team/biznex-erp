import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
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

  @Get('overview')
  @ApiOperation({ summary: 'Business Dashboard Overview: P&L, Cash/COD, Order Funnel, Low Stock & Return Alerts' })
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.expensesService.getBusinessOverview(
      user.organizationId,
      businessId,
    );
  }
}
