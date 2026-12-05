import {
  Body,
  Controller,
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
import { ProcurementService } from './procurement.service';
import {
  CreatePurchaseOrderDto,
  CreatePurchaseReturnDto,
  CreateSupplierDto,
  QuickPurchaseDto,
  ReceiveGrnDto,
  RecordSupplierPaymentDto,
  RejectPurchaseOrderDto,
} from './procurement.dto';

@ApiTags('Procurement, Suppliers & Import Landed Costing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/procurement')
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Get('suppliers')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List suppliers with live Accounts Payable balances' })
  listSuppliers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.procurementService.listSuppliers(user.organizationId, businessId);
  }

  @Post('suppliers')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Register a local or international (CNY/USD) supplier' })
  createSupplier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateSupplierDto,
  ) {
    return this.procurementService.createSupplier(user, businessId, dto);
  }

  @Post('suppliers/:supplierId/payments')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Record a supplier payment (posts Dr 2000 AP / Cr Cash/Bank/MFS)' })
  recordPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('supplierId') supplierId: string,
    @Body() dto: RecordSupplierPaymentDto,
  ) {
    return this.procurementService.recordSupplierPayment(
      user,
      businessId,
      supplierId,
      dto,
    );
  }

  @Get('purchase-orders')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List Purchase Orders with multi-currency FX and landed cost breakdown' })
  listPurchaseOrders(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('status') status?: string,
  ) {
    return this.procurementService.listPurchaseOrders(
      user.organizationId,
      businessId,
      status,
    );
  }

  @Post('purchase-orders')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Create Purchase Order with automatic Value/Weight/Qty Landed Cost allocation' })
  createPurchaseOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreatePurchaseOrderDto,
  ) {
    return this.procurementService.createPurchaseOrder(user, businessId, dto);
  }

  @Post('quick-purchase')
  @RequirePermissions('procurement:manage')
  @ApiOperation({
    summary:
      'Simple BD 1-Screen Purchase: resolves/creates supplier, receives stock into auto GL bucket, logs partial/full payment & tracks remaining Due (Baki) atomically',
  })
  quickPurchase(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: QuickPurchaseDto,
  ) {
    return this.procurementService.quickPurchase(user, businessId, dto);
  }

  @Post('purchase-orders/:poId/receive')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Post Goods Receipt Note (GRN) with QC, landed batch costing & double-entry ledger' })
  receiveGrn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('poId') poId: string,
    @Body() dto: ReceiveGrnDto,
  ) {
    return this.procurementService.receiveGrn(user, businessId, poId, dto);
  }

  @Post('purchase-orders/:poId/approve')
  @RequirePermissions('expenses:approve')
  @ApiOperation({ summary: 'Approve a threshold-gated Purchase Order so goods can be received' })
  approvePurchaseOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('poId') poId: string,
  ) {
    return this.procurementService.approvePurchaseOrder(user, businessId, poId);
  }

  @Post('purchase-orders/:poId/reject')
  @RequirePermissions('expenses:approve')
  @ApiOperation({ summary: 'Reject a pending Purchase Order with reason' })
  rejectPurchaseOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('poId') poId: string,
    @Body() dto: RejectPurchaseOrderDto,
  ) {
    return this.procurementService.rejectPurchaseOrder(user, businessId, poId, dto);
  }

  @Get('returns')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List Purchase Return Debit Notes posted against suppliers' })
  listPurchaseReturns(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.procurementService.listPurchaseReturns(user.organizationId, businessId);
  }

  @Post('purchase-orders/:poId/returns')
  @RequirePermissions('procurement:manage')
  @ApiOperation({
    summary:
      'Create a Purchase Return Debit Note (deducts physical warehouse stock & posts Dr 2000 AP / Cr Inventory)',
  })
  createPurchaseReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('poId') poId: string,
    @Body() dto: CreatePurchaseReturnDto,
  ) {
    return this.procurementService.createPurchaseReturn(user, businessId, poId, dto);
  }

  @Get('price-history')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'Track landed unit cost inflation across historical POs per SKU' })
  getPriceHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.procurementService.getMaterialPriceHistory(
      user.organizationId,
      businessId,
    );
  }
}
