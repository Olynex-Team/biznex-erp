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
import { SaasService } from './saas.service';
import { ConfirmSaasInvoiceDto, InitiateSaasCheckoutDto } from './saas.dto';

@ApiTags('SaaS Plans, Quotas & Billing')
@Controller('saas')
export class SaasController {
  constructor(private readonly saasService: SaasService) {}

  @Get('plans')
  @ApiOperation({ summary: 'Public catalog of Biznex ERP SaaS subscription plans & BDT pricing' })
  listPlans() {
    return this.saasService.listPublicPlans();
  }

  @Get('subscription')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('mother:view')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Current tenant plan, live quota utilization (businesses/orders/staff) & invoices' })
  getSubscription(@CurrentUser() user: AuthenticatedUser) {
    return this.saasService.getSubscriptionOverview(user.organizationId);
  }

  @Post('checkout')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('mother:view')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Initiate SaaS plan checkout via bKash, SSLCommerz, Stripe, or Bank' })
  checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: InitiateSaasCheckoutDto,
  ) {
    return this.saasService.initiateCheckout(user, dto);
  }

  @Post('invoices/:invoiceId/confirm')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('mother:view')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Confirm payment TrxID and activate/upgrade Organization SaaS plan' })
  confirmInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('invoiceId') invoiceId: string,
    @Body() dto: ConfirmSaasInvoiceDto,
  ) {
    return this.saasService.confirmInvoice(user, invoiceId, dto);
  }
}
