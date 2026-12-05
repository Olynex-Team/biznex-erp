import {
  Body,
  Controller,
  Get,
  Headers,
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
import { CouriersService } from './couriers.service';
import {
  BatchFraudCheckDto,
  BulkDispatchOrdersDto,
  CompleteReturnInspectionDto,
  ConfirmAndDispatchOrderDto,
  DispatchOrderDto,
  ImportCodCsvDto,
  SettleCodPayoutDto,
} from './couriers.dto';

@ApiTags('Couriers, BDCourier Fraud & COD Reconciliation')
@Controller()
export class CouriersController {
  constructor(private readonly couriersService: CouriersService) {}

  @Get('businesses/:businessId/couriers/shipments')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List courier shipments and delivery/COD statuses' })
  listShipments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.couriersService.listShipments(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('businesses/:businessId/orders/:orderId/dispatch')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:dispatch')
  @ApiOperation({
    summary:
      'Dispatch order to Steadfast, Pathao, RedX, or Manual Rider (with atomic booking lock & stock-out)',
  })
  dispatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: DispatchOrderDto,
  ) {
    return this.couriersService.dispatchOrder(user, businessId, orderId, dto);
  }

  @Post('businesses/:businessId/couriers/bulk-dispatch')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:dispatch')
  @ApiOperation({
    summary: 'Bulk dispatch multiple confirmed/packing orders to Steadfast, Pathao, RedX, or Manual Rider',
  })
  bulkDispatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: BulkDispatchOrdersDto,
  ) {
    return this.couriersService.bulkDispatchOrders(user, businessId, dto);
  }

  @Post('businesses/:businessId/orders/:orderId/confirm-and-dispatch')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:confirm')
  @ApiOperation({
    summary:
      '1-Click Confirm & Book Courier (Steadfast / Pathao / RedX / Manual) with safe confirmation fallback',
  })
  confirmAndDispatch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('orderId') orderId: string,
    @Body() dto: ConfirmAndDispatchOrderDto,
  ) {
    return this.couriersService.confirmAndDispatchOrder(
      user,
      businessId,
      orderId,
      dto,
    );
  }

  @Post('businesses/:businessId/couriers/sync-all')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:dispatch')
  @ApiOperation({ summary: 'Sync live courier status for all active in-transit parcels' })
  syncAll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.couriersService.syncAllActiveShipments(user, businessId);
  }

  @Post('unified/orders/sync-all-couriers')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sync active courier parcels across all accessible businesses' })
  syncAllUnified(
    @CurrentUser() user: AuthenticatedUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.couriersService.syncAllAccessibleBusinessShipments(user, businessId);
  }

  @Post('businesses/:businessId/couriers/fraud-check/batch')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('fraud:read')
  @ApiOperation({ summary: 'Batch check BDCourier delivery success rates for up to 25 phones' })
  batchFraudCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: BatchFraudCheckDto,
  ) {
    return this.couriersService.batchCheckCustomerFraud(
      user,
      businessId,
      dto.phones,
      Boolean(dto.force),
    );
  }

  @Post('businesses/:businessId/couriers/shipments/:shipmentId/sync')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('orders:dispatch')
  @ApiOperation({ summary: 'Pull live parcel delivery status from courier API' })
  syncStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('shipmentId') shipmentId: string,
  ) {
    return this.couriersService.syncShipmentStatus(user, businessId, shipmentId);
  }

  @Get('businesses/:businessId/couriers/fraud-check/:phone')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('fraud:read')
  @ApiOperation({
    summary:
      'Check customer delivery success rate via BDCourier + Business & Mother Master Fraud Blacklist',
  })
  fraudCheck(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('phone') phone: string,
    @Query('force') force?: string,
  ) {
    return this.couriersService.checkCustomerFraud(
      user,
      businessId,
      phone,
      force === 'true',
    );
  }

  @Get('businesses/:businessId/couriers/returns')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List pending and completed Gated Return Inspections' })
  listReturns(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.couriersService.listReturnInspections(
      user.organizationId,
      businessId,
    );
  }

  @Post('businesses/:businessId/couriers/returns/:inspectionId/complete')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('inventory:inspect_returns')
  @ApiOperation({
    summary:
      'Complete Gated Return Inspection (Restockable / Damaged / Wastage + auto double-entry adjustment)',
  })
  completeReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('inspectionId') inspectionId: string,
    @Body() dto: CompleteReturnInspectionDto,
  ) {
    return this.couriersService.completeReturnInspection(
      user,
      businessId,
      inspectionId,
      dto,
    );
  }

  @Get('businesses/:businessId/couriers/cod-reconciliation')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('accounting:reconcile_cod')
  @ApiOperation({ summary: 'Pending COD balance, overdue missing-payment alerts & settlement history' })
  codReconciliation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('overdueDays') overdueDays?: string,
  ) {
    return this.couriersService.getCodReconciliation(
      user.organizationId,
      businessId,
      Number(overdueDays || 5),
    );
  }

  @Post('businesses/:businessId/couriers/cod-reconciliation/settle')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('accounting:reconcile_cod')
  @ApiOperation({ summary: 'Settle courier COD payout batch & auto-post Bank/Cash + Courier Fee journal' })
  settleCod(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: SettleCodPayoutDto,
  ) {
    return this.couriersService.settleCodPayout(user, businessId, dto);
  }

  @Post('businesses/:businessId/couriers/cod-reconciliation/import-csv')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @ApiBearerAuth()
  @RequirePermissions('accounting:reconcile_cod')
  @ApiOperation({ summary: 'Parse & reconcile Steadfast/Pathao/RedX COD payout CSV (dryRun preview or live settle)' })
  importCodCsv(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: ImportCodCsvDto,
  ) {
    return this.couriersService.importCodPayoutCsv(user, businessId, dto);
  }

  @Post('webhooks/courier/:provider/:businessId')
  @ApiOperation({ summary: 'Authenticated idempotent webhook endpoint for Steadfast / Pathao / RedX' })
  webhook(
    @Param('provider') provider: string,
    @Param('businessId') businessId: string,
    @Body() payload: Record<string, unknown>,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    return this.couriersService.handleWebhook(
      provider,
      businessId,
      payload,
      headers,
    );
  }
}
