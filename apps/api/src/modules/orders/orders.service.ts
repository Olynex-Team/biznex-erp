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
} from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  calculateParcelWeightGrams,
  getCancelReasonLabel,
  hasPermission,
  normalizeBdPhone,
  parseOperationalSettings,
  UserRole,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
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
  ) {}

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
      where: { id: params.businessId },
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

      const createdOrder = await tx.order.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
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

      return createdOrder;
    });

    if (params.couponCode?.trim()) {
      await this.prisma.client.coupon
        .updateMany({
          where: {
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
        select: { invoicePrefix: true, orderSequence: true },
      });
      const year = now.getUTCFullYear();
      const orderNumber = `POS-${biz.invoicePrefix}-${year}-${String(biz.orderSequence).padStart(5, '0')}`;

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

      return tx.order.create({
        data: {
          organizationId: user.organizationId,
          businessId,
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
    });

    // Auto-post balanced Double-Entry Journal for Offline POS Sale (Revenue + Splits + COGS)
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
        description: `POS payment (${order.orderNumber})`,
      });
    }

    if (totalPoisha > 0n) {
      lines.push({
        accountCode: '4010',
        debitPoisha: 0n,
        creditPoisha: totalPoisha,
        description: `Offline Showroom/POS Revenue (${order.orderNumber})`,
      });
    }

    if (order.totalCogsPoisha > 0n) {
      lines.push(
        {
          accountCode: '5000',
          debitPoisha: order.totalCogsPoisha,
          creditPoisha: 0n,
          description: `Historical Batch COGS (${order.orderNumber})`,
        },
        {
          accountCode: '1220',
          debitPoisha: 0n,
          creditPoisha: order.totalCogsPoisha,
          description: `Inventory deduction (${order.orderNumber})`,
        },
      );
    }

    if (lines.length >= 2) {
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.POS_SALE,
        sourceId: order.id,
        description: `Offline Quick POS Sale ${order.orderNumber}`,
        lines,
      });
    }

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
    const now = new Date();
    const physicalReqs = existing.items
      .filter((i) => i.variantId)
      .map((i) => ({ variantId: i.variantId!, quantity: i.quantity }));

    const deliveryFeePoisha = bdtToPoisha(dto.deliveryFeeBdt ?? 0);
    const codFeePoisha = bdtToPoisha(dto.codFeeBdt ?? 0);
    const returnFeePoisha = bdtToPoisha(dto.returnFeeBdt ?? 0);

    const updated = await this.prisma.client.$transaction(async (tx) => {
      let stockReserved = existing.stockReserved;
      let stockDeducted = existing.stockDeducted;
      let totalCogsPoisha = existing.totalCogsPoisha;

      // 1. Soft-reserve on CONFIRMED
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

      // 2. Physical Stock-Out Boundary on DISPATCHED / DELIVERED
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

        for (const item of existing.items) {
          if (!item.variantId) continue;
          const costInfo = deduction.perRequestedVariant.get(item.variantId);
          if (costInfo) {
            await tx.orderItem.update({
              where: { id: item.id },
              data: { unitCostPoisha: costInfo.averageUnitCostPoisha },
            });
          }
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

    // 5. Auto-Post Balanced Double-Entry Accounting on DELIVERED (Idempotent via revenuePosted flag)
    if (
      targetStatus === OrderStatus.DELIVERED &&
      !existing.revenuePosted &&
      updated.totalPoisha > 0n
    ) {
      const lines: BalancedJournalLineInput[] = [];
      const productRevPoisha =
        updated.totalPoisha > updated.deliveryChargePoisha
          ? updated.totalPoisha - updated.deliveryChargePoisha
          : updated.totalPoisha;

      if (updated.codAmountPoisha > 0n) {
        lines.push({
          accountCode: '1100',
          debitPoisha: updated.codAmountPoisha,
          creditPoisha: 0n,
          description: `Courier COD Receivable (${updated.orderNumber})`,
        });
      }
      if (updated.advancePaidPoisha > 0n) {
        lines.push({
          accountCode: '1020',
          debitPoisha: updated.advancePaidPoisha,
          creditPoisha: 0n,
          description: `Advance Payment (${updated.orderNumber})`,
        });
      }
      if (productRevPoisha > 0n) {
        lines.push({
          accountCode: '4000',
          debitPoisha: 0n,
          creditPoisha: productRevPoisha,
          description: `Online Sales Revenue (${updated.orderNumber})`,
        });
      }
      if (updated.deliveryChargePoisha > 0n) {
        lines.push({
          accountCode: '4030',
          debitPoisha: 0n,
          creditPoisha: updated.deliveryChargePoisha,
          description: `Delivery Charge Collected (${updated.orderNumber})`,
        });
      }
      if (updated.totalCogsPoisha > 0n) {
        lines.push(
          {
            accountCode: '5000',
            debitPoisha: updated.totalCogsPoisha,
            creditPoisha: 0n,
            description: `Historical Batch COGS (${updated.orderNumber})`,
          },
          {
            accountCode: '1220',
            debitPoisha: 0n,
            creditPoisha: updated.totalCogsPoisha,
            description: `Finished Goods Dispatched (${updated.orderNumber})`,
          },
        );
      }

      const courierFeeTotal = deliveryFeePoisha + codFeePoisha;
      if (courierFeeTotal > 0n) {
        lines.push(
          {
            accountCode: '5100',
            debitPoisha: courierFeeTotal,
            creditPoisha: 0n,
            description: `Courier Delivery & COD Charge (${updated.orderNumber})`,
          },
          {
            accountCode: '1100',
            debitPoisha: 0n,
            creditPoisha: courierFeeTotal,
            description: `Courier Fee Deduction (${updated.orderNumber})`,
          },
        );
      }

      if (lines.length >= 2) {
        await this.ledger.postBalancedEntry({
          organizationId,
          businessId,
          actorUserId: user?.id,
          sourceType: JournalSourceType.ORDER_DELIVERY,
          sourceId: updated.id,
          description: `Delivered Order ${updated.orderNumber}`,
          lines,
        });
        await this.prisma.client.order.update({
          where: { id: updated.id },
          data: { revenuePosted: true },
        });
      }
    }

    // 6. Auto-Post Courier Return Fee Expense on RETURNED
    if (targetStatus === OrderStatus.RETURNED && returnFeePoisha > 0n) {
      await this.ledger.postBalancedEntry({
        organizationId,
        businessId,
        actorUserId: user?.id,
        sourceType: JournalSourceType.COURIER_RETURN,
        sourceId: updated.id,
        description: `Courier Return / RTO Fee (${updated.orderNumber})`,
        lines: [
          {
            accountCode: '5110',
            debitPoisha: returnFeePoisha,
            creditPoisha: 0n,
            description: `Return fee (${updated.orderNumber})`,
          },
          {
            accountCode: '1100',
            debitPoisha: 0n,
            creditPoisha: returnFeePoisha,
            description: `Deducted from Courier Receivable (${updated.orderNumber})`,
          },
        ],
      });
    }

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
}
