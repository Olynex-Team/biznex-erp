import { Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AutomationService } from './automation.service';

@ApiTags('Automation & Scheduled Reconciliation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/automation')
export class AutomationController {
  constructor(private readonly automationService: AutomationService) {}

  @Get('runs')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List recent scheduled and manual automation run logs' })
  listRuns(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('limit') limit?: string,
  ) {
    return this.automationService.listRuns(
      user.organizationId,
      businessId,
      limit ? Number(limit) : 30,
    );
  }

  @Post('run/reconcile')
  @RequirePermissions('accounting:read')
  @ApiOperation({
    summary:
      'Run instant ERP reconciliation (Trial Balance, Inventory-vs-GL drift, Overdue COD & failed webhook replay)',
  })
  runReconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.automationService.runReconciliation({
      organizationId: user.organizationId,
      businessId,
      triggeredBy: 'MANUAL',
      actorUserId: user.id,
      replayFailedWebhooks: true,
    });
  }

  @Post('run/alerts')
  @RequirePermissions('inventory:read')
  @ApiOperation({
    summary:
      'Run instant Low-Stock & FEFO Expiry alert scan and dispatch SMS digest if configured',
  })
  runAlerts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.automationService.runStockAndExpiryAlerts({
      organizationId: user.organizationId,
      businessId,
      triggeredBy: 'MANUAL',
      actorUserId: user.id,
    });
  }

  @Post('run/courier-sync')
  @RequirePermissions('orders:dispatch')
  @ApiOperation({ summary: 'Trigger courier active consignment polling job' })
  runCourierSync(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.automationService.triggerCourierPoll({
      organizationId: user.organizationId,
      businessId,
      triggeredBy: 'MANUAL',
    });
  }
}
