import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/auth/auth.decorators';
import { PermissionsGuard } from '../../common/auth/permissions.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SaasService } from './saas.service';
import { ConfirmSaasInvoiceDto, InitiateSaasCheckoutDto } from './saas.dto';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@ApiTags('SaaS Plans, Quotas, Webhooks & Multi-Tenant Security')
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

  @Get('security/overview')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('mother:view')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Live PostgreSQL Row-Level Security (RLS) tenant coverage & SaaS billing webhook telemetry',
  })
  getSecurityOverview(@CurrentUser() user: AuthenticatedUser) {
    return this.saasService.getSecurityAndWebhooksOverview(user.organizationId);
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

  @Post('invoices/:invoiceId/simulate-webhook')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('mother:view')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Sandbox-test automated billing webhook settlement for a pending SaaS invoice (Super Admin only)',
  })
  simulateWebhook(
    @CurrentUser() user: AuthenticatedUser,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.saasService.simulateGatewayWebhook(user, invoiceId);
  }

  // ---- Automated Payment Gateway Webhooks (Public, Signature-Verified, Idempotent) ----

  @Post('webhooks/stripe')
  @ApiOperation({ summary: 'Automated Stripe Billing Webhook receiver (Stripe-Signature HMAC-SHA256)' })
  handleStripeWebhook(
    @Req() req: RawBodyRequest,
    @Headers('stripe-signature') signatureHeader: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body || {});
    return this.saasService.handleStripeWebhook({
      rawBody,
      signatureHeader,
      payload: body || {},
    });
  }

  @Post('webhooks/sslcommerz')
  @ApiOperation({ summary: 'Automated SSLCommerz IPN Webhook receiver (MD5 verify_sign validation)' })
  handleSslCommerzWebhook(@Body() body: Record<string, unknown>) {
    return this.saasService.handleSslCommerzWebhook(body || {});
  }

  @Post('webhooks/bkash')
  @ApiOperation({ summary: 'Automated bKash Merchant Webhook receiver (X-Bkash-Signature HMAC-SHA256)' })
  handleBkashWebhook(
    @Req() req: RawBodyRequest,
    @Headers('x-bkash-signature') signatureHeader: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body || {});
    return this.saasService.handleBkashWebhook({
      rawBody,
      signatureHeader,
      payload: body || {},
    });
  }
}
