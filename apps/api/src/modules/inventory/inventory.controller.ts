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
import { InventoryService } from './inventory.service';
import {
  AdjustStockDto,
  CreateWarehouseDto,
  CycleCountAuditDto,
  ReceiveStockDto,
  TransferStockDto,
} from './inventory.dto';

@ApiTags('Inventory & Stock Ledger')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('levels')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Real-time On-Hand, Reserved, Available, Damaged stock and batch valuation' })
  listLevels(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.inventoryService.listLevels(user.organizationId, businessId);
  }

  @Get('movements')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Append-only StockMovement ledger history' })
  listMovements(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventoryService.listMovements(
      user.organizationId,
      businessId,
      Number(page || 1),
      Number(limit || 30),
    );
  }

  @Get('expiry-risk')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'FEFO expiry risk buckets (Expired, <30d, 30-60d, 60-90d) and at-risk stock valuation' })
  getExpiryRisk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.inventoryService.getExpiryRiskReport(
      user.organizationId,
      businessId,
    );
  }

  @Post('receive')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'Receive physical stock into warehouse with batch unit cost (auto-posts double-entry ledger)' })
  receive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: ReceiveStockDto,
  ) {
    return this.inventoryService.receiveStock(user, businessId, dto);
  }

  @Post('adjust')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'Adjust stock or record damaged/expired write-off (auto-posts shrinkage/damage journal)' })
  adjust(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: AdjustStockDto,
  ) {
    return this.inventoryService.adjustStock(user, businessId, dto);
  }

  @Get('warehouses')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List active warehouses with SKU count, stock totals & valuation' })
  listWarehouses(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.inventoryService.listWarehouses(user.organizationId, businessId);
  }

  @Post('warehouses')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'Create an additional warehouse / dark-store / showroom hub' })
  createWarehouse(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateWarehouseDto,
  ) {
    return this.inventoryService.createWarehouse(user, businessId, dto);
  }

  @Post('transfers')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'Atomic inter-warehouse stock transfer preserving batch unit cost' })
  transfer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: TransferStockDto,
  ) {
    return this.inventoryService.transferStock(user, businessId, dto);
  }

  @Post('stock-audit')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'Submit physical cycle-count stock audit & auto-post inventory variances' })
  cycleAudit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CycleCountAuditDto,
  ) {
    return this.inventoryService.submitCycleCountAudit(user, businessId, dto);
  }
}
