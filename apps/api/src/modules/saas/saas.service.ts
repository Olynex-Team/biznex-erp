import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BillingInvoiceStatus,
  BillingProvider,
  SaasPlanCode,
  SubscriptionStatus,
} from '@biznex/database';
import { evaluateQuotaUsage, SAAS_PLANS } from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { ConfirmSaasInvoiceDto, InitiateSaasCheckoutDto } from './saas.dto';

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

    // Build provider checkout instruction / URL (sandbox-safe when live gateway keys are unset)
    const gatewayInstructions: Record<BillingProvider, string> = {
      BKASH: `bKash Merchant Payment (Ref: ${invoiceNumber}) — Amount: ৳${plan.monthlyPriceBdt}. Enter TrxID to activate immediately.`,
      SSLCOMMERZ: `SSLCommerz Checkout Session (TranID: ${invoiceNumber}) — Cards / bKash / Nagad / Rocket.`,
      STRIPE: `Stripe Billing Checkout (Session: ${invoiceNumber}) — International Visa/Mastercard.`,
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
   * Confirms a pending SaaS billing invoice (gateway callback or manual TrxID confirmation)
   * and immediately upgrades/extends the Organization's subscription quotas.
   */
  async confirmInvoice(
    user: AuthenticatedUser,
    invoiceId: string,
    dto: ConfirmSaasInvoiceDto,
  ) {
    const invoice = await this.prisma.client.billingInvoice.findFirst({
      where: { id: invoiceId, organizationId: user.organizationId },
    });
    if (!invoice) throw new NotFoundException('Billing invoice not found.');
    if (invoice.status === BillingInvoiceStatus.PAID) {
      throw new BadRequestException('Invoice is already marked PAID.');
    }

    const plan = SAAS_PLANS[invoice.planCode as keyof typeof SAAS_PLANS];
    if (!plan) throw new BadRequestException('Plan metadata not found.');

    const updated = await this.prisma.client.$transaction(async (tx) => {
      const paidInvoice = await tx.billingInvoice.update({
        where: { id: invoice.id },
        data: {
          status: BillingInvoiceStatus.PAID,
          gatewayTrxId: dto.gatewayTrxId.trim(),
          paidAt: new Date(),
          note: dto.note?.trim() || invoice.note,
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
        where: { id: user.organizationId },
        data: { planTier: plan.code },
      });

      return { invoice: paidInvoice, subscription: sub };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'SAAS_SUBSCRIPTION_ACTIVATED',
      entityType: 'SaasSubscription',
      entityId: updated.subscription.id,
      after: {
        planCode: plan.code,
        invoiceNumber: invoice.invoiceNumber,
        gatewayTrxId: dto.gatewayTrxId.trim(),
      },
    });

    return updated;
  }
}
