import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AbandonedStatus,
  CourierProvider,
  FraudRiskStatus,
  JournalSourceType,
  OrderSource,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReturnInspectionStatus,
  ShipmentStatus,
} from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  calculateBdVat,
  calculateParcelWeightGrams,
  getCancelReasonLabel,
  hasPermission,
  isValidOrderTransition,
  normalizeBdPhone,
  parseOperationalSettings,
  UserRole,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { QueueProducerService } from '../../common/queues/queue-producer.service';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import { SmsService } from '../notifications/sms.service';
import {
  AddOrderNoteDto,
  BulkUpdateOrderStatusDto,
  CreateManualOrderDto,
  CreateOrderExchangeDto,
  CreateOrderRefundDto,
  CreatePosSaleDto,
  OrderItemInputDto,
  UpdateOrderDto,
  UpdateOrderStatusDto,
} from './orders.dto';

function getDhakaDayStart(daysAgo = 0): Date {
  // Asia/Dhaka is permanently UTC+6 (no DST)
  const offsetMs = 6 * 60 * 60 * 1000;
  const nowDhaka = new Date(Date.now() + offsetMs);
  nowDhaka.setUTCHours(0, 0, 0, 0);
  nowDhaka.setUTCDate(nowDhaka.getUTCDate() - daysAgo);
  return new Date(nowDhaka.getTime() - offsetMs);
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
    @Optional() private readonly smsService?: SmsService,
    @Optional() private readonly queues?: QueueProducerService,
  ) {}

  private getAdvancePaymentAccountCode(method: PaymentMethod): string {
    if (method === PaymentMethod.CASH) return '1000';
    if (method === PaymentMethod.BANK) return '1010';
    return '1020';
  }

  private async hydrateOrdersWithCachedFraud<
    T extends { businessId: string; normalizedPhone: string },
  >(organizationId: string, orders: T[]) {
    const phones = [...new Set(orders.map((o) => o.normalizedPhone).filter(Boolean))];
    if (phones.length === 0) {
      return orders.map((o) => ({ ...o, cachedFraud: null }));
    }

    const [scores, blacklist] = await Promise.all([
      this.prisma.client.fraudScoreCache.findMany({
        where: { organizationId, normalizedPhone: { in: phones } },
      }),
      this.prisma.client.fraudBlacklistEntry.findMany({
        where: { organizationId, normalizedPhone: { in: phones }, isActive: true },
        select: { normalizedPhone: true, businessId: true, severity: true, reason: true },
      }),
    ]);

    const scoreMap = new Map(scores.map((s) => [s.normalizedPhone, s]));
    const blacklistMap = new Map<
      string,
      Array<{ businessId: string | null; severity: string; reason: string }>
    >();
    for (const b of blacklist) {
      const list = blacklistMap.get(b.normalizedPhone) || [];
      list.push(b);
      blacklistMap.set(b.normalizedPhone, list);
    }

    return orders.map((o) => {
      const sc = scoreMap.get(o.normalizedPhone);
      const blMatches = (blacklistMap.get(o.normalizedPhone) || []).filter(
        (b) => b.businessId === null || b.businessId === o.businessId,
      );
      return {
        ...o,
        cachedFraud:
          sc || blMatches.length > 0
            ? {
                totalParcels: sc?.totalParcels ?? 0,
                totalDelivered: sc?.totalDelivered ?? 0,
                totalCancelled: sc?.totalCancelled ?? 0,
                successRatePct: sc?.successRatePct ?? null,
                checkedAt: sc?.checkedAt ?? null,
                blacklisted: blMatches.length > 0,
                blacklistSeverity: blMatches[0]?.severity ?? null,
                blacklistReason: blMatches[0]?.reason ?? null,
              }
            : null,
      };
    });
  }

  async listOrders(
    organizationId: string,
    businessId: string,
    query: {
      page?: number;
      limit?: number;
      status?: string;
      source?: string;
      fraudStatus?: string;
      dateFilter?: string;
      search?: string;
      productId?: string;
      sku?: string;
      assignedToId?: string;
      paymentStatus?: string;
      courierProvider?: string;
    },
  ) {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));

    const where: Prisma.OrderWhereInput = { organizationId, businessId };

    if (query.status && query.status !== 'ALL') {
      where.status = query.status as OrderStatus;
    }
    if (query.source && query.source !== 'ALL') {
      where.source = query.source as OrderSource;
    }
    if (query.fraudStatus && query.fraudStatus !== 'ALL') {
      where.fraudStatus = query.fraudStatus as FraudRiskStatus;
    }
    if (query.paymentStatus && query.paymentStatus !== 'ALL') {
      where.paymentStatus = query.paymentStatus as PaymentStatus;
    }
    if (query.assignedToId && query.assignedToId !== 'ALL') {
      where.assignedToId =
        query.assignedToId === 'UNASSIGNED' ? null : query.assignedToId;
    }
    if (query.courierProvider && query.courierProvider !== 'ALL') {
      where.shipment = { provider: query.courierProvider as CourierProvider };
    }
    if (query.productId && query.productId !== 'ALL') {
      where.items = { some: { variant: { productId: query.productId } } };
    } else if (query.sku && query.sku !== 'ALL') {
      where.items = { some: { sku: query.sku } };
    }

    if (query.dateFilter && query.dateFilter !== 'ALL') {
      if (query.dateFilter === 'TODAY') {
        where.createdAt = { gte: getDhakaDayStart(0) };
      } else if (query.dateFilter === 'YESTERDAY') {
        where.createdAt = {
          gte: getDhakaDayStart(1),
          lt: getDhakaDayStart(0),
        };
      } else if (query.dateFilter === 'LAST7DAYS') {
        where.createdAt = { gte: getDhakaDayStart(6) };
      } else if (query.dateFilter === 'THIS_MONTH') {
        const start = getDhakaDayStart(0);
        start.setUTCDate(1);
        where.createdAt = { gte: start };
      }
    }

    const search = query.search?.trim();
    if (search) {
      const normalized = normalizeBdPhone(search);
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search } },
        ...(normalized ? [{ normalizedPhone: { contains: normalized } }] : []),
        { customerAddress: { contains: search, mode: 'insensitive' } },
        { transactionId: { contains: search, mode: 'insensitive' } },
        { shipment: { trackingCode: { contains: search, mode: 'insensitive' } } },
        { shipment: { consignmentId: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [rawItems, total, statusGroups] = await Promise.all([
      this.prisma.client.order.findMany({
        where,
        include: {
          items: true,
          shipment: true,
          assignedTo: { select: { id: true, fullName: true } },
          notes: {
            orderBy: { createdAt: 'desc' },
            take: 3,
            include: { author: { select: { fullName: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.client.order.count({ where }),
      this.prisma.client.order.groupBy({
        by: ['status'],
        where: { organizationId, businessId },
        _count: { _all: true },
      }),
    ]);

    const items = await this.hydrateOrdersWithCachedFraud(organizationId, rawItems);

    const funnelCounts: Record<string, number> = {};
    for (const g of statusGroups) {
      funnelCounts[g.status] = g._count._all;
    }

    return { items, total, page, limit, funnelCounts };
  }

  async getOrderById(
    organizationId: string,
    businessId: string,
    orderId: string,
  ) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId, businessId },
      include: {
        items: {
          include: {
            variant: { select: { sku: true, barcode: true, variantName: true } },
          },
        },
        notes: {
          orderBy: { createdAt: 'desc' },
          include: { author: { select: { id: true, fullName: true } } },
        },
        shipment: true,
        returnInspections: true,
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            creditLimitPoisha: true,
            tags: true,
          },
        },
        refunds: {
          orderBy: { refundDate: 'desc' },
          include: { createdBy: { select: { id: true, fullName: true } } },
        },
        parentOrder: {
          select: {
            id: true,
            orderNumber: true,
            status: true,
            totalPoisha: true,
          },
        },
        exchangeOrders: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            status: true,
            totalPoisha: true,
            createdAt: true,
          },
        },
        business: {
          select: {
            name: true,
            phone: true,
            address: true,
            buildingInfo: true,
            invoicePrefix: true,
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found.');
    return order;
  }

  /**
   * Shared Omnichannel Order Creation Engine:
   * Used by Manual Order Form, Website Connector API, and Abandoned Checkout recovery.
   */
  async createOrderInternal(params: {
    organizationId: string;
    businessId: string;
    actorUserId?: string;
    externalOrderId?: string;
    parentOrderId?: string;
    source: OrderSource;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    district?: string;
    upazila?: string;
    customerIp?: string;
    customerNote?: string;
    items: OrderItemInputDto[];
    deliveryChargeBdt: number;
    discountBdt: number;
    paymentMethod: PaymentMethod;
    paymentStatus?: PaymentStatus;
    transactionId?: string;
    couponCode?: string;
    parcelWeightGrams?: number;
    advancePaidBdt: number;
    attribution?: {
      utmSource?: string;
      utmMedium?: string;
      utmCampaign?: string;
      utmContent?: string;
      fbclid?: string;
      landingPage?: string;
    };
  }) {
    // Idempotency check for Website Connector retries
    if (params.externalOrderId) {
      const existing = await this.prisma.client.order.findUnique({
        where: {
          businessId_externalOrderId: {
            businessId: params.businessId,
            externalOrderId: params.externalOrderId,
          },
        },
        include: { items: true },
      });
      if (existing) {
        return { order: existing, deduplicated: true };
      }
    }

    const normalizedPhone =
      normalizeBdPhone(params.customerPhone) ||
      params.customerPhone.replace(/[^\d]/g, '');

    // Resolve variants by variantId or SKU
    const skus = params.items.map((i) => i.sku.trim().toUpperCase());
    const variantIds = params.items
      .map((i) => i.variantId)
      .filter((id): id is string => Boolean(id));

    const matchedVariants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        OR: [
          { sku: { in: skus } },
          ...(variantIds.length > 0 ? [{ id: { in: variantIds } }] : []),
        ],
      },
      include: {
        product: { select: { sourcingMode: true } },
      },
    });
    const byId = new Map(matchedVariants.map((v) => [v.id, v]));
    const bySku = new Map(matchedVariants.map((v) => [v.sku, v]));

    // Anti-fraud & business operational rules: Blacklist + BDCourier cache + configurable Duplicate Guard
    const businessRecord = await this.prisma.client.business.findFirst({
      where: { id: params.businessId, organizationId: params.organizationId },
      select: { operationalSettings: true },
    });
    const opSettings = parseOperationalSettings(businessRecord?.operationalSettings);
    const dupCutoff = new Date(
      Date.now() - Math.max(1, opSettings.duplicateWindowHours) * 60 * 60 * 1000,
    );

    const [blacklistMatches, cachedScore, recentDuplicate] = await Promise.all([
      this.prisma.client.fraudBlacklistEntry.findMany({
        where: {
          organizationId: params.organizationId,
          normalizedPhone,
          isActive: true,
        },
      }),
      this.prisma.client.fraudScoreCache.findUnique({
        where: {
          organizationId_normalizedPhone: {
            organizationId: params.organizationId,
            normalizedPhone,
          },
        },
      }),
      this.prisma.client.order.findFirst({
        where: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          normalizedPhone,
          status: { notIn: [OrderStatus.CANCELLED] },
          createdAt: { gte: dupCutoff },
        },
        select: { id: true, orderNumber: true },
      }),
    ]);

    let fraudStatus: FraudRiskStatus = FraudRiskStatus.SAFE;
    const isDirectBlocked = blacklistMatches.some(
      (b) =>
        b.severity === 'BLOCKED' &&
        (b.businessId === null || b.businessId === params.businessId),
    );
    if (isDirectBlocked) {
      fraudStatus = FraudRiskStatus.BLOCKED;
    } else if (blacklistMatches.length > 0) {
      fraudStatus = FraudRiskStatus.WARNING;
    } else if (
      cachedScore &&
      cachedScore.totalParcels >= 3 &&
      cachedScore.successRatePct !== null
    ) {
      if (cachedScore.successRatePct < opSettings.fraudAutoRiskThresholdPct) {
        fraudStatus = FraudRiskStatus.RISK;
      } else if (cachedScore.successRatePct < 80) {
        fraudStatus = FraudRiskStatus.WARNING;
      }
    }

    // Calculate financials in integer poisha
    let subtotalPoisha = 0n;
    const itemCreates = params.items.map((item) => {
      const upperSku = item.sku.trim().toUpperCase();
      const matched =
        (item.variantId ? byId.get(item.variantId) : undefined) ||
        bySku.get(upperSku);
      const unitPricePoisha = bdtToPoisha(item.unitPriceBdt);
      const lineTotalPoisha = unitPricePoisha * BigInt(item.quantity);
      subtotalPoisha += lineTotalPoisha;

      return {
        organizationId: params.organizationId,
        businessId: params.businessId,
        variantId: matched?.id ?? null,
        sku: matched?.sku ?? upperSku,
        title: item.title.trim(),
        variantLabel: item.variantLabel?.trim() || matched?.variantName || null,
        quantity: item.quantity,
        unitPricePoisha,
        unitCostPoisha: matched?.defaultCostPoisha ?? 0n,
        lineTotalPoisha,
        mtoSpec: item.mtoSpec
          ? (item.mtoSpec as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      };
    });

    const deliveryChargePoisha = bdtToPoisha(params.deliveryChargeBdt || 0);
    const discountPoisha = bdtToPoisha(params.discountBdt || 0);
    const totalPoisha =
      subtotalPoisha + deliveryChargePoisha > discountPoisha
        ? subtotalPoisha + deliveryChargePoisha - discountPoisha
        : 0n;
    const advancePaidPoisha = bdtToPoisha(params.advancePaidBdt || 0);
    const codAmountPoisha =
      totalPoisha > advancePaidPoisha ? totalPoisha - advancePaidPoisha : 0n;

    const computedWeightGrams =
      params.parcelWeightGrams && params.parcelWeightGrams > 0
        ? params.parcelWeightGrams
        : calculateParcelWeightGrams(
            params.items.map((item) => {
              const upperSku = item.sku.trim().toUpperCase();
              const matched =
                (item.variantId ? byId.get(item.variantId) : undefined) ||
                bySku.get(upperSku);
              return { weightGrams: matched?.weightGrams ?? null, quantity: item.quantity };
            }),
          );

    const paymentStatus: PaymentStatus =
      params.paymentStatus ||
      (advancePaidPoisha >= totalPoisha && totalPoisha > 0n
        ? PaymentStatus.PAID
        : advancePaidPoisha > 0n
          ? PaymentStatus.PARTIAL
          : PaymentStatus.UNPAID);

    const order = await this.prisma.client.$transaction(async (tx) => {
      const biz = await tx.business.update({
        where: { id: params.businessId },
        data: { orderSequence: { increment: 1 } },
        select: { invoicePrefix: true, orderSequence: true },
      });
      const year = new Date().getUTCFullYear();
      const orderNumber = `${biz.invoicePrefix}-${year}-${String(biz.orderSequence).padStart(5, '0')}`;

      let customerId: string | null = null;
      if (normalizedPhone && normalizedPhone !== '01000000000') {
        const customer = await tx.customer.upsert({
          where: {
            businessId_normalizedPhone: {
              businessId: params.businessId,
              normalizedPhone,
            },
          },
          create: {
            organizationId: params.organizationId,
            businessId: params.businessId,
            normalizedPhone,
            name: params.customerName.trim(),
            phone: params.customerPhone.trim(),
            address: params.customerAddress.trim(),
            district: params.district?.trim() || null,
            upazila: params.upazila?.trim() || null,
          },
          update: {
            name: params.customerName.trim(),
            phone: params.customerPhone.trim(),
            address: params.customerAddress.trim(),
            ...(params.district?.trim() ? { district: params.district.trim() } : {}),
            ...(params.upazila?.trim() ? { upazila: params.upazila.trim() } : {}),
          },
          select: { id: true },
        });
        customerId = customer.id;
      }

      const createdOrder = await tx.order.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          customerId,
          parentOrderId: params.parentOrderId ?? null,
          orderNumber,
          externalOrderId: params.externalOrderId ?? null,
          source: params.source,
          status: OrderStatus.PENDING,
          isOfflineSale: false,
          customerName: params.customerName.trim(),
          customerPhone: params.customerPhone.trim(),
          normalizedPhone,
          customerAddress: params.customerAddress.trim(),
          district: params.district?.trim() || null,
          upazila: params.upazila?.trim() || null,
          customerIp: params.customerIp ?? null,
          customerNote: params.customerNote?.trim() || null,
          subtotalPoisha,
          deliveryChargePoisha,
          discountPoisha,
          couponCode: params.couponCode?.trim().toUpperCase() || null,
          totalPoisha,
          advancePaidPoisha,
          codAmountPoisha,
          duePoisha: 0n,
          parcelWeightGrams: computedWeightGrams,
          paymentMethod: params.paymentMethod,
          paymentStatus,
          transactionId: params.transactionId?.trim() || null,
          fraudStatus,
          fraudSuccessRatePct: cachedScore?.successRatePct ?? null,
          fraudTotalParcels: cachedScore?.totalParcels ?? null,
          isDuplicateFlagged: Boolean(recentDuplicate),
          utmSource: params.attribution?.utmSource ?? null,
          utmMedium: params.attribution?.utmMedium ?? null,
          utmCampaign: params.attribution?.utmCampaign ?? null,
          utmContent: params.attribution?.utmContent ?? null,
          fbclid: params.attribution?.fbclid ?? null,
          landingPage: params.attribution?.landingPage ?? null,
          createdById: params.actorUserId ?? null,
          items: { create: itemCreates },
        },
        include: { items: true },
      });

      // Phase 2: Auto-spawn Make-to-Order (MTO) custom shop-floor tickets for MAKE_TO_ORDER items
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      for (const item of createdOrder.items) {
        const matched = item.variantId ? byId.get(item.variantId) : undefined;
        const isMto =
          matched?.product?.sourcingMode === 'MAKE_TO_ORDER' ||
          (item.mtoSpec !== null && item.mtoSpec !== undefined);
        if (isMto) {
          const suffix = randomBytes(2).toString('hex').toUpperCase();
          await tx.mtoJobTicket.create({
            data: {
              organizationId: params.organizationId,
              businessId: params.businessId,
              jobNumber: `MTO-${biz.invoicePrefix}-${stamp}-${suffix}`,
              orderId: createdOrder.id,
              orderItemId: item.id,
              customerId,
              variantId: item.variantId,
              title: `${item.title} (${createdOrder.orderNumber})`,
              quantity: item.quantity,
              specsJson: item.mtoSpec
                ? (item.mtoSpec as Prisma.InputJsonValue)
                : Prisma.JsonNull,
              createdById: params.actorUserId ?? null,
              note: params.customerNote?.trim() || null,
            },
          });
        }
      }

      // Post Customer Advance Deposit liability immediately on cash/MFS receipt (Dr Cash/Bank/MFS -> Cr 2200)
      if (advancePaidPoisha > 0n) {
        const payAccount = this.getAdvancePaymentAccountCode(params.paymentMethod);
        await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: params.organizationId,
          businessId: params.businessId,
          actorUserId: params.actorUserId,
          sourceType: JournalSourceType.ORDER_DELIVERY,
          sourceId: createdOrder.id,
          description: `Customer Advance Deposit received (${createdOrder.orderNumber})`,
          lines: [
            {
              accountCode: payAccount,
              debitPoisha: advancePaidPoisha,
              creditPoisha: 0n,
              description: `Advance collected via ${params.paymentMethod} (${createdOrder.orderNumber})`,
            },
            {
              accountCode: '2200',
              debitPoisha: 0n,
              creditPoisha: advancePaidPoisha,
              description: `Unearned Customer Advance Deposit (${createdOrder.orderNumber})`,
            },
          ],
        });
      }

      return createdOrder;
    });

    if (params.couponCode?.trim()) {
      await this.prisma.client.coupon
        .updateMany({
          where: {
            organizationId: params.organizationId,
            businessId: params.businessId,
            code: params.couponCode.trim().toUpperCase(),
          },
          data: { usedCount: { increment: 1 } },
        })
        .catch(() => {});
    }

    void this.smsService?.sendOrderLifecycleSms({
      organizationId: params.organizationId,
      businessId: params.businessId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.normalizedPhone,
      totalPoisha: order.totalPoisha,
      eventType: 'ORDER_PLACED',
    });

    if (!cachedScore && normalizedPhone && normalizedPhone !== '01000000000') {
      void this.queues?.enqueueFraudCheck({
        businessId: params.businessId,
        normalizedPhone,
      });
    }

    await this.audit.log({
      organizationId: params.organizationId,
      businessId: params.businessId,
      actorUserId: params.actorUserId ?? null,
      action: 'ORDER_CREATED',
      entityType: 'Order',
      entityId: order.id,
      after: {
        orderNumber: order.orderNumber,
        source: order.source,
        totalPoisha: order.totalPoisha,
        fraudStatus: order.fraudStatus,
        isDuplicateFlagged: order.isDuplicateFlagged,
      },
    });

    return { order, deduplicated: false };
  }

  async createManualOrder(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateManualOrderDto,
  ) {
    return this.createOrderInternal({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      source: (dto.source as OrderSource) || OrderSource.PHONE,
      customerName: dto.customerName,
      customerPhone: dto.customerPhone,
      customerAddress: dto.customerAddress,
      district: dto.district,
      upazila: dto.upazila,
      customerNote: dto.customerNote,
      items: dto.items,
      deliveryChargeBdt: dto.deliveryChargeBdt ?? 0,
      discountBdt: dto.discountBdt ?? 0,
      paymentMethod: (dto.paymentMethod as PaymentMethod) || PaymentMethod.COD,
      paymentStatus: dto.paymentStatus as PaymentStatus | undefined,
      transactionId: dto.transactionId,
      couponCode: dto.couponCode,
      parcelWeightGrams: dto.parcelWeightGrams,
      advancePaidBdt: dto.advancePaidBdt ?? 0,
      attribution: dto.utmCampaign ? { utmCampaign: dto.utmCampaign } : undefined,
    });
  }

  /**
   * Fast Offline Showroom / Quick POS Sale:
   * Immediately delivers items, deducts physical stock (FIFO/FEFO + Bundle explosion),
   * locks historical COGS, and auto-posts balanced double-entry accounting!
   */
  async createPosSale(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreatePosSaleDto,
  ) {
    const skus = dto.items.map((i) => i.sku.trim().toUpperCase());
    const variantIds = dto.items
      .map((i) => i.variantId)
      .filter((id): id is string => Boolean(id));

    const matchedVariants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        OR: [
          { sku: { in: skus } },
          ...(variantIds.length > 0 ? [{ id: { in: variantIds } }] : []),
        ],
      },
    });
    const byId = new Map(matchedVariants.map((v) => [v.id, v]));
    const bySku = new Map(matchedVariants.map((v) => [v.sku, v]));

    let subtotalPoisha = 0n;
    const resolvedItems = dto.items.map((item) => {
      const upperSku = item.sku.trim().toUpperCase();
      const matched =
        (item.variantId ? byId.get(item.variantId) : undefined) ||
        bySku.get(upperSku);
      const unitPricePoisha = bdtToPoisha(item.unitPriceBdt);
      const lineTotalPoisha = unitPricePoisha * BigInt(item.quantity);
      subtotalPoisha += lineTotalPoisha;
      return {
        item,
        matched,
        sku: matched?.sku ?? upperSku,
        unitPricePoisha,
        lineTotalPoisha,
      };
    });

    const discountPoisha = bdtToPoisha(dto.discountBdt || 0);
    const totalPoisha =
      subtotalPoisha > discountPoisha ? subtotalPoisha - discountPoisha : 0n;

    let paidNowPoisha = 0n;
    let duePoisha = 0n;
    const normalizedSplits = dto.paymentSplits.map((s) => {
      const amountPoisha = bdtToPoisha(s.amountBdt);
      const method = s.method.toUpperCase();
      if (method === 'DUE') duePoisha += amountPoisha;
      else paidNowPoisha += amountPoisha;
      return { method, amountPoisha: amountPoisha.toString(), trxId: s.trxId ?? null };
    });

    if (paidNowPoisha + duePoisha !== totalPoisha) {
      throw new BadRequestException(
        `Payment splits (${(paidNowPoisha + duePoisha).toString()} poisha) must equal total payable (${totalPoisha.toString()} poisha).`,
      );
    }

    const phoneRaw = dto.customerPhone?.trim() || '01000000000';
    const normalizedPhone = normalizeBdPhone(phoneRaw) || phoneRaw;
    const paymentMethod: PaymentMethod =
      normalizedSplits.length > 1
        ? PaymentMethod.MIXED
        : normalizedSplits[0]?.method === 'BKASH'
          ? PaymentMethod.BKASH
          : normalizedSplits[0]?.method === 'NAGAD'
            ? PaymentMethod.NAGAD
            : normalizedSplits[0]?.method === 'BANK'
              ? PaymentMethod.BANK
              : PaymentMethod.CASH;

    const paymentStatus: PaymentStatus =
      duePoisha === 0n
        ? PaymentStatus.PAID
        : paidNowPoisha > 0n
          ? PaymentStatus.PARTIAL
          : PaymentStatus.UNPAID;

    const now = new Date();

    const order = await this.prisma.client.$transaction(async (tx) => {
      const biz = await tx.business.update({
        where: { id: businessId },
        data: { orderSequence: { increment: 1 } },
        select: { invoicePrefix: true, orderSequence: true, operationalSettings: true },
      });
      const opSettings = parseOperationalSettings(biz.operationalSettings);
      const posVat =
        opSettings.vatEnabled && opSettings.defaultVatRatePct > 0 && totalPoisha > 0n
          ? calculateBdVat({
              amountPoisha: totalPoisha,
              vatRatePct: opSettings.defaultVatRatePct,
              mode: 'INCLUSIVE',
            })
          : null;
      const year = now.getUTCFullYear();
      const orderNumber = `POS-${biz.invoicePrefix}-${year}-${String(biz.orderSequence).padStart(5, '0')}`;

      let posCustomerId: string | null = null;
      if (normalizedPhone && normalizedPhone !== '01000000000') {
        const customer = await tx.customer.upsert({
          where: {
            businessId_normalizedPhone: {
              businessId,
              normalizedPhone,
            },
          },
          create: {
            organizationId: user.organizationId,
            businessId,
            normalizedPhone,
            name: dto.customerName?.trim() || 'Showroom Customer',
            phone: phoneRaw,
            address: dto.customerAddress?.trim() || 'Showroom Counter',
          },
          update: {
            ...(dto.customerName?.trim() ? { name: dto.customerName.trim() } : {}),
            phone: phoneRaw,
            ...(dto.customerAddress?.trim()
              ? { address: dto.customerAddress.trim() }
              : {}),
          },
          select: { id: true },
        });
        posCustomerId = customer.id;
      }

      const physicalReqs = resolvedItems
        .filter((r) => r.matched)
        .map((r) => ({ variantId: r.matched!.id, quantity: r.item.quantity }));

      const deduction = await this.inventory.deductPhysicalStockInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        items: physicalReqs,
        movementType: 'OUT_SALE',
        wasReserved: false,
        referenceType: 'POS_SALE',
        referenceId: orderNumber,
        note: `Offline POS sale ${orderNumber}`,
        actorUserId: user.id,
      });

      const createdPosOrder = await tx.order.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          customerId: posCustomerId,
          orderNumber,
          source: OrderSource.SHOWROOM_POS,
          status: OrderStatus.DELIVERED,
          isOfflineSale: true,
          customerName: dto.customerName?.trim() || 'Walk-in Customer',
          customerPhone: phoneRaw,
          normalizedPhone,
          customerAddress: dto.customerAddress?.trim() || 'Showroom Counter',
          customerNote: dto.note?.trim() || null,
          subtotalPoisha,
          deliveryChargePoisha: 0n,
          discountPoisha,
          totalPoisha,
          advancePaidPoisha: paidNowPoisha,
          codAmountPoisha: 0n,
          duePoisha,
          totalCogsPoisha: deduction.totalCogsPoisha,
          vatRatePct: posVat ? posVat.vatRatePct : 0,
          vatMode: posVat ? posVat.mode : 'NONE',
          taxableValuePoisha: posVat ? posVat.taxableValuePoisha : totalPoisha,
          vatAmountPoisha: posVat ? posVat.vatAmountPoisha : 0n,
          paymentMethod,
          paymentStatus,
          paymentSplits: normalizedSplits as Prisma.InputJsonValue,
          stockReserved: false,
          stockDeducted: true,
          revenuePosted: true,
          confirmedAt: now,
          dispatchedAt: now,
          deliveredAt: now,
          createdById: user.id,
          items: {
            create: resolvedItems.map((r) => {
              const costInfo = r.matched
                ? deduction.perRequestedVariant.get(r.matched.id)
                : undefined;
              return {
                organizationId: user.organizationId,
                businessId,
                variantId: r.matched?.id ?? null,
                sku: r.sku,
                title: r.item.title.trim(),
                variantLabel:
                  r.item.variantLabel?.trim() || r.matched?.variantName || null,
                quantity: r.item.quantity,
                deliveredQuantity: r.item.quantity,
                unitPricePoisha: r.unitPricePoisha,
                unitCostPoisha:
                  costInfo?.averageUnitCostPoisha ??
                  r.matched?.defaultCostPoisha ??
                  0n,
                lineTotalPoisha: r.lineTotalPoisha,
              };
            }),
          },
        },
        include: { items: true },
      });

      // Atomic Double-Entry Journal for Offline POS Sale inside the same DB transaction
      const lines: BalancedJournalLineInput[] = [];
      const debitByAccount = new Map<string, bigint>();
      for (const s of normalizedSplits) {
        const amt = BigInt(s.amountPoisha);
        if (amt <= 0n) continue;
        const acctCode =
          s.method === 'CASH'
            ? '1000'
            : s.method === 'BANK'
              ? '1010'
              : s.method === 'DUE'
                ? '1110'
                : '1020'; // bKash / Nagad / MFS
        debitByAccount.set(acctCode, (debitByAccount.get(acctCode) ?? 0n) + amt);
      }

      for (const [accountCode, debitPoisha] of debitByAccount.entries()) {
        lines.push({
          accountCode,
          debitPoisha,
          creditPoisha: 0n,
          description: `POS payment (${createdPosOrder.orderNumber})`,
        });
      }

      if (totalPoisha > 0n) {
        if (posVat && posVat.vatAmountPoisha > 0n) {
          if (posVat.taxableValuePoisha > 0n) {
            lines.push({
              accountCode: '4010',
              debitPoisha: 0n,
              creditPoisha: posVat.taxableValuePoisha,
              description: `Offline Showroom/POS Net Revenue (${createdPosOrder.orderNumber})`,
            });
          }
          lines.push({
            accountCode: '2300',
            debitPoisha: 0n,
            creditPoisha: posVat.vatAmountPoisha,
            description: `Output VAT ${posVat.vatRatePct}% (${createdPosOrder.orderNumber})`,
          });
        } else {
          lines.push({
            accountCode: '4010',
            debitPoisha: 0n,
            creditPoisha: totalPoisha,
            description: `Offline Showroom/POS Revenue (${createdPosOrder.orderNumber})`,
          });
        }
      }

      if (createdPosOrder.totalCogsPoisha > 0n) {
        lines.push({
          accountCode: '5000',
          debitPoisha: createdPosOrder.totalCogsPoisha,
          creditPoisha: 0n,
          description: `Historical Batch COGS (${createdPosOrder.orderNumber})`,
        });
        if (deduction.costByInventoryAccount.size > 0) {
          for (const [acctCode, creditPoisha] of deduction.costByInventoryAccount.entries()) {
            if (creditPoisha <= 0n) continue;
            lines.push({
              accountCode: acctCode,
              debitPoisha: 0n,
              creditPoisha,
              description: `Inventory deduction (${createdPosOrder.orderNumber})`,
            });
          }
        } else {
          lines.push({
            accountCode: '1220',
            debitPoisha: 0n,
            creditPoisha: createdPosOrder.totalCogsPoisha,
            description: `Inventory deduction (${createdPosOrder.orderNumber})`,
          });
        }
      }

      if (lines.length >= 2) {
        await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.POS_SALE,
          sourceId: createdPosOrder.id,
          description: `Offline Quick POS Sale ${createdPosOrder.orderNumber}`,
          lines,
        });
      }

      return createdPosOrder;
    });

    return order;
  }

  /**
   * Authoritative Order State Machine enforcing stock reservation,
   * physical stock-out boundary, gated return inspection, and auto double-entry accounting.
   */
  async updateStatus(
    user: AuthenticatedUser | null,
    organizationId: string,
    businessId: string,
    orderId: string,
    dto: UpdateOrderStatusDto,
  ) {
    const existing = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId, businessId },
      include: { items: true, shipment: true },
    });
    if (!existing) throw new NotFoundException('Order not found.');

    const targetStatus = dto.status as OrderStatus;
    if (!isValidOrderTransition(existing.status, targetStatus)) {
      throw new BadRequestException(
        `Invalid order status transition from ${existing.status} to ${targetStatus}.`,
      );
    }

    const now = new Date();
    const physicalReqs = existing.items
      .filter((i) => i.variantId)
      .map((i) => ({ variantId: i.variantId!, quantity: i.quantity }));

    const unpostedShipmentFees =
      Boolean(existing.shipment) &&
      existing.shipment!.postedCourierFeePoisha === 0n;
    const deliveryFeePoisha =
      dto.deliveryFeeBdt !== undefined
        ? bdtToPoisha(dto.deliveryFeeBdt)
        : unpostedShipmentFees
          ? existing.shipment!.deliveryFeePoisha
          : 0n;
    const codFeePoisha =
      dto.codFeeBdt !== undefined
        ? bdtToPoisha(dto.codFeeBdt)
        : unpostedShipmentFees
          ? existing.shipment!.codFeePoisha
          : 0n;
    const returnFeePoisha =
      dto.returnFeeBdt !== undefined
        ? bdtToPoisha(dto.returnFeeBdt)
        : targetStatus === OrderStatus.RETURNED && unpostedShipmentFees
          ? existing.shipment!.returnFeePoisha > 0n
            ? existing.shipment!.returnFeePoisha
            : existing.shipment!.deliveryFeePoisha
          : 0n;

    const updated = await this.prisma.client.$transaction(async (tx) => {
      let stockReserved = existing.stockReserved;
      let stockDeducted = existing.stockDeducted;
      let totalCogsPoisha = existing.totalCogsPoisha;
      let revenuePosted = existing.revenuePosted;
      let vatRatePct = existing.vatRatePct;
      let vatMode = existing.vatMode;
      let taxableValuePoisha = existing.taxableValuePoisha;
      let vatAmountPoisha = existing.vatAmountPoisha;
      const wasAlreadyDispatched = existing.stockDeducted;
      let deductedCostByAccount = new Map<string, bigint>();
      const effectiveUnitCostByItemId = new Map<string, bigint>(
        existing.items.map((i) => [i.id, i.unitCostPoisha]),
      );

      // 1. Soft-reserve on CONFIRMED / PACKING
      if (
        (targetStatus === OrderStatus.CONFIRMED ||
          targetStatus === OrderStatus.PACKING) &&
        !stockReserved &&
        !stockDeducted &&
        physicalReqs.length > 0
      ) {
        await this.inventory.reserveStockInTx(
          tx,
          organizationId,
          businessId,
          physicalReqs,
        );
        stockReserved = true;
      }

      // 2. Physical Stock-Out Boundary on DISPATCHED / DELIVERED / PARTIAL_DELIVERED
      if (
        (targetStatus === OrderStatus.DISPATCHED ||
          targetStatus === OrderStatus.DELIVERED ||
          targetStatus === OrderStatus.PARTIAL_DELIVERED) &&
        !stockDeducted &&
        physicalReqs.length > 0
      ) {
        const deduction = await this.inventory.deductPhysicalStockInTx(tx, {
          organizationId,
          businessId,
          items: physicalReqs,
          movementType: 'OUT_DISPATCH',
          wasReserved: stockReserved,
          referenceType: 'ORDER',
          referenceId: existing.id,
          note: `Physical dispatch ${existing.orderNumber}`,
          actorUserId: user?.id,
        });
        stockDeducted = true;
        stockReserved = false;
        totalCogsPoisha = deduction.totalCogsPoisha;
        deductedCostByAccount = deduction.costByInventoryAccount;

        for (const item of existing.items) {
          if (!item.variantId) continue;
          const costInfo = deduction.perRequestedVariant.get(item.variantId);
          if (costInfo) {
            effectiveUnitCostByItemId.set(item.id, costInfo.averageUnitCostPoisha);
            await tx.orderItem.update({
              where: { id: item.id },
              data: { unitCostPoisha: costInfo.averageUnitCostPoisha },
            });
          }
        }

        // Move dispatched inventory into 1240 Goods in Transit atomically
        if (
          targetStatus === OrderStatus.DISPATCHED &&
          deduction.totalCogsPoisha > 0n
        ) {
          const dispatchLines: BalancedJournalLineInput[] = [
            {
              accountCode: '1240',
              debitPoisha: deduction.totalCogsPoisha,
              creditPoisha: 0n,
              description: `Goods in Transit dispatched (${existing.orderNumber})`,
            },
          ];
          if (deductedCostByAccount.size > 0) {
            for (const [acctCode, creditPoisha] of deductedCostByAccount.entries()) {
              if (creditPoisha <= 0n) continue;
              dispatchLines.push({
                accountCode: acctCode,
                debitPoisha: 0n,
                creditPoisha,
                description: `Inventory moved to transit (${existing.orderNumber})`,
              });
            }
          } else {
            dispatchLines.push({
              accountCode: '1220',
              debitPoisha: 0n,
              creditPoisha: deduction.totalCogsPoisha,
              description: `Finished Goods moved to transit (${existing.orderNumber})`,
            });
          }

          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId,
            businessId,
            actorUserId: user?.id,
            sourceType: JournalSourceType.ORDER_DELIVERY,
            sourceId: existing.id,
            description: `Dispatched Order ${existing.orderNumber} (Goods in Transit)`,
            lines: dispatchLines,
          });
        }
      }

      // 3. Release soft reservation on CANCELLED before dispatch
      if (
        targetStatus === OrderStatus.CANCELLED &&
        stockReserved &&
        !stockDeducted &&
        physicalReqs.length > 0
      ) {
        await this.inventory.releaseReservationInTx(
          tx,
          organizationId,
          businessId,
          physicalReqs,
        );
        stockReserved = false;
      }

      // 4. Create Gated Return Inspection record on RETURNED (NEVER auto-restock!)
      if (targetStatus === OrderStatus.RETURNED && stockDeducted) {
        const existingInspection = await tx.returnInspection.findFirst({
          where: { orderId: existing.id },
        });
        if (!existingInspection) {
          await tx.returnInspection.create({
            data: {
              organizationId,
              businessId,
              orderId: existing.id,
              status: 'PENDING_INSPECTION',
            },
          });
        }
      }

      // 5. Atomic Double-Entry Accounting on DELIVERED / PARTIAL_DELIVERED
      if (
        (targetStatus === OrderStatus.DELIVERED ||
          targetStatus === OrderStatus.PARTIAL_DELIVERED) &&
        !revenuePosted
      ) {
        const deliveredMap = new Map<string, number>();
        if (targetStatus === OrderStatus.PARTIAL_DELIVERED && dto.deliveredItems?.length) {
          for (const d of dto.deliveredItems) {
            deliveredMap.set(d.orderItemId, d.deliveredQuantity);
          }
        }

        let deliveredSubtotalPoisha = 0n;
        let recognizedCogsPoisha = 0n;
        let hasUndeliveredRemainder = false;

        for (const item of existing.items) {
          let delQty = item.quantity;
          if (targetStatus === OrderStatus.PARTIAL_DELIVERED) {
            if (dto.deliveredItems?.length) {
              const requested = deliveredMap.get(item.id) ?? 0;
              if (requested < 0 || requested > item.quantity) {
                throw new BadRequestException(
                  `Delivered quantity (${requested}) for ${item.sku} must be between 0 and ${item.quantity}.`,
                );
              }
              delQty = requested;
            } else {
              delQty =
                item.deliveredQuantity !== null && item.deliveredQuantity > 0
                  ? item.deliveredQuantity
                  : item.quantity;
            }
          }

          if (delQty < item.quantity) {
            hasUndeliveredRemainder = true;
          }

          await tx.orderItem.update({
            where: { id: item.id },
            data: { deliveredQuantity: delQty },
          });

          deliveredSubtotalPoisha += item.unitPricePoisha * BigInt(delQty);
          const itemUnitCost = effectiveUnitCostByItemId.get(item.id) ?? item.unitCostPoisha;
          recognizedCogsPoisha += itemUnitCost * BigInt(delQty);
        }

        let recognizedDeliveryPoisha = existing.deliveryChargePoisha;
        let recognizedProductRevPoisha =
          existing.totalPoisha > existing.deliveryChargePoisha
            ? existing.totalPoisha - existing.deliveryChargePoisha
            : existing.totalPoisha;
        let recognizedTotalPoisha = existing.totalPoisha;

        if (targetStatus === OrderStatus.PARTIAL_DELIVERED) {
          const proRataDiscountPoisha =
            existing.subtotalPoisha > 0n
              ? (existing.discountPoisha * deliveredSubtotalPoisha) / existing.subtotalPoisha
              : 0n;
          recognizedDeliveryPoisha =
            deliveredSubtotalPoisha > 0n ? existing.deliveryChargePoisha : 0n;
          recognizedProductRevPoisha =
            deliveredSubtotalPoisha > proRataDiscountPoisha
              ? deliveredSubtotalPoisha - proRataDiscountPoisha
              : 0n;
          recognizedTotalPoisha = recognizedProductRevPoisha + recognizedDeliveryPoisha;

          if (hasUndeliveredRemainder && stockDeducted) {
            const existingInspection = await tx.returnInspection.findFirst({
              where: { orderId: existing.id },
            });
            if (!existingInspection) {
              await tx.returnInspection.create({
                data: {
                  organizationId,
                  businessId,
                  orderId: existing.id,
                  status: 'PENDING_INSPECTION',
                  inspectionNote: `Undelivered remainder from partial delivery of ${existing.orderNumber}`,
                },
              });
            }
          }
        } else {
          recognizedCogsPoisha = totalCogsPoisha;
        }

        const lines: BalancedJournalLineInput[] = [];
        const advanceAppliedPoisha =
          existing.advancePaidPoisha > recognizedTotalPoisha
            ? recognizedTotalPoisha
            : existing.advancePaidPoisha;
        const codRecognizedPoisha =
          recognizedTotalPoisha > advanceAppliedPoisha
            ? recognizedTotalPoisha - advanceAppliedPoisha
            : 0n;

        if (codRecognizedPoisha > 0n) {
          lines.push({
            accountCode: '1100',
            debitPoisha: codRecognizedPoisha,
            creditPoisha: 0n,
            description: `Courier COD Receivable (${existing.orderNumber})`,
          });
        }
        if (advanceAppliedPoisha > 0n) {
          lines.push({
            accountCode: '2200',
            debitPoisha: advanceAppliedPoisha,
            creditPoisha: 0n,
            description: `Customer Advance Deposit applied (${existing.orderNumber})`,
          });
        }
        if (recognizedProductRevPoisha > 0n) {
          const bizTaxRow = await tx.business.findUnique({
            where: { id: businessId },
            select: { operationalSettings: true },
          });
          const bizOp = parseOperationalSettings(bizTaxRow?.operationalSettings);
          const delVat =
            bizOp.vatEnabled && bizOp.defaultVatRatePct > 0
              ? calculateBdVat({
                  amountPoisha: recognizedProductRevPoisha,
                  vatRatePct: bizOp.defaultVatRatePct,
                  mode: 'INCLUSIVE',
                })
              : null;

          if (delVat && delVat.vatAmountPoisha > 0n) {
            vatRatePct = delVat.vatRatePct;
            vatMode = delVat.mode;
            taxableValuePoisha = delVat.taxableValuePoisha;
            vatAmountPoisha = delVat.vatAmountPoisha;
            if (delVat.taxableValuePoisha > 0n) {
              lines.push({
                accountCode: '4000',
                debitPoisha: 0n,
                creditPoisha: delVat.taxableValuePoisha,
                description: `Online Net Sales Revenue (${existing.orderNumber})`,
              });
            }
            lines.push({
              accountCode: '2300',
              debitPoisha: 0n,
              creditPoisha: delVat.vatAmountPoisha,
              description: `Output VAT ${delVat.vatRatePct}% (${existing.orderNumber})`,
            });
          } else {
            lines.push({
              accountCode: '4000',
              debitPoisha: 0n,
              creditPoisha: recognizedProductRevPoisha,
              description: `Online Sales Revenue (${existing.orderNumber})`,
            });
          }
        }
        if (recognizedDeliveryPoisha > 0n) {
          lines.push({
            accountCode: '4030',
            debitPoisha: 0n,
            creditPoisha: recognizedDeliveryPoisha,
            description: `Delivery Charge Collected (${existing.orderNumber})`,
          });
        }

        if (wasAlreadyDispatched) {
          if (recognizedCogsPoisha > 0n) {
            lines.push(
              {
                accountCode: '5000',
                debitPoisha: recognizedCogsPoisha,
                creditPoisha: 0n,
                description: `Historical Batch COGS (${existing.orderNumber})`,
              },
              {
                accountCode: '1240',
                debitPoisha: 0n,
                creditPoisha: recognizedCogsPoisha,
                description: `Goods in Transit delivered (${existing.orderNumber})`,
              },
            );
          }
        } else if (totalCogsPoisha > 0n) {
          const deliveredCogs =
            recognizedCogsPoisha > totalCogsPoisha
              ? totalCogsPoisha
              : recognizedCogsPoisha;
          const undeliveredTransitCogs = totalCogsPoisha - deliveredCogs;
          if (deliveredCogs > 0n) {
            lines.push({
              accountCode: '5000',
              debitPoisha: deliveredCogs,
              creditPoisha: 0n,
              description: `Historical Batch COGS (${existing.orderNumber})`,
            });
          }
          if (undeliveredTransitCogs > 0n) {
            lines.push({
              accountCode: '1240',
              debitPoisha: undeliveredTransitCogs,
              creditPoisha: 0n,
              description: `Undelivered partial remainder in transit (${existing.orderNumber})`,
            });
          }
          if (deductedCostByAccount.size > 0) {
            for (const [acctCode, creditPoisha] of deductedCostByAccount.entries()) {
              if (creditPoisha <= 0n) continue;
              lines.push({
                accountCode: acctCode,
                debitPoisha: 0n,
                creditPoisha,
                description: `Inventory dispatched (${existing.orderNumber})`,
              });
            }
          } else {
            lines.push({
              accountCode: '1220',
              debitPoisha: 0n,
              creditPoisha: totalCogsPoisha,
              description: `Finished Goods dispatched (${existing.orderNumber})`,
            });
          }
        }

        const courierFeeTotal = deliveryFeePoisha + codFeePoisha;
        if (courierFeeTotal > 0n) {
          lines.push(
            {
              accountCode: '5100',
              debitPoisha: courierFeeTotal,
              creditPoisha: 0n,
              description: `Courier Delivery & COD Charge (${existing.orderNumber})`,
            },
            {
              accountCode: '1100',
              debitPoisha: 0n,
              creditPoisha: courierFeeTotal,
              description: `Courier Fee Deduction (${existing.orderNumber})`,
            },
          );
        }

        if (existing.shipment) {
          const nextNetReceivable =
            codRecognizedPoisha > courierFeeTotal
              ? codRecognizedPoisha - courierFeeTotal
              : 0n;
          await tx.shipment.update({
            where: { id: existing.shipment.id },
            data: {
              status: ShipmentStatus.DELIVERED,
              deliveredAt: existing.shipment.deliveredAt ?? now,
              lastSyncedAt: now,
              ...(existing.shipment.providerStatus === 'booked' ||
              existing.shipment.providerStatus === 'dispatched'
                ? { providerStatus: 'delivered' }
                : {}),
              ...(courierFeeTotal > 0n
                ? { postedCourierFeePoisha: { increment: courierFeeTotal } }
                : {}),
              codAmountPoisha: codRecognizedPoisha,
              netReceivablePoisha: nextNetReceivable,
            },
          });
        }

        if (lines.length >= 2) {
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId,
            businessId,
            actorUserId: user?.id,
            sourceType: JournalSourceType.ORDER_DELIVERY,
            sourceId: existing.id,
            description: `${targetStatus === OrderStatus.PARTIAL_DELIVERED ? 'Partial Delivered' : 'Delivered'} Order ${existing.orderNumber}`,
            lines,
          });
          revenuePosted = true;
        }
      }

      // 6. Atomic Return Reversal (if post-delivery return) & Courier Return Fee on RETURNED
      if (targetStatus === OrderStatus.RETURNED) {
        if (existing.revenuePosted && existing.status !== OrderStatus.RETURNED) {
          const reversalLines: BalancedJournalLineInput[] = [];
          const revProduct =
            existing.totalPoisha > existing.deliveryChargePoisha
              ? existing.totalPoisha - existing.deliveryChargePoisha
              : existing.totalPoisha;
          if (revProduct > 0n) {
            const vatRev =
              existing.vatAmountPoisha > 0n && existing.vatAmountPoisha <= revProduct
                ? existing.vatAmountPoisha
                : 0n;
            const netProductRev = revProduct - vatRev;
            if (netProductRev > 0n) {
              reversalLines.push({
                accountCode: '4000',
                debitPoisha: netProductRev,
                creditPoisha: 0n,
                description: `Sales return reversal (${existing.orderNumber})`,
              });
            }
            if (vatRev > 0n) {
              reversalLines.push({
                accountCode: '2300',
                debitPoisha: vatRev,
                creditPoisha: 0n,
                description: `Output VAT return reversal (${existing.orderNumber})`,
              });
            }
          }
          if (existing.deliveryChargePoisha > 0n) {
            reversalLines.push({
              accountCode: '4030',
              debitPoisha: existing.deliveryChargePoisha,
              creditPoisha: 0n,
              description: `Delivery charge return reversal (${existing.orderNumber})`,
            });
          }
          const codRev =
            existing.totalPoisha > existing.advancePaidPoisha
              ? existing.totalPoisha - existing.advancePaidPoisha
              : 0n;
          const advRev = existing.totalPoisha - codRev;
          if (codRev > 0n) {
            reversalLines.push({
              accountCode: '1100',
              debitPoisha: 0n,
              creditPoisha: codRev,
              description: `Clear Courier COD Receivable on return (${existing.orderNumber})`,
            });
          }
          if (advRev > 0n) {
            reversalLines.push({
              accountCode: '2200',
              debitPoisha: 0n,
              creditPoisha: advRev,
              description: `Restore refundable Customer Advance (${existing.orderNumber})`,
            });
          }
          if (totalCogsPoisha > 0n) {
            reversalLines.push(
              {
                accountCode: '1240',
                debitPoisha: totalCogsPoisha,
                creditPoisha: 0n,
                description: `Returned goods back in transit awaiting inspection (${existing.orderNumber})`,
              },
              {
                accountCode: '5000',
                debitPoisha: 0n,
                creditPoisha: totalCogsPoisha,
                description: `Reverse COGS on customer return (${existing.orderNumber})`,
              },
            );
          }
          if (reversalLines.length >= 2) {
            await this.ledger.postBalancedEntryInTx(tx, {
              organizationId,
              businessId,
              actorUserId: user?.id,
              sourceType: JournalSourceType.COURIER_RETURN,
              sourceId: existing.id,
              description: `Post-Delivery Return Reversal (${existing.orderNumber})`,
              lines: reversalLines,
            });
            revenuePosted = false;
          }
        }

        if (returnFeePoisha > 0n) {
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId,
            businessId,
            actorUserId: user?.id,
            sourceType: JournalSourceType.COURIER_RETURN,
            sourceId: existing.id,
            description: `Courier Return / RTO Fee (${existing.orderNumber})`,
            lines: [
              {
                accountCode: '5110',
                debitPoisha: returnFeePoisha,
                creditPoisha: 0n,
                description: `Return fee (${existing.orderNumber})`,
              },
              {
                accountCode: '1100',
                debitPoisha: 0n,
                creditPoisha: returnFeePoisha,
                description: `Deducted from Courier Receivable (${existing.orderNumber})`,
              },
            ],
          });
        }

        if (existing.shipment) {
          await tx.shipment.update({
            where: { id: existing.shipment.id },
            data: {
              status: ShipmentStatus.RETURNED,
              returnedAt: existing.shipment.returnedAt ?? now,
              lastSyncedAt: now,
              ...(existing.shipment.providerStatus === 'booked' ||
              existing.shipment.providerStatus === 'dispatched'
                ? { providerStatus: 'returned' }
                : {}),
              ...(returnFeePoisha > 0n
                ? {
                    returnFeePoisha,
                    postedCourierFeePoisha: { increment: returnFeePoisha },
                  }
                : {}),
            },
          });
        }
      }

      if (
        targetStatus === OrderStatus.CANCELLED &&
        existing.shipment &&
        existing.shipment.status !== ShipmentStatus.DELIVERED &&
        existing.shipment.status !== ShipmentStatus.CANCELLED
      ) {
        await tx.shipment.update({
          where: { id: existing.shipment.id },
          data: {
            status: ShipmentStatus.CANCELLED,
            lastSyncedAt: now,
          },
        });
      }

      const cancelReasonCode =
        targetStatus === OrderStatus.CANCELLED
          ? dto.cancelReasonCode?.trim() || existing.cancelReasonCode || null
          : existing.cancelReasonCode;
      const cancelReasonNote =
        targetStatus === OrderStatus.CANCELLED
          ? dto.cancelReasonNote?.trim() || dto.note?.trim() || existing.cancelReasonNote || null
          : existing.cancelReasonNote;

      const noteContent =
        targetStatus === OrderStatus.CANCELLED && (dto.cancelReasonCode || dto.cancelReasonNote)
          ? `[${getCancelReasonLabel(dto.cancelReasonCode, 'en')}] ${dto.cancelReasonNote || dto.note || ''}`.trim()
          : dto.note;

      if (noteContent) {
        await tx.orderNote.create({
          data: {
            orderId: existing.id,
            authorId: user?.id ?? null,
            callTag: targetStatus,
            content: noteContent,
          },
        });
      }

      return tx.order.update({
        where: { id: existing.id },
        data: {
          status: targetStatus,
          stockReserved,
          stockDeducted,
          totalCogsPoisha,
          revenuePosted,
          vatRatePct,
          vatMode,
          taxableValuePoisha,
          vatAmountPoisha,
          ...(targetStatus === OrderStatus.CANCELLED
            ? { cancelReasonCode, cancelReasonNote }
            : {}),
          ...(targetStatus === OrderStatus.CONFIRMED && !existing.confirmedAt
            ? { confirmedAt: now }
            : {}),
          ...(targetStatus === OrderStatus.DISPATCHED && !existing.dispatchedAt
            ? { dispatchedAt: now }
            : {}),
          ...(targetStatus === OrderStatus.DELIVERED && !existing.deliveredAt
            ? { deliveredAt: now, paymentStatus: PaymentStatus.PAID }
            : {}),
          ...(targetStatus === OrderStatus.PARTIAL_DELIVERED && !existing.deliveredAt
            ? { deliveredAt: now, paymentStatus: PaymentStatus.PARTIAL }
            : {}),
          ...(targetStatus === OrderStatus.RETURNED && !existing.returnedAt
            ? { returnedAt: now }
            : {}),
          ...(targetStatus === OrderStatus.CANCELLED && !existing.cancelledAt
            ? { cancelledAt: now }
            : {}),
        },
        include: { items: true, shipment: true },
      });
    });

    // 7. Push signed HMAC webhook back to connected websites + automated SMS lifecycle trigger
    if (
      targetStatus === OrderStatus.CONFIRMED ||
      targetStatus === OrderStatus.DISPATCHED ||
      targetStatus === OrderStatus.DELIVERED
    ) {
      const eventType =
        targetStatus === OrderStatus.CONFIRMED
          ? 'ORDER_CONFIRMED'
          : targetStatus === OrderStatus.DISPATCHED
            ? 'ORDER_DISPATCHED'
            : 'ORDER_DELIVERED';
      void this.smsService?.sendOrderLifecycleSms({
        organizationId,
        businessId,
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        customerName: updated.customerName,
        customerPhone: updated.normalizedPhone,
        totalPoisha: updated.totalPoisha,
        trackingUrl: updated.shipment?.trackingUrl ?? null,
        eventType,
      });
    }

    void this.notifyConnectedWebsites(organizationId, businessId, {
      type: 'order.status_changed',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      externalOrderId: updated.externalOrderId,
      status: updated.status,
      trackingCode: updated.shipment?.trackingCode ?? null,
      trackingUrl: updated.shipment?.trackingUrl ?? null,
      timestamp: now.toISOString(),
    });

    return updated;
  }

  async addNote(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: AddOrderNoteDto,
  ) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId, businessId },
    });
    if (!order) throw new NotFoundException('Order not found.');

    return this.prisma.client.orderNote.create({
      data: {
        orderId: order.id,
        authorId: user.id,
        callTag: dto.callTag?.trim() || 'NOTE',
        content: dto.content.trim(),
      },
      include: { author: { select: { id: true, fullName: true } } },
    });
  }

  async listAbandoned(organizationId: string, businessId: string) {
    return this.prisma.client.abandonedCheckout.findMany({
      where: { organizationId, businessId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async convertAbandoned(
    user: AuthenticatedUser,
    businessId: string,
    abandonedId: string,
  ) {
    const ab = await this.prisma.client.abandonedCheckout.findFirst({
      where: { id: abandonedId, organizationId: user.organizationId, businessId },
    });
    if (!ab) throw new NotFoundException('Abandoned checkout not found.');

    const rawItems = (ab.itemsJson as Array<{
      externalSku: string;
      title: string;
      quantity: number;
      unitPriceBdt: number;
    }>) || [];

    const { order } = await this.createOrderInternal({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      source: OrderSource.PHONE,
      customerName: ab.customerName || 'Recovered Customer',
      customerPhone: ab.phone,
      customerAddress: ab.address || 'Address pending confirmation',
      items:
        rawItems.length > 0
          ? rawItems.map((i) => ({
              sku: i.externalSku || 'CUSTOM',
              title: i.title || 'Recovered Item',
              quantity: i.quantity || 1,
              unitPriceBdt: i.unitPriceBdt || 0,
            }))
          : [{ sku: 'CUSTOM', title: 'Recovered Item', quantity: 1, unitPriceBdt: 0 }],
      deliveryChargeBdt: 0,
      discountBdt: 0,
      paymentMethod: PaymentMethod.COD,
      advancePaidBdt: 0,
      attribution: {
        utmCampaign: ab.utmCampaign ?? undefined,
        landingPage: ab.landingPage ?? undefined,
      },
    });

    await this.prisma.client.abandonedCheckout.update({
      where: { id: ab.id },
      data: { status: AbandonedStatus.CONVERTED, convertedOrderId: order.id },
    });

    return order;
  }

  /**
   * Inline Order Edit & Upsell (updates customer info, moderator, fees, or items pre-dispatch).
   */
  async updateOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: UpdateOrderDto,
  ) {
    const existing = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId, businessId },
      include: { items: true },
    });
    if (!existing) throw new NotFoundException('Order not found.');

    if (
      existing.status === OrderStatus.DELIVERED ||
      existing.status === OrderStatus.RETURNED ||
      existing.status === OrderStatus.CANCELLED
    ) {
      throw new BadRequestException(
        `Cannot edit an order that is already ${existing.status}.`,
      );
    }

    if (dto.items && existing.stockDeducted) {
      throw new BadRequestException(
        'Cannot edit order items after physical dispatch has deducted stock.',
      );
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      let subtotalPoisha = existing.subtotalPoisha;
      let computedWeightGrams = existing.parcelWeightGrams;

      if (dto.items) {
        const oldPhysicalReqs = existing.items
          .filter((i) => i.variantId)
          .map((i) => ({ variantId: i.variantId!, quantity: i.quantity }));

        if (existing.stockReserved && oldPhysicalReqs.length > 0) {
          await this.inventory.releaseReservationInTx(
            tx,
            user.organizationId,
            businessId,
            oldPhysicalReqs,
          );
        }

        const skus = dto.items.map((i) => i.sku.trim().toUpperCase());
        const variantIds = dto.items
          .map((i) => i.variantId)
          .filter((id): id is string => Boolean(id));
        const matchedVariants = await tx.productVariant.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            OR: [
              { sku: { in: skus } },
              ...(variantIds.length > 0 ? [{ id: { in: variantIds } }] : []),
            ],
          },
        });
        const byId = new Map(matchedVariants.map((v) => [v.id, v]));
        const bySku = new Map(matchedVariants.map((v) => [v.sku, v]));

        subtotalPoisha = 0n;
        const itemCreates = dto.items.map((item) => {
          const upperSku = item.sku.trim().toUpperCase();
          const matched =
            (item.variantId ? byId.get(item.variantId) : undefined) ||
            bySku.get(upperSku);
          const unitPricePoisha = bdtToPoisha(item.unitPriceBdt);
          const lineTotalPoisha = unitPricePoisha * BigInt(item.quantity);
          subtotalPoisha += lineTotalPoisha;

          return {
            organizationId: user.organizationId,
            businessId,
            variantId: matched?.id ?? null,
            sku: matched?.sku ?? upperSku,
            title: item.title.trim(),
            variantLabel: item.variantLabel?.trim() || matched?.variantName || null,
            quantity: item.quantity,
            unitPricePoisha,
            unitCostPoisha: matched?.defaultCostPoisha ?? 0n,
            lineTotalPoisha,
            mtoSpec: item.mtoSpec
              ? (item.mtoSpec as Prisma.InputJsonValue)
              : Prisma.JsonNull,
          };
        });

        await tx.orderItem.deleteMany({ where: { orderId: existing.id } });
        await tx.orderItem.createMany({
          data: itemCreates.map((ic) => ({ ...ic, orderId: existing.id })),
        });

        computedWeightGrams = calculateParcelWeightGrams(
          dto.items.map((item) => {
            const upperSku = item.sku.trim().toUpperCase();
            const matched =
              (item.variantId ? byId.get(item.variantId) : undefined) ||
              bySku.get(upperSku);
            return { weightGrams: matched?.weightGrams ?? null, quantity: item.quantity };
          }),
        );

        if (existing.stockReserved) {
          const newPhysicalReqs = itemCreates
            .filter((i) => i.variantId)
            .map((i) => ({ variantId: i.variantId!, quantity: i.quantity }));
          if (newPhysicalReqs.length > 0) {
            await this.inventory.reserveStockInTx(
              tx,
              user.organizationId,
              businessId,
              newPhysicalReqs,
            );
          }
        }
      }

      const deliveryChargePoisha =
        dto.deliveryChargeBdt !== undefined
          ? bdtToPoisha(dto.deliveryChargeBdt)
          : existing.deliveryChargePoisha;
      const discountPoisha =
        dto.discountBdt !== undefined
          ? bdtToPoisha(dto.discountBdt)
          : existing.discountPoisha;
      const advancePaidPoisha =
        dto.advancePaidBdt !== undefined
          ? bdtToPoisha(dto.advancePaidBdt)
          : existing.advancePaidPoisha;

      const totalPoisha =
        subtotalPoisha + deliveryChargePoisha > discountPoisha
          ? subtotalPoisha + deliveryChargePoisha - discountPoisha
          : 0n;
      const codAmountPoisha = existing.isOfflineSale
        ? 0n
        : totalPoisha > advancePaidPoisha
          ? totalPoisha - advancePaidPoisha
          : 0n;
      const paymentStatus: PaymentStatus =
        (dto.paymentStatus as PaymentStatus | undefined) ||
        (advancePaidPoisha >= totalPoisha && totalPoisha > 0n
          ? PaymentStatus.PAID
          : advancePaidPoisha > 0n
            ? PaymentStatus.PARTIAL
            : PaymentStatus.UNPAID);

      const normalizedPhone = dto.customerPhone
        ? normalizeBdPhone(dto.customerPhone) ||
          dto.customerPhone.replace(/[^\d]/g, '')
        : existing.normalizedPhone;

      const finalWeightGrams =
        dto.parcelWeightGrams !== undefined
          ? dto.parcelWeightGrams
          : computedWeightGrams;

      const advanceDelta = advancePaidPoisha - existing.advancePaidPoisha;
      if (advanceDelta !== 0n && !existing.revenuePosted) {
        const payAccount = this.getAdvancePaymentAccountCode(existing.paymentMethod);
        const absDelta = advanceDelta > 0n ? advanceDelta : -advanceDelta;
        await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.ORDER_DELIVERY,
          sourceId: existing.id,
          description:
            advanceDelta > 0n
              ? `Additional Customer Advance received (${existing.orderNumber})`
              : `Customer Advance reduced/refunded (${existing.orderNumber})`,
          lines:
            advanceDelta > 0n
              ? [
                  {
                    accountCode: payAccount,
                    debitPoisha: absDelta,
                    creditPoisha: 0n,
                    description: `Advance collected (${existing.orderNumber})`,
                  },
                  {
                    accountCode: '2200',
                    debitPoisha: 0n,
                    creditPoisha: absDelta,
                    description: `Unearned Customer Advance (${existing.orderNumber})`,
                  },
                ]
              : [
                  {
                    accountCode: '2200',
                    debitPoisha: absDelta,
                    creditPoisha: 0n,
                    description: `Customer Advance adjusted (${existing.orderNumber})`,
                  },
                  {
                    accountCode: payAccount,
                    debitPoisha: 0n,
                    creditPoisha: absDelta,
                    description: `Advance refunded/adjusted (${existing.orderNumber})`,
                  },
                ],
        });
      }

      return tx.order.update({
        where: { id: existing.id },
        data: {
          ...(dto.customerName !== undefined
            ? { customerName: dto.customerName.trim() }
            : {}),
          ...(dto.customerPhone !== undefined
            ? { customerPhone: dto.customerPhone.trim(), normalizedPhone }
            : {}),
          ...(dto.customerAddress !== undefined
            ? { customerAddress: dto.customerAddress.trim() }
            : {}),
          ...(dto.district !== undefined
            ? { district: dto.district.trim() || null }
            : {}),
          ...(dto.upazila !== undefined
            ? { upazila: dto.upazila.trim() || null }
            : {}),
          ...(dto.customerNote !== undefined
            ? { customerNote: dto.customerNote.trim() || null }
            : {}),
          ...(dto.assignedToId !== undefined
            ? { assignedToId: dto.assignedToId || null }
            : {}),
          ...(dto.transactionId !== undefined
            ? { transactionId: dto.transactionId.trim() || null }
            : {}),
          ...(dto.couponCode !== undefined
            ? { couponCode: dto.couponCode.trim().toUpperCase() || null }
            : {}),
          ...(finalWeightGrams !== undefined ? { parcelWeightGrams: finalWeightGrams } : {}),
          subtotalPoisha,
          deliveryChargePoisha,
          discountPoisha,
          totalPoisha,
          advancePaidPoisha,
          codAmountPoisha,
          paymentStatus,
        },
        include: {
          items: true,
          shipment: true,
          assignedTo: { select: { id: true, fullName: true } },
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'ORDER_UPDATED',
      entityType: 'Order',
      entityId: existing.id,
      after: {
        orderNumber: updated.orderNumber,
        totalPoisha: updated.totalPoisha,
        codAmountPoisha: updated.codAmountPoisha,
      },
    });

    return updated;
  }

  /**
   * High-velocity bulk status transitions (Bulk Confirm, Bulk Packing, etc.).
   */
  async bulkUpdateStatus(
    user: AuthenticatedUser,
    businessId: string,
    dto: BulkUpdateOrderStatusDto,
  ) {
    const succeeded: string[] = [];
    const failed: Array<{ orderId: string; error: string }> = [];

    for (const orderId of dto.orderIds) {
      try {
        await this.updateStatus(user, user.organizationId, businessId, orderId, {
          status: dto.status,
          note: dto.note,
          cancelReasonCode: dto.cancelReasonCode,
          cancelReasonNote: dto.cancelReasonNote,
        });
        succeeded.push(orderId);
      } catch (err) {
        failed.push({
          orderId,
          error: err instanceof Error ? err.message : 'Status update failed',
        });
      }
    }

    return {
      total: dto.orderIds.length,
      succeededCount: succeeded.length,
      failedCount: failed.length,
      succeeded,
      failed,
    };
  }

  /**
   * Customer 360 CRM & Fraud Profile for a BD phone number.
   */
  async getCustomerProfile(
    user: AuthenticatedUser,
    businessId: string,
    rawPhone: string,
  ) {
    const normalizedPhone =
      normalizeBdPhone(rawPhone) || rawPhone.replace(/[^\d]/g, '');

    const [orders, fraudCache, blacklistMatches, otherBizCount] =
      await Promise.all([
        this.prisma.client.order.findMany({
          where: {
            organizationId: user.organizationId,
            businessId,
            normalizedPhone,
          },
          include: {
            items: { select: { title: true, quantity: true, sku: true } },
            shipment: { select: { provider: true, trackingCode: true, status: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        this.prisma.client.fraudScoreCache.findUnique({
          where: {
            organizationId_normalizedPhone: {
              organizationId: user.organizationId,
              normalizedPhone,
            },
          },
        }),
        this.prisma.client.fraudBlacklistEntry.findMany({
          where: {
            organizationId: user.organizationId,
            normalizedPhone,
            isActive: true,
          },
          include: { business: { select: { id: true, name: true } } },
        }),
        this.prisma.client.order.count({
          where: {
            organizationId: user.organizationId,
            businessId: { not: businessId },
            normalizedPhone,
          },
        }),
      ]);

    const deliveredOrders = orders.filter(
      (o) =>
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED,
    );
    const returnedOrders = orders.filter(
      (o) => o.status === OrderStatus.RETURNED,
    );
    const cancelledOrders = orders.filter(
      (o) => o.status === OrderStatus.CANCELLED,
    );
    const lifetimeSpendPoisha = deliveredOrders.reduce(
      (s, o) => s + o.totalPoisha,
      0n,
    );
    const shippedCount = deliveredOrders.length + returnedOrders.length;
    const businessDeliveryRatePct =
      shippedCount > 0
        ? Math.round((deliveredOrders.length / shippedCount) * 1000) / 10
        : null;

    return {
      normalizedPhone,
      stats: {
        totalOrders: orders.length,
        deliveredCount: deliveredOrders.length,
        returnedCount: returnedOrders.length,
        cancelledCount: cancelledOrders.length,
        lifetimeSpendPoisha,
        businessDeliveryRatePct,
        otherBusinessesOrderCount: otherBizCount,
      },
      fraudCache,
      blacklistMatches,
      orders,
    };
  }

  /**
   * Warehouse Batch Picklist & 4x6 Thermal Sticker Payload (expands Virtual Bundles).
   */
  async generatePicklist(
    user: AuthenticatedUser,
    businessId: string,
    orderIds: string[],
  ) {
    const [business, orders] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { name: true, phone: true, address: true, invoicePrefix: true },
      }),
      this.prisma.client.order.findMany({
        where: {
          id: { in: orderIds },
          organizationId: user.organizationId,
          businessId,
        },
        include: {
          items: true,
          shipment: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    if (!business) throw new NotFoundException('Business workspace not found.');

    const variantIds = [
      ...new Set(
        orders.flatMap((o) =>
          o.items.map((i) => i.variantId).filter((v): v is string => Boolean(v)),
        ),
      ),
    ];

    const variants =
      variantIds.length > 0
        ? await this.prisma.client.productVariant.findMany({
            where: { businessId, id: { in: variantIds } },
            include: {
              product: { select: { name: true, isBundle: true } },
              bundleComponents: {
                include: {
                  componentVariant: {
                    select: {
                      id: true,
                      sku: true,
                      variantName: true,
                      product: { select: { name: true } },
                    },
                  },
                },
              },
            },
          })
        : [];

    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const pickMap = new Map<
      string,
      {
        sku: string;
        productName: string;
        variantName: string;
        totalQty: number;
        orderNumbers: Set<string>;
      }
    >();

    for (const o of orders) {
      for (const item of o.items) {
        const v = item.variantId ? variantMap.get(item.variantId) : undefined;
        if (v && v.product.isBundle && v.bundleComponents.length > 0) {
          for (const comp of v.bundleComponents) {
            const key = comp.componentVariant.sku;
            const cur = pickMap.get(key) || {
              sku: comp.componentVariant.sku,
              productName: comp.componentVariant.product.name,
              variantName: comp.componentVariant.variantName,
              totalQty: 0,
              orderNumbers: new Set<string>(),
            };
            cur.totalQty += comp.quantity * item.quantity;
            cur.orderNumbers.add(o.orderNumber);
            pickMap.set(key, cur);
          }
        } else {
          const key = item.sku;
          const cur = pickMap.get(key) || {
            sku: item.sku,
            productName: v?.product.name || item.title,
            variantName: v?.variantName || item.variantLabel || 'Standard',
            totalQty: 0,
            orderNumbers: new Set<string>(),
          };
          cur.totalQty += item.quantity;
          cur.orderNumbers.add(o.orderNumber);
          pickMap.set(key, cur);
        }
      }
    }

    return {
      business,
      generatedAt: new Date().toISOString(),
      pickItems: [...pickMap.values()].map((p) => ({
        sku: p.sku,
        productName: p.productName,
        variantName: p.variantName,
        totalQty: p.totalQty,
        orderNumbers: [...p.orderNumbers],
      })),
      orders,
    };
  }

  async notifyConnectedWebsites(
    organizationId: string,
    businessId: string,
    eventPayload: Record<string, unknown>,
  ) {
    const eventName = String(eventPayload.type || 'order.status_changed');
    return this.webhooks.broadcast(
      organizationId,
      businessId,
      eventName,
      eventPayload,
    );
  }

  /**
   * Operations & Moderator Analytics: Structured Cancel Reason Breakdown + Moderator Leaderboard.
   */
  async getOpsAnalytics(
    organizationId: string,
    businessId: string,
    days = 30,
  ) {
    const windowDays = Math.min(365, Math.max(1, Number(days || 30)));
    const since = getDhakaDayStart(windowDays - 1);

    const orders = await this.prisma.client.order.findMany({
      where: {
        organizationId,
        businessId,
        isOfflineSale: false,
        createdAt: { gte: since },
      },
      select: {
        id: true,
        status: true,
        cancelReasonCode: true,
        totalPoisha: true,
        assignedToId: true,
        assignedTo: { select: { id: true, fullName: true } },
      },
    });

    const cancelled = orders.filter((o) => o.status === OrderStatus.CANCELLED);
    const reasonCounts = new Map<string, number>();
    for (const o of cancelled) {
      const code = o.cancelReasonCode || 'UNSPECIFIED';
      reasonCounts.set(code, (reasonCounts.get(code) ?? 0) + 1);
    }

    const cancelReasons = [...reasonCounts.entries()]
      .map(([code, count]) => ({
        code,
        labelEn: getCancelReasonLabel(code === 'UNSPECIFIED' ? null : code, 'en'),
        labelBn: getCancelReasonLabel(code === 'UNSPECIFIED' ? null : code, 'bn'),
        count,
        sharePct:
          cancelled.length > 0
            ? Math.round((count / cancelled.length) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const modMap = new Map<
      string,
      {
        userId: string;
        fullName: string;
        totalAssigned: number;
        confirmedCount: number;
        deliveredCount: number;
        returnedCount: number;
        cancelledCount: number;
        deliveredRevenuePoisha: bigint;
      }
    >();

    const confirmedStates = new Set<OrderStatus>([
      OrderStatus.CONFIRMED,
      OrderStatus.PACKING,
      OrderStatus.DISPATCHED,
      OrderStatus.DELIVERED,
      OrderStatus.PARTIAL_DELIVERED,
      OrderStatus.RETURNED,
    ]);

    for (const o of orders) {
      const uid = o.assignedToId || 'UNASSIGNED';
      const uname = o.assignedTo?.fullName || 'Unassigned Queue';
      const cur = modMap.get(uid) || {
        userId: uid,
        fullName: uname,
        totalAssigned: 0,
        confirmedCount: 0,
        deliveredCount: 0,
        returnedCount: 0,
        cancelledCount: 0,
        deliveredRevenuePoisha: 0n,
      };
      cur.totalAssigned += 1;
      if (confirmedStates.has(o.status)) cur.confirmedCount += 1;
      if (
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED
      ) {
        cur.deliveredCount += 1;
        cur.deliveredRevenuePoisha += o.totalPoisha;
      } else if (o.status === OrderStatus.RETURNED) {
        cur.returnedCount += 1;
      } else if (o.status === OrderStatus.CANCELLED) {
        cur.cancelledCount += 1;
      }
      modMap.set(uid, cur);
    }

    const moderatorPerformance = [...modMap.values()]
      .map((m) => {
        const shipped = m.deliveredCount + m.returnedCount;
        return {
          ...m,
          confirmRatePct:
            m.totalAssigned > 0
              ? Math.round((m.confirmedCount / m.totalAssigned) * 1000) / 10
              : 0,
          deliveryRatePct:
            shipped > 0
              ? Math.round((m.deliveredCount / shipped) * 1000) / 10
              : 0,
        };
      })
      .sort((a, b) => b.totalAssigned - a.totalAssigned);

    return {
      windowDays,
      totalOrders: orders.length,
      cancelledCount: cancelled.length,
      cancelReasons,
      moderatorPerformance,
    };
  }

  /**
   * Unified Multi-Business Order Inbox across all businesses the user has `orders:read` access to.
   */
  async listUnifiedOrders(
    user: AuthenticatedUser,
    query: {
      page?: number;
      limit?: number;
      businessId?: string;
      status?: string;
      source?: string;
      fraudStatus?: string;
      dateFilter?: string;
      search?: string;
    },
  ) {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));

    const accessibleBusinesses = user.isSuperAdmin
      ? await this.prisma.client.business.findMany({
          where: { organizationId: user.organizationId, isActive: true },
          select: {
            id: true,
            name: true,
            slug: true,
            invoicePrefix: true,
            operationalSettings: true,
          },
          orderBy: { name: 'asc' },
        })
      : await this.prisma.client.business.findMany({
          where: {
            organizationId: user.organizationId,
            isActive: true,
            id: {
              in: user.memberships
                .filter((m) => hasPermission(m.role as UserRole, 'orders:read'))
                .map((m) => m.businessId),
            },
          },
          select: {
            id: true,
            name: true,
            slug: true,
            invoicePrefix: true,
            operationalSettings: true,
          },
          orderBy: { name: 'asc' },
        });

    const allowedIds = accessibleBusinesses.map((b) => b.id);
    if (allowedIds.length === 0) {
      return {
        items: [],
        total: 0,
        page,
        limit,
        funnelCounts: {},
        byBusinessCounts: {},
        accessibleBusinesses: [],
      };
    }

    const filteredBizIds =
      query.businessId &&
      query.businessId !== 'ALL' &&
      allowedIds.includes(query.businessId)
        ? [query.businessId]
        : allowedIds;

    const baseScopeWhere: Prisma.OrderWhereInput = {
      organizationId: user.organizationId,
      businessId: { in: allowedIds },
    };

    const where: Prisma.OrderWhereInput = {
      organizationId: user.organizationId,
      businessId: { in: filteredBizIds },
    };

    if (query.status && query.status !== 'ALL') {
      where.status = query.status as OrderStatus;
    }
    if (query.source && query.source !== 'ALL') {
      where.source = query.source as OrderSource;
    }
    if (query.fraudStatus && query.fraudStatus !== 'ALL') {
      where.fraudStatus = query.fraudStatus as FraudRiskStatus;
    }
    if (query.dateFilter && query.dateFilter !== 'ALL') {
      if (query.dateFilter === 'TODAY') {
        where.createdAt = { gte: getDhakaDayStart(0) };
      } else if (query.dateFilter === 'YESTERDAY') {
        where.createdAt = {
          gte: getDhakaDayStart(1),
          lt: getDhakaDayStart(0),
        };
      } else if (query.dateFilter === 'LAST7DAYS') {
        where.createdAt = { gte: getDhakaDayStart(6) };
      } else if (query.dateFilter === 'THIS_MONTH') {
        const start = getDhakaDayStart(0);
        start.setUTCDate(1);
        where.createdAt = { gte: start };
      }
    }

    const search = query.search?.trim();
    if (search) {
      const normalized = normalizeBdPhone(search);
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search } },
        ...(normalized ? [{ normalizedPhone: { contains: normalized } }] : []),
        { customerAddress: { contains: search, mode: 'insensitive' } },
        { transactionId: { contains: search, mode: 'insensitive' } },
        { shipment: { trackingCode: { contains: search, mode: 'insensitive' } } },
        { shipment: { consignmentId: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [rawItems, total, statusGroups, businessGroups] = await Promise.all([
      this.prisma.client.order.findMany({
        where,
        include: {
          business: {
            select: {
              id: true,
              name: true,
              slug: true,
              invoicePrefix: true,
              operationalSettings: true,
            },
          },
          items: true,
          shipment: true,
          assignedTo: { select: { id: true, fullName: true } },
          notes: {
            orderBy: { createdAt: 'desc' },
            take: 2,
            include: { author: { select: { fullName: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.client.order.count({ where }),
      this.prisma.client.order.groupBy({
        by: ['status'],
        where: {
          organizationId: user.organizationId,
          businessId: { in: filteredBizIds },
        },
        _count: { _all: true },
      }),
      this.prisma.client.order.groupBy({
        by: ['businessId'],
        where: baseScopeWhere,
        _count: { _all: true },
      }),
    ]);

    const items = await this.hydrateOrdersWithCachedFraud(
      user.organizationId,
      rawItems.map((o) => ({
        ...o,
        business: {
          ...o.business,
          operationalSettings: parseOperationalSettings(o.business.operationalSettings),
        },
      })),
    );

    const funnelCounts: Record<string, number> = {};
    for (const g of statusGroups) {
      funnelCounts[g.status] = g._count._all;
    }

    const byBusinessCounts: Record<string, number> = {};
    for (const b of businessGroups) {
      byBusinessCounts[b.businessId] = b._count._all;
    }

    return {
      items,
      total,
      page,
      limit,
      funnelCounts,
      byBusinessCounts,
      accessibleBusinesses: accessibleBusinesses.map((b) => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        invoicePrefix: b.invoicePrefix,
        operationalSettings: parseOperationalSettings(b.operationalSettings),
      })),
    };
  }

  /**
   * P1: Record customer refund with atomic double-entry accounting.
   * - Pre-delivery (!revenuePosted): clears Unearned Customer Advance (Dr 2200 / Cr Cash/Bank/MFS).
   * - Post-delivery (revenuePosted): posts Sales Returns & Refunds contra-revenue (Dr 4100 / Cr Cash/Bank/MFS).
   */
  async recordOrderRefund(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: CreateOrderRefundDto,
  ) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId, businessId },
      include: { refunds: true },
    });
    if (!order) throw new NotFoundException('Order not found.');

    const amountPoisha = bdtToPoisha(dto.amountBdt);
    if (amountPoisha <= 0n) {
      throw new BadRequestException('Refund amount must be positive.');
    }

    const alreadyRefunded = order.refunds.reduce(
      (sum, r) => sum + r.amountPoisha,
      0n,
    );
    const refundCeilingPoisha = order.revenuePosted
      ? order.totalPoisha
      : order.advancePaidPoisha;

    if (refundCeilingPoisha <= 0n) {
      throw new BadRequestException(
        order.revenuePosted
          ? 'This order has zero billed total to refund.'
          : 'This order has no collected advance deposit to refund before delivery.',
      );
    }

    const remainingRefundable =
      refundCeilingPoisha > alreadyRefunded
        ? refundCeilingPoisha - alreadyRefunded
        : 0n;

    if (amountPoisha > remainingRefundable) {
      throw new BadRequestException(
        `Refund exceeds maximum refundable balance of ৳${(Number(remainingRefundable) / 100).toFixed(2)}.`,
      );
    }

    const payAcct = ['1000', '1010', '1020'].includes(
      dto.paymentAccountCode || '',
    )
      ? dto.paymentAccountCode!
      : '1020';
    const debitAcct = order.revenuePosted ? '4100' : '2200';
    const refundDate = dto.refundDate ? new Date(dto.refundDate) : new Date();

    const result = await this.prisma.client.$transaction(async (tx) => {
      const je = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        entryDate: refundDate,
        sourceType: JournalSourceType.REVERSAL,
        sourceId: order.id,
        description: `Order Refund ${order.orderNumber}: ${dto.reason.trim()}`,
        lines: [
          {
            accountCode: debitAcct,
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: order.revenuePosted
              ? `Sales refund (${order.orderNumber})`
              : `Advance deposit refund (${order.orderNumber})`,
          },
          {
            accountCode: payAcct,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `Refund disbursed via ${payAcct}${dto.referenceNo ? ` [${dto.referenceNo.trim()}]` : ''}`,
          },
        ],
      });

      const refund = await tx.orderRefund.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          orderId: order.id,
          refundDate,
          amountPoisha,
          paymentAccountCode: payAcct,
          reason: dto.reason.trim(),
          referenceNo: dto.referenceNo?.trim() || null,
          journalEntryId: je.id,
          createdById: user.id,
        },
      });

      const newTotalRefunded = alreadyRefunded + amountPoisha;
      const nextPaymentStatus =
        newTotalRefunded >= refundCeilingPoisha
          ? PaymentStatus.REFUNDED
          : order.paymentStatus;

      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: nextPaymentStatus },
      });

      await tx.orderNote.create({
        data: {
          orderId: order.id,
          authorId: user.id,
          callTag: 'NOTE',
          content: `Refunded ৳${(Number(amountPoisha) / 100).toFixed(2)} via ${payAcct} (${dto.reason.trim()})${dto.referenceNo ? ` Ref: ${dto.referenceNo.trim()}` : ''}.`,
        },
      });

      return { refund, journalEntryId: je.id, paymentStatus: nextPaymentStatus };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'ORDER_REFUNDED',
      entityType: 'OrderRefund',
      entityId: result.refund.id,
      after: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountPoisha,
        debitAccountCode: debitAcct,
        paymentAccountCode: payAcct,
      },
    });

    return result;
  }

  /**
   * P1: Create a linked exchange/replacement order referencing the original order
   * and optionally queuing warehouse return inspection on the original order.
   */
  async createExchangeOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: CreateOrderExchangeDto,
  ) {
    const original = await this.prisma.client.order.findFirst({
      where: { id: orderId, organizationId: user.organizationId, businessId },
      include: {
        returnInspections: {
          where: { status: ReturnInspectionStatus.PENDING_INSPECTION },
        },
      },
    });
    if (!original) throw new NotFoundException('Original order not found.');
    if (original.status === OrderStatus.CANCELLED) {
      throw new BadRequestException(
        'Cannot create an exchange from a cancelled order.',
      );
    }

    const notePrefix = `[Exchange for ${original.orderNumber}]`;
    const combinedNote = dto.reason?.trim()
      ? `${notePrefix} ${dto.reason.trim()}`
      : notePrefix;

    const created = await this.createOrderInternal({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      parentOrderId: original.id,
      source: original.source,
      customerName: original.customerName,
      customerPhone: original.customerPhone,
      customerAddress: original.customerAddress,
      district: original.district ?? undefined,
      upazila: original.upazila ?? undefined,
      customerNote: combinedNote,
      items: dto.items,
      deliveryChargeBdt: dto.deliveryChargeBdt ?? 0,
      discountBdt: dto.discountBdt ?? 0,
      paymentMethod: (dto.paymentMethod as PaymentMethod) || PaymentMethod.COD,
      advancePaidBdt: dto.advancePaidBdt ?? 0,
    });

    let returnInspectionQueued = false;
    if (
      (dto.queueReturnInspection ?? true) &&
      original.stockDeducted &&
      original.returnInspections.length === 0
    ) {
      await this.prisma.client.returnInspection.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          orderId: original.id,
          status: ReturnInspectionStatus.PENDING_INSPECTION,
          inspectionNote: `Exchange return queued for ${created.order.orderNumber}${dto.reason?.trim() ? `: ${dto.reason.trim()}` : ''}`,
        },
      });
      returnInspectionQueued = true;
    }

    await this.prisma.client.orderNote.create({
      data: {
        orderId: original.id,
        authorId: user.id,
        callTag: 'NOTE',
        content: `Exchange order ${created.order.orderNumber} created${dto.reason?.trim() ? ` (${dto.reason.trim()})` : ''}.${returnInspectionQueued ? ' Warehouse return inspection queued.' : ''}`,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'ORDER_EXCHANGE_CREATED',
      entityType: 'Order',
      entityId: created.order.id,
      after: {
        originalOrderId: original.id,
        originalOrderNumber: original.orderNumber,
        exchangeOrderNumber: created.order.orderNumber,
        returnInspectionQueued,
      },
    });

    return {
      exchangeOrder: created.order,
      originalOrderId: original.id,
      originalOrderNumber: original.orderNumber,
      returnInspectionQueued,
    };
  }
}
