import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AdPlatform,
  ExpenseCategory,
  JournalSourceType,
  OrderStatus,
  StockMovementType,
} from '@biznex/database';
import { bdtToPoisha, poishaToBdt } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateAdSpendDto } from './marketing.dto';

@Injectable()
export class MarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async listAdSpend(organizationId: string, businessId: string) {
    const entries = await this.prisma.client.adSpendEntry.findMany({
      where: { organizationId, businessId },
      include: {
        product: { select: { id: true, name: true } },
        createdBy: { select: { fullName: true } },
      },
      orderBy: [{ spendDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });

    const totalBdtPoisha = entries.reduce((s, e) => s + e.bdtAmountPoisha, 0n);
    const totalUsdCents = entries.reduce((s, e) => s + (e.usdAmountCents ?? 0), 0);

    return { entries, totalBdtPoisha, totalUsdCents };
  }

  async recordAdSpend(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateAdSpendDto,
  ) {
    let bdtAmountPoisha = 0n;
    let usdAmountCents: number | null = null;
    let exchangeRatePoishaPerUsd: number | null = null;

    if (
      dto.usdAmount !== undefined &&
      dto.usdAmount > 0 &&
      dto.exchangeRateBdtPerUsd !== undefined &&
      dto.exchangeRateBdtPerUsd > 0
    ) {
      usdAmountCents = Math.round(dto.usdAmount * 100);
      exchangeRatePoishaPerUsd = Math.round(dto.exchangeRateBdtPerUsd * 100);
      // (usdCents * ratePoisha) / 100 = exact integer poisha
      bdtAmountPoisha =
        (BigInt(usdAmountCents) * BigInt(exchangeRatePoishaPerUsd) + 50n) / 100n;
    } else if (dto.bdtAmount !== undefined && dto.bdtAmount > 0) {
      bdtAmountPoisha = bdtToPoisha(dto.bdtAmount);
    } else {
      throw new BadRequestException(
        'Provide either bdtAmount OR both usdAmount and exchangeRateBdtPerUsd.',
      );
    }

    const payCode = dto.paymentAccountCode || '1010';
    const spendDate = new Date(dto.spendDate);

    return this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        entryDate: spendDate,
        description: `Ad Spend (${dto.platform}${dto.campaignName ? ` · ${dto.campaignName}` : ''})`,
        lines: [
          {
            accountCode: '6000',
            debitPoisha: bdtAmountPoisha,
            creditPoisha: 0n,
            description: dto.campaignName || `${dto.platform} Ad Spend`,
          },
          {
            accountCode: payCode,
            debitPoisha: 0n,
            creditPoisha: bdtAmountPoisha,
            description: `Ad payment (${dto.platform})`,
          },
        ],
      });

