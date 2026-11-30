import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
import { CreateFixedAssetDto, RunDepreciationDto } from './assets.dto';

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
}
