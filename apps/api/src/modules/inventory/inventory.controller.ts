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
import { AdjustStockDto, ReceiveStockDto } from './inventory.dto';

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
}
