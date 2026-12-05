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
import { AssetsService } from './assets.service';
import {
  AllocateCapexRecoveryDto,
  CreateAssetMaintenanceDto,
  CreateFixedAssetDto,
  DisposeFixedAssetDto,
  RunDepreciationDto,
} from './assets.dto';

@ApiTags('Fixed Assets & Depreciation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/assets')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) {}

  @Get()
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List Fixed Assets register with Net Book Value and monthly depreciation rates' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.assetsService.listAssets(user.organizationId, businessId);
  }

  @Get('payback-summary')
  @RequirePermissions('accounting:read')
  @ApiOperation({
    summary: 'Get CAPEX investment payback progress, Operating Profit (EBITDA) & percentage reserve summary',
  })
  paybackSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Query('periodMonth') periodMonth?: string,
  ) {
    return this.assetsService.getPaybackSummary(
      user.organizationId,
      businessId,
      periodMonth,
    );
  }

  @Post('recovery/allocate')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Lock/record a monthly CAPEX payback reserve allocation' })
  allocateRecovery(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: AllocateCapexRecoveryDto,
  ) {
    return this.assetsService.allocateCapexRecovery(user, businessId, dto);
  }

  @Post()
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Register a Fixed Asset (auto-posts Dr 1500 Fixed Assets / Cr Bank, Cash, AP, or Equity)' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateFixedAssetDto,
  ) {
    return this.assetsService.createAsset(user, businessId, dto);
  }

  @Post('depreciate')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Run idempotent monthly Straight-Line Depreciation (Dr 6600 / Cr 1510)' })
  runDepreciation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: RunDepreciationDto,
  ) {
    return this.assetsService.runMonthlyDepreciation(user, businessId, dto);
  }

  @Post(':assetId/dispose')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Dispose or sell a fixed asset with atomic gain/loss double-entry journal' })
  disposeAsset(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('assetId') assetId: string,
    @Body() dto: DisposeFixedAssetDto,
  ) {
    return this.assetsService.disposeAsset(user, businessId, assetId, dto);
  }

  @Get(':assetId/maintenance')
  @RequirePermissions('accounting:read')
  @ApiOperation({ summary: 'List maintenance & servicing logs for a fixed asset' })
  listMaintenance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('assetId') assetId: string,
  ) {
    return this.assetsService.listAssetMaintenance(
      user.organizationId,
      businessId,
      assetId,
    );
  }

  @Post(':assetId/maintenance')
  @RequirePermissions('accounting:post')
  @ApiOperation({ summary: 'Log fixed asset maintenance/servicing (auto-posts Dr 6500 / Cr Cash/Bank)' })
  logMaintenance(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('assetId') assetId: string,
    @Body() dto: CreateAssetMaintenanceDto,
  ) {
    return this.assetsService.logAssetMaintenance(user, businessId, assetId, dto);
  }
}