      return tx.adSpendEntry.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          spendDate,
          platform: dto.platform as AdPlatform,
          productId: dto.productId || null,
          campaignName: dto.campaignName?.trim() || null,
          usdAmountCents,
          exchangeRatePoishaPerUsd,
          bdtAmountPoisha,
          paymentAccountCode: payCode,
          note: dto.note?.trim() || null,
          journalEntryId: journal.id,
          createdById: user.id,
        },
        include: { product: { select: { id: true, name: true } } },
      });
    });
  }

  async getMarketingAnalytics(organizationId: string, businessId: string) {
    const [adEntries, orders] = await Promise.all([
      this.prisma.client.adSpendEntry.findMany({
        where: { organizationId, businessId },
        include: { product: { select: { id: true, name: true } } },
      }),
      this.prisma.client.order.findMany({
        where: { organizationId, businessId, isOfflineSale: false },
        include: {
          items: {
            include: {
              variant: { select: { productId: true, product: { select: { name: true } } } },
            },
          },
        },
      }),
    ]);

    const totalAdSpendPoisha = adEntries.reduce(
      (s, e) => s + e.bdtAmountPoisha,
      0n,
    );
    const rawOrders = orders.length;
    const confirmedOrders = orders.filter((o) =>
      (
        [
          OrderStatus.CONFIRMED,
          OrderStatus.PACKING,
          OrderStatus.DISPATCHED,
          OrderStatus.DELIVERED,
          OrderStatus.PARTIAL_DELIVERED,
          OrderStatus.RETURNED,
        ] as OrderStatus[]
      ).includes(o.status),
    ).length;
    const deliveredOrdersList = orders.filter(
      (o) =>
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED,
    );
    const deliveredOrders = deliveredOrdersList.length;
    const returnedOrders = orders.filter(
      (o) => o.status === OrderStatus.RETURNED,
    ).length;

    const deliveredRevenuePoisha = deliveredOrdersList.reduce(
      (s, o) => s + o.totalPoisha,
      0n,
    );
    const deliveredCogsPoisha = deliveredOrdersList.reduce(
      (s, o) => s + o.totalCogsPoisha,
      0n,
    );

    const costPerRawOrderPoisha =
      rawOrders > 0 ? totalAdSpendPoisha / BigInt(rawOrders) : 0n;
    const costPerConfirmedOrderPoisha =
      confirmedOrders > 0 ? totalAdSpendPoisha / BigInt(confirmedOrders) : 0n;
    const costPerDeliveredOrderPoisha =
      deliveredOrders > 0 ? totalAdSpendPoisha / BigInt(deliveredOrders) : 0n;
    const deliveredRoas =
      totalAdSpendPoisha > 0n
        ? Number((deliveredRevenuePoisha * 100n) / totalAdSpendPoisha) / 100
        : 0;

    // Product-level contribution map
    const productStats = new Map<
      string,
      {
        productId: string;
        productName: string;
        adSpendPoisha: bigint;
        deliveredUnits: number;
        deliveredRevenuePoisha: bigint;
        cogsPoisha: bigint;
      }
    >();

    for (const ad of adEntries) {
      if (!ad.productId || !ad.product) continue;
      const cur = productStats.get(ad.productId) || {
        productId: ad.productId,
        productName: ad.product.name,
        adSpendPoisha: 0n,
        deliveredUnits: 0,
        deliveredRevenuePoisha: 0n,
        cogsPoisha: 0n,
      };
      cur.adSpendPoisha += ad.bdtAmountPoisha;
      productStats.set(ad.productId, cur);
    }

    for (const ord of deliveredOrdersList) {
      for (const item of ord.items) {
        const pid = item.variant?.productId || `sku:${item.sku}`;
        const pname = item.variant?.product?.name || item.title;
        const cur = productStats.get(pid) || {
          productId: pid,
          productName: pname,
          adSpendPoisha: 0n,
          deliveredUnits: 0,
          deliveredRevenuePoisha: 0n,
          cogsPoisha: 0n,
        };
        cur.deliveredUnits += item.quantity;
        cur.deliveredRevenuePoisha += item.lineTotalPoisha;
        cur.cogsPoisha += item.unitCostPoisha * BigInt(item.quantity);
        productStats.set(pid, cur);
      }
    }

    const byProduct = [...productStats.values()].map((p) => ({
      ...p,
      netContributionPoisha:
        p.deliveredRevenuePoisha - p.cogsPoisha - p.adSpendPoisha,
      roas:
        p.adSpendPoisha > 0n
          ? Number((p.deliveredRevenuePoisha * 100n) / p.adSpendPoisha) / 100
          : 0,
    }));

    return {
      summary: {
        totalAdSpendPoisha,
        rawOrders,
        confirmedOrders,
        deliveredOrders,
        returnedOrders,
        confirmationRatePct:
          rawOrders > 0 ? Math.round((confirmedOrders / rawOrders) * 10000) / 100 : 0,
        deliverySuccessPct:
          confirmedOrders > 0
            ? Math.round((deliveredOrders / confirmedOrders) * 10000) / 100
            : 0,
        deliveredRevenuePoisha,
        deliveredCogsPoisha,
        costPerRawOrderPoisha,
        costPerConfirmedOrderPoisha,
        costPerDeliveredOrderPoisha,
        deliveredRoas,
      },
      byProduct,
    };
  }

  /**
   * Phase 2 Real-Time Product Profit Engine (Live Actual Mode + Pre-Loaded What-If Simulator Defaults).
   * Combines real delivered online + offline POS revenue, locked historical batch COGS,
   * product ad spend, actual courier/COD/return fees, damage/expiry losses, and operating overhead.
   */
  async getLiveProductProfitability(
    organizationId: string,
    businessId: string,
    days = 30,
  ) {
    const since =
      days > 0 ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : undefined;

    const [orders, adEntries, expenses, damageMovements] = await Promise.all([
      this.prisma.client.order.findMany({
        where: {
          organizationId,
          businessId,
          ...(since ? { createdAt: { gte: since } } : {}),
        },
        include: {
          items: {
            include: {
              variant: {
                select: {
                  productId: true,
                  product: { select: { id: true, name: true, sourcingMode: true } },
                },
              },
            },
          },
          shipment: {
            select: {
              deliveryFeePoisha: true,
              codFeePoisha: true,
              returnFeePoisha: true,
            },
          },
        },
      }),
      this.prisma.client.adSpendEntry.findMany({
        where: {
          organizationId,
          businessId,
          ...(since ? { spendDate: { gte: since } } : {}),
        },
        include: { product: { select: { id: true, name: true, sourcingMode: true } } },
      }),
      this.prisma.client.expense.findMany({
        where: {
          organizationId,
          businessId,
          ...(since ? { expenseDate: { gte: since } } : {}),
        },
        select: { category: true, amountPoisha: true },
      }),
      this.prisma.client.stockMovement.findMany({
        where: {
          organizationId,
          businessId,
          movementType: StockMovementType.DAMAGE_EXPIRY,
          ...(since ? { createdAt: { gte: since } } : {}),
        },
        include: {
          variant: {
            select: {
              productId: true,
              product: { select: { id: true, name: true, sourcingMode: true } },
            },
          },
        },
      }),
    ]);

    const onlineOrders = orders.filter((o) => !o.isOfflineSale);
    const posOrders = orders.filter(
      (o) => o.isOfflineSale && o.status !== OrderStatus.CANCELLED,
    );

    const confirmedOnline = onlineOrders.filter((o) =>
      (
        [
          OrderStatus.CONFIRMED,
          OrderStatus.PACKING,
          OrderStatus.DISPATCHED,
          OrderStatus.DELIVERED,
          OrderStatus.PARTIAL_DELIVERED,
          OrderStatus.RETURNED,
        ] as OrderStatus[]
      ).includes(o.status),
    );
    const deliveredOnline = onlineOrders.filter(
      (o) =>
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED,
    );
    const returnedOnline = onlineOrders.filter(
      (o) => o.status === OrderStatus.RETURNED,
    );

    const productMap = new Map<
      string,
      {
        productId: string;
        productName: string;
        sourcingMode: string;
        onlineDeliveredUnits: number;
        posSoldUnits: number;
        returnedUnits: number;
        revenuePoisha: bigint;
        cogsPoisha: bigint;
        adSpendPoisha: bigint;
        logisticsFeesPoisha: bigint;
        damageLossPoisha: bigint;
      }
    >();

    const ensureProduct = (id: string, name: string, sourcingMode = 'PURCHASED') => {
      let row = productMap.get(id);
      if (!row) {
        row = {
          productId: id,
          productName: name,
          sourcingMode,
          onlineDeliveredUnits: 0,
          posSoldUnits: 0,
          returnedUnits: 0,
          revenuePoisha: 0n,
          cogsPoisha: 0n,
          adSpendPoisha: 0n,
          logisticsFeesPoisha: 0n,
          damageLossPoisha: 0n,
        };
        productMap.set(id, row);
      }
      return row;
    };

    // 1. Online delivered & returned orders
    let totalOnlineRevenuePoisha = 0n;
    let totalOnlineCogsPoisha = 0n;
    let totalDeliveryFeePoisha = 0n;
    let totalCodFeePoisha = 0n;
    let totalReturnFeePoisha = 0n;

    for (const o of deliveredOnline) {
      totalOnlineRevenuePoisha += o.totalPoisha;
      totalOnlineCogsPoisha += o.totalCogsPoisha;
      const orderLogistics = o.shipment
        ? o.shipment.deliveryFeePoisha + o.shipment.codFeePoisha
        : 0n;
      if (o.shipment) {
        totalDeliveryFeePoisha += o.shipment.deliveryFeePoisha;
        totalCodFeePoisha += o.shipment.codFeePoisha;
      }
      const lineSum = o.items.reduce((s, i) => s + i.lineTotalPoisha, 0n);
      for (const item of o.items) {
        const pid = item.variant?.productId || `sku:${item.sku}`;
        const pname = item.variant?.product?.name || item.title;
        const smode = item.variant?.product?.sourcingMode || 'PURCHASED';
        const row = ensureProduct(pid, pname, smode);
        row.onlineDeliveredUnits += item.quantity;
        row.revenuePoisha += item.lineTotalPoisha;
        row.cogsPoisha += item.unitCostPoisha * BigInt(item.quantity);
        if (orderLogistics > 0n && lineSum > 0n) {
          row.logisticsFeesPoisha +=
            (orderLogistics * item.lineTotalPoisha) / lineSum;
        }
      }
    }

    for (const o of returnedOnline) {
      const orderReturnLoss = o.shipment
        ? o.shipment.deliveryFeePoisha + o.shipment.returnFeePoisha
        : 0n;
      if (o.shipment) {
        totalDeliveryFeePoisha += o.shipment.deliveryFeePoisha;
        totalReturnFeePoisha += o.shipment.returnFeePoisha;
      }
      const lineSum = o.items.reduce((s, i) => s + i.lineTotalPoisha, 0n);
      for (const item of o.items) {
        const pid = item.variant?.productId || `sku:${item.sku}`;
        const pname = item.variant?.product?.name || item.title;
        const smode = item.variant?.product?.sourcingMode || 'PURCHASED';
        const row = ensureProduct(pid, pname, smode);
        row.returnedUnits += item.quantity;
        if (orderReturnLoss > 0n && lineSum > 0n) {
          row.logisticsFeesPoisha +=
            (orderReturnLoss * item.lineTotalPoisha) / lineSum;
        }
      }
    }

    // 2. Offline POS sales
    let totalPosRevenuePoisha = 0n;
    let totalPosCogsPoisha = 0n;
    for (const o of posOrders) {
      totalPosRevenuePoisha += o.totalPoisha;
      totalPosCogsPoisha += o.totalCogsPoisha;
      for (const item of o.items) {
        const pid = item.variant?.productId || `sku:${item.sku}`;
        const pname = item.variant?.product?.name || item.title;
        const smode = item.variant?.product?.sourcingMode || 'PURCHASED';
        const row = ensureProduct(pid, pname, smode);
        row.posSoldUnits += item.quantity;
        row.revenuePoisha += item.lineTotalPoisha;
        row.cogsPoisha += item.unitCostPoisha * BigInt(item.quantity);
      }
    }

    // 3. Ad spend
    let totalAdSpendPoisha = 0n;
    for (const ad of adEntries) {
      totalAdSpendPoisha += ad.bdtAmountPoisha;
      if (ad.productId && ad.product) {
        const row = ensureProduct(
          ad.productId,
          ad.product.name,
          ad.product.sourcingMode,
        );
        row.adSpendPoisha += ad.bdtAmountPoisha;
      }
    }

    // 4. Damage / expiry write-offs
    let totalDamageLossPoisha = 0n;
    for (const mv of damageMovements) {
      totalDamageLossPoisha += mv.totalCostPoisha;
      if (mv.variant?.product) {
        const row = ensureProduct(
          mv.variant.product.id,
          mv.variant.product.name,
          mv.variant.product.sourcingMode,
        );
        row.damageLossPoisha += mv.totalCostPoisha;
      }
    }

    // 5. Operating expenses breakdown (for What-If Simulator pre-load)
    let totalOperatingExpensePoisha = 0n;
    let callSmsExpensePoisha = 0n;
    for (const exp of expenses) {
      totalOperatingExpensePoisha += exp.amountPoisha;
      if (exp.category === ExpenseCategory.COMMUNICATION) {
        callSmsExpensePoisha += exp.amountPoisha;
      }
    }

    const totalLogisticsPoisha =
      totalDeliveryFeePoisha + totalCodFeePoisha + totalReturnFeePoisha;
    const onlineNetProfitPoisha =
      totalOnlineRevenuePoisha -
      totalOnlineCogsPoisha -
      totalAdSpendPoisha -
      totalLogisticsPoisha;
    const posNetProfitPoisha = totalPosRevenuePoisha - totalPosCogsPoisha;

    const products = [...productMap.values()]
      .map((p) => {
        const totalSoldUnits = p.onlineDeliveredUnits + p.posSoldUnits;
        const netProfitPoisha =
          p.revenuePoisha -
          p.cogsPoisha -
          p.adSpendPoisha -
          p.logisticsFeesPoisha -
          p.damageLossPoisha;
        const marginPct =
          p.revenuePoisha > 0n
            ? Number((netProfitPoisha * 10000n) / p.revenuePoisha) / 100
            : 0;
        const avgSellingPricePoisha =
          totalSoldUnits > 0 ? p.revenuePoisha / BigInt(totalSoldUnits) : 0n;
        const avgUnitCogsPoisha =
          totalSoldUnits > 0 ? p.cogsPoisha / BigInt(totalSoldUnits) : 0n;
        const deliveredCpaPoisha =
          p.onlineDeliveredUnits > 0
            ? p.adSpendPoisha / BigInt(p.onlineDeliveredUnits)
            : 0n;
        const breakEvenAdBudget =
          p.revenuePoisha - p.cogsPoisha - p.logisticsFeesPoisha - p.damageLossPoisha;
        const breakEvenCpaPoisha =
          p.onlineDeliveredUnits > 0 && breakEvenAdBudget > 0n
            ? breakEvenAdBudget / BigInt(p.onlineDeliveredUnits)
            : 0n;

        return {
          ...p,
          totalSoldUnits,
          netProfitPoisha,
          marginPct,
          avgSellingPricePoisha,
          avgUnitCogsPoisha,
          deliveredCpaPoisha,
          breakEvenCpaPoisha,
        };
      })
      .sort((a, b) => Number(b.netProfitPoisha - a.netProfitPoisha));

    // Pre-loaded 30-day averages for What-If Simulator
    const rawCount = onlineOrders.length;
    const shippedCount = deliveredOnline.length + returnedOnline.length;
    const avgSellingPriceBdt =
      deliveredOnline.length > 0
        ? Math.round(poishaToBdt(totalOnlineRevenuePoisha / BigInt(deliveredOnline.length)))
        : 1200;
    const avgProductCostBdt =
      deliveredOnline.length > 0
        ? Math.round(poishaToBdt(totalOnlineCogsPoisha / BigInt(deliveredOnline.length)))
        : 450;
    const confirmationRatePct =
      rawCount > 0
        ? Math.round((confirmedOnline.length / rawCount) * 100)
        : 85;
    const deliverySuccessRatePct =
      shippedCount > 0
        ? Math.round((deliveredOnline.length / shippedCount) * 100)
        : 80;
    const adCpaPerRawOrderBdt =
      rawCount > 0
        ? Math.round(poishaToBdt(totalAdSpendPoisha / BigInt(rawCount)))
        : 150;
    const deliveryChargePerShippedBdt =
      shippedCount > 0
        ? Math.round(poishaToBdt(totalDeliveryFeePoisha / BigInt(shippedCount)))
        : 110;
    const extraReturnChargePerReturnBdt =
      returnedOnline.length > 0
        ? Math.round(poishaToBdt(totalReturnFeePoisha / BigInt(returnedOnline.length)))
        : 55;
    const operationalOverheadPerRawOrderBdt =
      rawCount > 0
        ? Math.round(
            poishaToBdt(
              (totalOperatingExpensePoisha - callSmsExpensePoisha) / BigInt(rawCount),
            ),
          )
        : 35;
    const callSmsPerRawOrderBdt =
      rawCount > 0
        ? Math.round(poishaToBdt(callSmsExpensePoisha / BigInt(rawCount)))
        : 12;

    return {
      periodDays: days,
      channels: {
        online: {
          rawOrders: rawCount,
          confirmedOrders: confirmedOnline.length,
          deliveredOrders: deliveredOnline.length,
          returnedOrders: returnedOnline.length,
          revenuePoisha: totalOnlineRevenuePoisha,
          cogsPoisha: totalOnlineCogsPoisha,
          adSpendPoisha: totalAdSpendPoisha,
          logisticsFeesPoisha: totalLogisticsPoisha,
          netProfitPoisha: onlineNetProfitPoisha,
          marginPct:
            totalOnlineRevenuePoisha > 0n
              ? Number((onlineNetProfitPoisha * 10000n) / totalOnlineRevenuePoisha) / 100
              : 0,
        },
        offlinePos: {
          salesCount: posOrders.length,
          revenuePoisha: totalPosRevenuePoisha,
          cogsPoisha: totalPosCogsPoisha,
          netProfitPoisha: posNetProfitPoisha,
          marginPct:
            totalPosRevenuePoisha > 0n
              ? Number((posNetProfitPoisha * 10000n) / totalPosRevenuePoisha) / 100
              : 0,
        },
        damageLossPoisha: totalDamageLossPoisha,
        operatingExpensePoisha: totalOperatingExpensePoisha,
      },
      products,
      simulatorDefaults: {
        sellingPriceBdt: avgSellingPriceBdt || 1200,
        productCostBdt: avgProductCostBdt || 450,
        rawOrders: rawCount > 0 ? rawCount : 1000,
        confirmationRatePct: confirmationRatePct || 85,
        deliverySuccessRatePct: deliverySuccessRatePct || 80,
        adCpaPerRawOrderBdt: adCpaPerRawOrderBdt || 150,
        deliveryChargePerShippedBdt: deliveryChargePerShippedBdt || 110,
        extraReturnChargePerReturnBdt: extraReturnChargePerReturnBdt || 55,
        packagingPerShippedBdt: 25,
        codChargeBps: 100,
        operationalOverheadPerRawOrderBdt: Math.max(0, operationalOverheadPerRawOrderBdt),
        callSmsPerRawOrderBdt: Math.max(0, callSmsPerRawOrderBdt),
        batchDamageLossBdt: Math.round(poishaToBdt(totalDamageLossPoisha)),
      },
    };
  }

  async deleteAdSpend(
    user: AuthenticatedUser,
    businessId: string,
    entryId: string,
  ) {
    const entry = await this.prisma.client.adSpendEntry.findFirst({
      where: { id: entryId, organizationId: user.organizationId, businessId },
    });
    if (!entry) throw new NotFoundException('Ad spend entry not found.');

    if (entry.journalEntryId) {
      const je = await this.prisma.client.journalEntry.findFirst({
        where: {
          id: entry.journalEntryId,
          organizationId: user.organizationId,
          businessId,
        },
        include: { lines: { include: { account: { select: { code: true } } } } },
      });
      if (je && je.lines.length >= 2) {
        await this.ledger.postBalancedEntry({
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.REVERSAL,
          sourceId: je.id,
          description: `Reversal of deleted ad spend (${entry.platform}${entry.campaignName ? ` · ${entry.campaignName}` : ''})`,
          lines: je.lines.map((l) => ({
            accountCode: l.account.code,
            debitPoisha: l.creditPoisha,
            creditPoisha: l.debitPoisha,
            description: `Ad spend deletion reversal`,
          })),
        });
      }
    }

    await this.prisma.client.adSpendEntry.delete({ where: { id: entry.id } });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'AD_SPEND_DELETED',
      entityType: 'AdSpendEntry',
      entityId: entry.id,
      before: {
        platform: entry.platform,
        bdtAmountPoisha: entry.bdtAmountPoisha,
      },
    });

    return { deleted: true, id: entry.id };
  }

  /**
   * P3 Ad-ROAS & UTM Campaign Attribution Engine:
   * Correlates manual AdSpendEntry rows (by platform & campaignName) against
   * website/online orders (by utmSource / utmCampaign / fbclid) to compute
   * Blended MER, Delivered CPA, Platform Spend, and Campaign-level ROAS & Return Rate.
   */
  async getCampaignAttribution(
    organizationId: string,
    businessId: string,
    days = 90,
  ) {
    const cutoff =
      days > 0 ? new Date(Date.now() - days * 24 * 60 * 60 * 1000) : null;

    const [adEntries, orders] = await Promise.all([
      this.prisma.client.adSpendEntry.findMany({
        where: {
          organizationId,
          businessId,
          ...(cutoff ? { spendDate: { gte: cutoff } } : {}),
        },
        select: {
          platform: true,
          campaignName: true,
          bdtAmountPoisha: true,
        },
      }),
      this.prisma.client.order.findMany({
        where: {
          organizationId,
          businessId,
          isOfflineSale: false,
          ...(cutoff ? { createdAt: { gte: cutoff } } : {}),
        },
        select: {
          status: true,
          totalPoisha: true,
          utmSource: true,
          utmCampaign: true,
          fbclid: true,
        },
      }),
    ]);

    let totalAdSpendPoisha = 0n;
    let totalDeliveredRevenuePoisha = 0n;
    let totalDeliveredOrders = 0;

    const platformMap = new Map<
      string,
      {
        platform: string;
        adSpendPoisha: bigint;
        attributedOrders: number;
        deliveredOrders: number;
        returnedOrders: number;
        deliveredRevenuePoisha: bigint;
      }
    >();

    const campaignMap = new Map<
      string,
      {
        campaign: string;
        platform: string;
        adSpendPoisha: bigint;
        rawOrders: number;
        deliveredOrders: number;
        returnedOrders: number;
        deliveredRevenuePoisha: bigint;
      }
    >();

    const ensurePlatform = (platform: string) => {
      const key = platform.toUpperCase();
      let row = platformMap.get(key);
      if (!row) {
        row = {
          platform: key,
          adSpendPoisha: 0n,
          attributedOrders: 0,
          deliveredOrders: 0,
          returnedOrders: 0,
          deliveredRevenuePoisha: 0n,
        };
        platformMap.set(key, row);
      }
      return row;
    };

    const ensureCampaign = (campaign: string, platform: string) => {
      const key = campaign.trim().toLowerCase() || '(unattributed)';
      let row = campaignMap.get(key);
      if (!row) {
        row = {
          campaign: campaign.trim() || '(Unattributed / Direct)',
          platform: platform.toUpperCase(),
          adSpendPoisha: 0n,
          rawOrders: 0,
          deliveredOrders: 0,
          returnedOrders: 0,
          deliveredRevenuePoisha: 0n,
        };
        campaignMap.set(key, row);
      }
      return row;
    };

    for (const ad of adEntries) {
      totalAdSpendPoisha += ad.bdtAmountPoisha;
      const pRow = ensurePlatform(ad.platform);
      pRow.adSpendPoisha += ad.bdtAmountPoisha;
      const cRow = ensureCampaign(ad.campaignName || `${ad.platform} General`, ad.platform);
      cRow.adSpendPoisha += ad.bdtAmountPoisha;
    }

    for (const ord of orders) {
      const isDelivered =
        ord.status === OrderStatus.DELIVERED ||
        ord.status === OrderStatus.PARTIAL_DELIVERED;
      const isReturned = ord.status === OrderStatus.RETURNED;

      if (isDelivered) {
        totalDeliveredOrders++;
        totalDeliveredRevenuePoisha += ord.totalPoisha;
      }

      const src = (ord.utmSource || '').toLowerCase();
      const inferredPlatform = ord.fbclid || src.includes('fb') || src.includes('meta') || src.includes('ig')
        ? 'META'
        : src.includes('google') || src.includes('gclid')
          ? 'GOOGLE'
          : src.includes('tiktok')
            ? 'TIKTOK'
            : 'OTHER';

      const pRow = ensurePlatform(inferredPlatform);
      pRow.attributedOrders++;
      if (isDelivered) {
        pRow.deliveredOrders++;
        pRow.deliveredRevenuePoisha += ord.totalPoisha;
      }
      if (isReturned) pRow.returnedOrders++;

      const campName = ord.utmCampaign?.trim() || `${inferredPlatform} General`;
      const cRow = ensureCampaign(campName, inferredPlatform);
      cRow.rawOrders++;
      if (isDelivered) {
        cRow.deliveredOrders++;
        cRow.deliveredRevenuePoisha += ord.totalPoisha;
      }
      if (isReturned) cRow.returnedOrders++;
    }

    const blendedMer =
      totalAdSpendPoisha > 0n
        ? Math.round(
            (Number(totalDeliveredRevenuePoisha) / Number(totalAdSpendPoisha)) * 100,
          ) / 100
        : 0;
    const blendedDeliveredCpaPoisha =
      totalDeliveredOrders > 0
        ? totalAdSpendPoisha / BigInt(totalDeliveredOrders)
        : 0n;

    return {
      periodDays: days,
      summary: {
        totalAdSpendPoisha,
        totalDeliveredRevenuePoisha,
        totalDeliveredOrders,
        blendedMer,
        blendedDeliveredCpaPoisha,
      },
      byPlatform: [...platformMap.values()].map((p) => {
        const roas =
          p.adSpendPoisha > 0n
            ? Math.round(
                (Number(p.deliveredRevenuePoisha) / Number(p.adSpendPoisha)) * 100,
              ) / 100
            : 0;
        const deliveredCpaPoisha =
          p.deliveredOrders > 0 ? p.adSpendPoisha / BigInt(p.deliveredOrders) : 0n;
        const shipped = p.deliveredOrders + p.returnedOrders;
        const returnRatePct =
          shipped > 0 ? Math.round((p.returnedOrders / shipped) * 1000) / 10 : 0;
        return { ...p, roas, deliveredCpaPoisha, returnRatePct };
      }),
      byCampaign: [...campaignMap.values()]
        .map((c) => {
          const roas =
            c.adSpendPoisha > 0n
              ? Math.round(
                  (Number(c.deliveredRevenuePoisha) / Number(c.adSpendPoisha)) * 100,
                ) / 100
              : 0;
          const deliveredCpaPoisha =
            c.deliveredOrders > 0 ? c.adSpendPoisha / BigInt(c.deliveredOrders) : 0n;
          const shipped = c.deliveredOrders + c.returnedOrders;
          const returnRatePct =
            shipped > 0 ? Math.round((c.returnedOrders / shipped) * 1000) / 10 : 0;
          return { ...c, roas, deliveredCpaPoisha, returnRatePct };
        })
        .sort((a, b) => Number(b.deliveredRevenuePoisha - a.deliveredRevenuePoisha)),
    };
  }
}
