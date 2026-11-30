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
import { MobileService } from './mobile.service';
import { MobileBarcodeQuickActionDto } from './mobile.dto';

@ApiTags('Mobile Android / iOS App Companion API')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('mobile')
export class MobileController {
  constructor(private readonly mobileService: MobileService) {}

  @Get('bootstrap')
  @ApiOperation({ summary: 'Single-roundtrip mobile app bootstrap (profile, org, businesses & feature flags)' })
  bootstrap(@CurrentUser() user: AuthenticatedUser) {
    return this.mobileService.getBootstrap(user);
  }

  @Get('owner-pulse')
  @RequirePermissions('mother:view')
  @ApiOperation({ summary: 'Compact Owner Pulse payload for Android Mother Dashboard home widget' })
  ownerPulse(@CurrentUser() user: AuthenticatedUser) {
    return this.mobileService.getOwnerPulse(user);
  }

  @Get('businesses/:businessId/barcode/:code')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Ultra-fast Android Warehouse Barcode Scanner lookup (SKU, barcode, or parcel tracking)' })
  lookupBarcode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('code') code: string,
  ) {
    return this.mobileService.lookupBarcode(
      user.organizationId,
      businessId,
      code,
    );
  }

  @Post('businesses/:businessId/barcode/quick-action')
  @RequirePermissions('inventory:write')
  @ApiOperation({ summary: 'One-tap Android Warehouse Scanner action (Receive Stock, Damage Write-off, Mark Packed)' })
  quickAction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: MobileBarcodeQuickActionDto,
  ) {
    return this.mobileService.executeBarcodeAction(user, businessId, dto);
  }
}
