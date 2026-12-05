import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  BillingInvoiceStatus,
  BillingProvider,
  Prisma,
  SaasPlanCode,
  SubscriptionStatus,
} from '@biznex/database';
import { evaluateQuotaUsage, SAAS_PLANS } from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { ConfirmSaasInvoiceDto, InitiateSaasCheckoutDto } from './saas.dto';
import {
  verifyBkashWebhookSignature,
  verifySslCommerzIpnSignature,
  verifyStripeWebhookSignature,
} from './billing-webhook.util';

function getDhakaMonthStart(): Date {
  const offsetMs = 6 * 60 * 60 * 1000;
  const dhaka = new Date(Date.now() + offsetMs);
  const startUtc =
    Date.UTC(dhaka.getUTCFullYear(), dhaka.getUTCMonth(), 1, 0, 0, 0, 0) - offsetMs;
  return new Date(startUtc);
}

@Injectable()
export class SaasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listPublicPlans() {
    return Object.values(SAAS_PLANS).filter((p) => p.isPublic);
  }

  /**
   * Ensures every Organization has a SaasSubscription row (auto-bootstraps INTERNAL_ENTERPRISE for legacy orgs).
   */
  async ensureSubscription(organizationId: string) {
    let sub = await this.prisma.client.saasSubscription.findUnique({
      where: { organizationId },
    });
    if (!sub) {
      const org = await this.prisma.client.organization.findUnique({
        where: { id: organizationId },
        select: { planTier: true },
      });
      const planKey = (
        org?.planTier && org.planTier in SAAS_PLANS
          ? org.planTier
          : 'INTERNAL_ENTERPRISE'
      ) as keyof typeof SAAS_PLANS;
      const plan = SAAS_PLANS[planKey];

      sub = await this.prisma.client.saasSubscription.create({
        data: {
          organizationId,
          planCode: plan.code as SaasPlanCode,
          status: SubscriptionStatus.ACTIVE,
          monthlyPricePoisha: plan.monthlyPricePoisha,
          maxBusinesses: plan.maxBusinesses,
          maxMonthlyOrders: plan.maxMonthlyOrders,
          maxStaffUsers: plan.maxStaffUsers,
          allowManufacturing: plan.allowManufacturing,
          allowB2bDealers: plan.allowB2bDealers,
          allowLandedCost: plan.allowLandedCost,
        },
      });
    }
    return sub;
  }

  async getSubscriptionOverview(organizationId: string) {
    const sub = await this.ensureSubscription(organizationId);
    const monthStart = getDhakaMonthStart();

    const [businessesUsed, staffUsed, monthlyOrdersUsed, invoices] =
      await Promise.all([
        this.prisma.client.business.count({
          where: { organizationId, isActive: true },
        }),
        this.prisma.client.user.count({
          where: { organizationId, isActive: true },
        }),
        this.prisma.client.order.count({
          where: { organizationId, createdAt: { gte: monthStart } },
        }),
        this.prisma.client.billingInvoice.findMany({
          where: { organizationId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ]);

    const planMeta =
      SAAS_PLANS[sub.planCode as keyof typeof SAAS_PLANS] ||
      SAAS_PLANS.INTERNAL_ENTERPRISE;

    return {
      subscription: sub,
      planMeta,
      quotas: {
        businesses: evaluateQuotaUsage(businessesUsed, sub.maxBusinesses),
        monthlyOrders: evaluateQuotaUsage(monthlyOrdersUsed, sub.maxMonthlyOrders),
        staffUsers: evaluateQuotaUsage(staffUsed, sub.maxStaffUsers),
      },
      invoices,
      availablePlans: this.listPublicPlans(),
    };
  }

  /**
   * P4: Live PostgreSQL Row-Level Security (RLS) coverage & SaaS Billing Webhook Telemetry.
   */
  async getSecurityAndWebhooksOverview(organizationId: string) {
    const [rls, webhookEvents] = await Promise.all([
      this.prisma.getRlsStatus(),
      this.prisma.client.billingWebhookEvent.findMany({
        where: { OR: [{ organizationId }, { organizationId: null }] },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    return {
      rls,
      gateways: [
        {
          provider: 'BKASH',
          webhookPath: '/api/v1/saas/webhooks/bkash',
          signatureHeader: 'X-Bkash-Signature (HMAC-SHA256)',
          configured: Boolean(process.env.BKASH_WEBHOOK_SECRET?.trim()),
        },
        {
          provider: 'SSLCOMMERZ',
          webhookPath: '/api/v1/saas/webhooks/sslcommerz',
          signatureHeader: 'verify_sign / verify_key (MD5 IPN)',
          configured: Boolean(process.env.SSLCOMMERZ_STORE_PASSWD?.trim()),
        },
        {
          provider: 'STRIPE',
          webhookPath: '/api/v1/saas/webhooks/stripe',
          signatureHeader: 'Stripe-Signature (t=...,v1=HMAC-SHA256)',
          configured: Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim()),
        },
      ],
      webhookEvents,
    };
  }

  /**
   * Quota Guard: invoked before creating a new business workspace.
   * INTERNAL_ENTERPRISE and ENTERPRISE have maxBusinesses = -1 (unlimited).
   */
  async assertBusinessQuota(organizationId: string): Promise<void> {
    const sub = await this.ensureSubscription(organizationId);
    if (sub.maxBusinesses < 0) return;

    const current = await this.prisma.client.business.count({
      where: { organizationId, isActive: true },
    });
    if (current >= sub.maxBusinesses) {
      throw new ForbiddenException(
        `Your current SaaS plan (${sub.planCode}) allows up to ${sub.maxBusinesses} active business workspace(s). Upgrade your plan in Mother → Plan & Billing.`,
      );
    }
  }

  /**
   * Initiates SaaS plan subscription checkout via bKash, SSLCommerz, Stripe, or Manual Bank.
   */
  async initiateCheckout(user: AuthenticatedUser, dto: InitiateSaasCheckoutDto) {
    const sub = await this.ensureSubscription(user.organizationId);
    const plan = SAAS_PLANS[dto.planCode];
    if (!plan || !plan.isPublic) {
      throw new BadRequestException('Invalid SaaS plan selected.');
    }

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    const invoiceNumber = `INV-SAAS-${stamp}-${suffix}`;
    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const gatewayInstructions: Record<BillingProvider, string> = {
      BKASH: `bKash Merchant Payment (Ref: ${invoiceNumber}) — Amount: ৳${plan.monthlyPriceBdt}. Auto-activates via /saas/webhooks/bkash or manual TrxID.`,
      SSLCOMMERZ: `SSLCommerz Checkout Session (TranID: ${invoiceNumber}) — Auto-activates via IPN /saas/webhooks/sslcommerz or manual TrxID.`,
      STRIPE: `Stripe Billing Checkout (Ref: ${invoiceNumber}) — Auto-activates via /saas/webhooks/stripe or manual TrxID.`,
      MANUAL_BANK: `Direct Bank / NPSB Transfer (Ref: ${invoiceNumber}) — Enter transfer reference to activate.`,
    };

    const invoice = await this.prisma.client.billingInvoice.create({
      data: {
        organizationId: user.organizationId,
        subscriptionId: sub.id,
        invoiceNumber,
        planCode: plan.code as SaasPlanCode,
        amountPoisha: plan.monthlyPricePoisha,
        currency: dto.provider === BillingProvider.STRIPE ? 'USD' : 'BDT',
        provider: dto.provider,
        status: BillingInvoiceStatus.PENDING,
        gatewayPaymentUrl: null,
        periodStart: now,
        periodEnd,
        note: dto.note?.trim() || gatewayInstructions[dto.provider],
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'SAAS_CHECKOUT_INITIATED',
      entityType: 'BillingInvoice',
      entityId: invoice.id,
      after: {
        invoiceNumber,
        planCode: plan.code,
        provider: dto.provider,
        amountPoisha: plan.monthlyPricePoisha,
      },
    });

    return {
      invoice,
      paymentInstruction: gatewayInstructions[dto.provider],
    };
  }

  /**
   * Shared atomic invoice settlement + subscription quota activation used by both
   * manual TrxID confirmation and live automated bKash/SSLCommerz/Stripe webhooks.
   */
  private async activateInvoiceAtomically(params: {
    invoiceId: string;
    organizationId: string;
    gatewayTrxId: string;
    note?: string | null;
    actorUserId?: string | null;
    source: 'MANUAL_CONFIRM' | 'WEBHOOK_BKASH' | 'WEBHOOK_SSLCOMMERZ' | 'WEBHOOK_STRIPE' | 'WEBHOOK_SANDBOX';
  }) {
    const invoice = await this.prisma.client.billingInvoice.findFirst({
      where: { id: params.invoiceId, organizationId: params.organizationId },
    });
    if (!invoice) throw new NotFoundException('Billing invoice not found.');
    if (invoice.status === BillingInvoiceStatus.PAID) {
      const sub = await this.ensureSubscription(params.organizationId);
      return { invoice, subscription: sub, alreadyPaid: true };
    }

    const plan = SAAS_PLANS[invoice.planCode as keyof typeof SAAS_PLANS];
    if (!plan) throw new BadRequestException('Plan metadata not found.');

    const updated = await this.prisma.withTenantContext(
      params.organizationId,
      async (tx) => {
        const paidInvoice = await tx.billingInvoice.update({
          where: { id: invoice.id },
          data: {
            status: BillingInvoiceStatus.PAID,
            gatewayTrxId: params.gatewayTrxId.trim(),
            paidAt: new Date(),
            note: params.note?.trim() || invoice.note,
          },
        });

        const sub = await tx.saasSubscription.update({
          where: { id: invoice.subscriptionId },
          data: {
            planCode: plan.code as SaasPlanCode,
            status: SubscriptionStatus.ACTIVE,
            monthlyPricePoisha: plan.monthlyPricePoisha,
            maxBusinesses: plan.maxBusinesses,
            maxMonthlyOrders: plan.maxMonthlyOrders,
            maxStaffUsers: plan.maxStaffUsers,
            allowManufacturing: plan.allowManufacturing,
            allowB2bDealers: plan.allowB2bDealers,
            allowLandedCost: plan.allowLandedCost,
            currentPeriodStart: invoice.periodStart,
            currentPeriodEnd: invoice.periodEnd,
          },
        });

        await tx.organization.update({
          where: { id: params.organizationId },
          data: { planTier: plan.code },
        });

        return { invoice: paidInvoice, subscription: sub, alreadyPaid: false };
      },
    );

    await this.audit.log({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId ?? null,
      action: 'SAAS_SUBSCRIPTION_ACTIVATED',
      entityType: 'SaasSubscription',
      entityId: updated.subscription.id,
      after: {
        source: params.source,
        planCode: plan.code,
        invoiceNumber: invoice.invoiceNumber,
        gatewayTrxId: params.gatewayTrxId.trim(),
      },
    });

    return updated;
  }

  /**
   * Confirms a pending SaaS billing invoice manually via TrxID.
   */
  async confirmInvoice(
    user: AuthenticatedUser,
    invoiceId: string,
    dto: ConfirmSaasInvoiceDto,
  ) {
    const res = await this.activateInvoiceAtomically({
      invoiceId,
      organizationId: user.organizationId,
      gatewayTrxId: dto.gatewayTrxId,
      note: dto.note,
      actorUserId: user.id,
      source: 'MANUAL_CONFIRM',
    });
    if (res.alreadyPaid) {
      throw new BadRequestException('Invoice is already marked PAID.');
    }
    return { invoice: res.invoice, subscription: res.subscription };
  }

  /**
   * Automated Stripe Webhook (`checkout.session.completed`, `invoice.paid`).
   */
  async handleStripeWebhook(params: {
    rawBody: string;
    signatureHeader?: string;
    payload: Record<string, unknown>;
  }) {
    const check = verifyStripeWebhookSignature({
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });

    const eventId =
      String(params.payload.id || '').trim() ||
      `stripe:anon:${randomBytes(6).toString('hex')}`;
    const eventType = String(params.payload.type || 'unknown');
    const dataObj = ((params.payload.data as Record<string, unknown> | undefined)
      ?.object || {}) as Record<string, unknown>;
    const meta = (dataObj.metadata || {}) as Record<string, unknown>;
    const invoiceNumber =
      String(meta.invoiceNumber || dataObj.client_reference_id || '').trim() || null;
    const gatewayTrxId =
      String(dataObj.payment_intent || dataObj.id || eventId).trim();

    if (!check.valid) {
      await this.prisma.client.billingWebhookEvent
        .create({
          data: {
            provider: BillingProvider.STRIPE,
            externalEventId: `rejected:${eventId}:${Date.now()}`,
            invoiceNumber,
            gatewayTrxId,
            eventType,
            signatureValid: false,
            processingStatus: 'REJECTED',
            summaryMessage: check.reason || 'Invalid Stripe signature',
            payloadJson: params.payload as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        })
        .catch(() => {});
      throw new UnauthorizedException(check.reason || 'Invalid Stripe signature');
    }

    const existing = await this.prisma.client.billingWebhookEvent.findUnique({
      where: { externalEventId: `stripe:${eventId}` },
    });
    if (existing) {
      return { ok: true, idempotent: true, eventId: existing.id };
    }

    const invoice = invoiceNumber
      ? await this.prisma.client.billingInvoice.findUnique({
          where: { invoiceNumber },
        })
      : null;

    const isPaidEvent =
      eventType === 'checkout.session.completed' ||
      eventType === 'invoice.paid' ||
      eventType === 'payment_intent.succeeded';

    let processingStatus = 'IGNORED';
    let summaryMessage = `Ignored Stripe event ${eventType}`;

    if (isPaidEvent && invoice) {
      await this.activateInvoiceAtomically({
        invoiceId: invoice.id,
        organizationId: invoice.organizationId,
        gatewayTrxId,
        note: `Auto-activated via Stripe webhook (${eventType})`,
        source: 'WEBHOOK_STRIPE',
      });
      processingStatus = 'PROCESSED';
      summaryMessage = `Activated ${invoice.planCode} via Stripe (${invoice.invoiceNumber})`;
    } else if (isPaidEvent && !invoice) {
      summaryMessage = `No matching BillingInvoice found for reference "${invoiceNumber || 'N/A'}"`;
    }

    const log = await this.prisma.client.billingWebhookEvent.create({
      data: {
        organizationId: invoice?.organizationId ?? null,
        provider: BillingProvider.STRIPE,
        externalEventId: `stripe:${eventId}`,
        invoiceNumber,
        gatewayTrxId,
        eventType,
        signatureValid: true,
        processingStatus,
        summaryMessage,
        payloadJson: params.payload as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });

    return { ok: true, idempotent: false, status: processingStatus, eventId: log.id };
  }

  /**
   * Automated SSLCommerz IPN Webhook (`VALID` / `VALIDATED`).
   */
  async handleSslCommerzWebhook(payload: Record<string, unknown>) {
    const check = verifySslCommerzIpnSignature({
      payload,
      storePasswd: process.env.SSLCOMMERZ_STORE_PASSWD,
    });

    const invoiceNumber = String(payload.tran_id || '').trim() || null;
    const gatewayTrxId =
      String(payload.val_id || payload.bank_tran_id || '').trim() || 'SSLC-IPN';
    const ipnStatus = String(payload.status || 'UNKNOWN').toUpperCase();
    const externalEventId = `sslc:${invoiceNumber || 'unknown'}:${gatewayTrxId}:${ipnStatus}`;

    if (!check.valid) {
      await this.prisma.client.billingWebhookEvent
        .create({
          data: {
            provider: BillingProvider.SSLCOMMERZ,
            externalEventId: `rejected:${externalEventId}:${Date.now()}`,
            invoiceNumber,
            gatewayTrxId,
            eventType: `IPN_${ipnStatus}`,
            signatureValid: false,
            processingStatus: 'REJECTED',
            summaryMessage: check.reason || 'Invalid SSLCommerz IPN signature',
            payloadJson: payload as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        })
        .catch(() => {});
      throw new UnauthorizedException(check.reason || 'Invalid SSLCommerz IPN signature');
    }

    const existing = await this.prisma.client.billingWebhookEvent.findUnique({
      where: { externalEventId },
    });
    if (existing) {
      return { ok: true, idempotent: true, eventId: existing.id };
    }

    const invoice = invoiceNumber
      ? await this.prisma.client.billingInvoice.findUnique({
          where: { invoiceNumber },
        })
      : null;

    let processingStatus = 'IGNORED';
    let summaryMessage = `SSLCommerz IPN status ${ipnStatus}`;

    if ((ipnStatus === 'VALID' || ipnStatus === 'VALIDATED') && invoice) {
      await this.activateInvoiceAtomically({
        invoiceId: invoice.id,
        organizationId: invoice.organizationId,
        gatewayTrxId,
        note: `Auto-activated via SSLCommerz IPN (${gatewayTrxId})`,
        source: 'WEBHOOK_SSLCOMMERZ',
      });
      processingStatus = 'PROCESSED';
      summaryMessage = `Activated ${invoice.planCode} via SSLCommerz IPN (${invoice.invoiceNumber})`;
    } else if ((ipnStatus === 'FAILED' || ipnStatus === 'CANCELLED') && invoice && invoice.status === BillingInvoiceStatus.PENDING) {
      await this.prisma.client.billingInvoice.update({
        where: { id: invoice.id },
        data: { status: BillingInvoiceStatus.FAILED },
      });
      processingStatus = 'PROCESSED';
      summaryMessage = `Marked ${invoice.invoiceNumber} FAILED from SSLCommerz IPN (${ipnStatus})`;
    }

    const log = await this.prisma.client.billingWebhookEvent.create({
      data: {
        organizationId: invoice?.organizationId ?? null,
        provider: BillingProvider.SSLCOMMERZ,
        externalEventId,
        invoiceNumber,
        gatewayTrxId,
        eventType: `IPN_${ipnStatus}`,
        signatureValid: true,
        processingStatus,
        summaryMessage,
        payloadJson: payload as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });

    return { ok: true, idempotent: false, status: processingStatus, eventId: log.id };
  }

  /**
   * Automated bKash Merchant Payment Webhook (`transactionStatus === 'Completed'`).
   */
  async handleBkashWebhook(params: {
    rawBody: string;
    signatureHeader?: string;
    payload: Record<string, unknown>;
  }) {
    const check = verifyBkashWebhookSignature({
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      secret: process.env.BKASH_WEBHOOK_SECRET,
    });

    const invoiceNumber =
      String(
        params.payload.merchantInvoiceNumber || params.payload.invoiceNumber || '',
      ).trim() || null;
    const gatewayTrxId =
      String(params.payload.trxID || params.payload.paymentID || '').trim() ||
      `BKS-${Date.now()}`;
    const txStatus = String(
      params.payload.transactionStatus || params.payload.status || 'UNKNOWN',
    );
    const externalEventId = `bkash:${gatewayTrxId}:${txStatus}`;

    if (!check.valid) {
      await this.prisma.client.billingWebhookEvent
        .create({
          data: {
            provider: BillingProvider.BKASH,
            externalEventId: `rejected:${externalEventId}:${Date.now()}`,
            invoiceNumber,
            gatewayTrxId,
            eventType: `BKASH_${txStatus.toUpperCase()}`,
            signatureValid: false,
            processingStatus: 'REJECTED',
            summaryMessage: check.reason || 'Invalid bKash webhook signature',
            payloadJson: params.payload as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
        })
        .catch(() => {});
      throw new UnauthorizedException(check.reason || 'Invalid bKash webhook signature');
    }

    const existing = await this.prisma.client.billingWebhookEvent.findUnique({
      where: { externalEventId },
    });
    if (existing) {
      return { ok: true, idempotent: true, eventId: existing.id };
    }

    const invoice = invoiceNumber
      ? await this.prisma.client.billingInvoice.findUnique({
          where: { invoiceNumber },
        })
      : null;

    let processingStatus = 'IGNORED';
    let summaryMessage = `bKash webhook status ${txStatus}`;

    if (txStatus.toLowerCase() === 'completed' && invoice) {
      await this.activateInvoiceAtomically({
        invoiceId: invoice.id,
        organizationId: invoice.organizationId,
        gatewayTrxId,
        note: `Auto-activated via bKash Webhook (${gatewayTrxId})`,
        source: 'WEBHOOK_BKASH',
      });
      processingStatus = 'PROCESSED';
      summaryMessage = `Activated ${invoice.planCode} via bKash (${invoice.invoiceNumber})`;
    }

    const log = await this.prisma.client.billingWebhookEvent.create({
      data: {
        organizationId: invoice?.organizationId ?? null,
        provider: BillingProvider.BKASH,
        externalEventId,
        invoiceNumber,
        gatewayTrxId,
        eventType: `BKASH_${txStatus.toUpperCase()}`,
        signatureValid: true,
        processingStatus,
        summaryMessage,
        payloadJson: params.payload as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });

    return { ok: true, idempotent: false, status: processingStatus, eventId: log.id };
  }

  /**
   * Sandbox Webhook Simulator (for SuperAdmin/Owner testing before live gateway keys are mounted).
   */
  async simulateGatewayWebhook(user: AuthenticatedUser, invoiceId: string) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException(
        'Only Organization Super Admin can run sandbox billing webhook simulation.',
      );
    }
    const invoice = await this.prisma.client.billingInvoice.findFirst({
      where: { id: invoiceId, organizationId: user.organizationId },
    });
    if (!invoice) throw new NotFoundException('Billing invoice not found.');
    if (invoice.status === BillingInvoiceStatus.PAID) {
      throw new BadRequestException('Invoice is already PAID.');
    }

    const simTrxId = `SIM-${invoice.provider}-${randomBytes(4).toString('hex').toUpperCase()}`;
    const res = await this.activateInvoiceAtomically({
      invoiceId: invoice.id,
      organizationId: user.organizationId,
      gatewayTrxId: simTrxId,
      note: `Sandbox webhook simulation (${invoice.provider})`,
      actorUserId: user.id,
      source: 'WEBHOOK_SANDBOX',
    });

    const eventLog = await this.prisma.client.billingWebhookEvent.create({
      data: {
        organizationId: user.organizationId,
        provider: invoice.provider,
        externalEventId: `sandbox:${invoice.invoiceNumber}:${simTrxId}`,
        invoiceNumber: invoice.invoiceNumber,
        gatewayTrxId: simTrxId,
        eventType: `SANDBOX_${invoice.provider}_PAID`,
        signatureValid: true,
        processingStatus: 'PROCESSED',
        summaryMessage: `Sandbox webhook activated ${invoice.planCode} (${invoice.invoiceNumber})`,
        payloadJson: {
          simulated: true,
          provider: invoice.provider,
          invoiceNumber: invoice.invoiceNumber,
          gatewayTrxId: simTrxId,
        } as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });

    return { ...res, webhookEvent: eventLog };
  }
}
