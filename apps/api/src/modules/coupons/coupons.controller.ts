import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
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
import { CouponsService } from './coupons.service';
import { CreateCouponDto, UpdateCouponDto, ValidateCouponDto } from './coupons.dto';

@ApiTags('Coupons & Promo Engine')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('businesses/:businessId/coupons')
export class CouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  @Get()
  @RequirePermissions('marketing:read')
  @ApiOperation({ summary: 'List coupon codes & redemption telemetry for this business' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
  ) {
    return this.couponsService.list(user.organizationId, businessId);
  }

  @Post()
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Create a coupon code (Percentage, Flat, or Free Shipping)' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: CreateCouponDto,
  ) {
    return this.couponsService.create(user, businessId, dto);
  }

  @Post('validate')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Validate a coupon code against subtotal, customer phone & products' })
  validate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Body() dto: ValidateCouponDto,
  ) {
    return this.couponsService.validateCoupon(user.organizationId, businessId, dto);
  }

  @Patch(':couponId')
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Update coupon limits, dates, or active status' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('couponId') couponId: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.couponsService.update(user, businessId, couponId, dto);
  }

  @Delete(':couponId')
  @RequirePermissions('marketing:write')
  @ApiOperation({ summary: 'Delete a coupon code' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('businessId') businessId: string,
    @Param('couponId') couponId: string,
  ) {
    return this.couponsService.remove(user, businessId, couponId);
  }
}
