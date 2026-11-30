import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExpenseCategory,
  JournalSourceType,
  MtoJobStatus,
  OrderStatus,
  ProductionStatus,
  PurchaseOrderStatus,
  ReturnInspectionStatus,
  ShipmentStatus,
} from '@biznex/database';
import { bdtToPoisha } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateExpenseDto } from './expenses.dto';

const CATEGORY_TO_ACCOUNT_CODE: Record<ExpenseCategory, string> = {
  PRODUCTION: '5000',
  MARKETING: '6000',
  LOGISTICS: '5100',
  RENT_UTILITIES: '6100',
  PAYROLL: '6200',
  COMMUNICATION: '6300',
  TECHNOLOGY: '6400',
  MAINTENANCE: '6500',
  DAMAGES_LOSS: '5200',
  OTHER: '6900',
};

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  private async assertBusinessAccess(
    user: AuthenticatedUser,
    businessId: string,
  ) {
    if (!user.isSuperAdmin) {
      const hasMembership = user.memberships.some(
        (m) => m.businessId === businessId,
      );
      if (!hasMembership) {
        throw new ForbiddenException(
          'You do not have access to this business workspace.',
        );
      }
    }
    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { id: true, name: true },
    });
    if (!biz) {
      throw new NotFoundException('Business workspace not found.');
    }
    return biz;
  }

  async listExpenses(organizationId: string, businessId: string) {
    const items = await this.prisma.client.expense.findMany({
      where: { organizationId, businessId },
      include: { createdBy: { select: { fullName: true } } },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });

    const totalPoisha = items.reduce((s, e) => s + e.amountPoisha, 0n);
    const byCategory: Record<string, bigint> = {};
    for (const item of items) {
      byCategory[item.category] =
        (byCategory[item.category] ?? 0n) + item.amountPoisha;
    }

    return { items, totalPoisha, byCategory };
  }

  async createExpense(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateExpenseDto,
  ) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const category = dto.category as ExpenseCategory;
    const expenseAccountCode = CATEGORY_TO_ACCOUNT_CODE[category] || '6900';
    const payCode = dto.paymentAccountCode || '1000';

    const journal = await this.ledger.postBalancedEntry({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      sourceType: JournalSourceType.EXPENSE,
      entryDate: new Date(dto.expenseDate),
      description: `Expense (${category}): ${dto.title}`,
      lines: [
        {
          accountCode: expenseAccountCode,
          debitPoisha: amountPoisha,
          creditPoisha: 0n,
          description: dto.title,
        },
        {
          accountCode: payCode,
          debitPoisha: 0n,
          creditPoisha: amountPoisha,
          description: `Paid via ${payCode}`,
        },
      ],
    });

    return this.prisma.client.expense.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        expenseDate: new Date(dto.expenseDate),
        category,
        accountCode: expenseAccountCode,
        paymentAccountCode: payCode,
        amountPoisha,
        vendorName: dto.vendorName?.trim() || null,
        title: dto.title.trim(),
        note: dto.note?.trim() || null,
        journalEntryId: journal.id,
        createdById: user.id,
      },
    });
  }

  async deleteExpense(
    user: AuthenticatedUser,
    businessId: string,
    expenseId: string,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const expense = await this.prisma.client.expense.findFirst({
      where: { id: expenseId, organizationId: user.organizationId, businessId },
    });
    if (!expense) throw new NotFoundException('Expense entry not found.');

    if (expense.journalEntryId) {
      const je = await this.prisma.client.journalEntry.findFirst({
        where: {
          id: expense.journalEntryId,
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
          description: `Reversal of deleted expense: ${expense.title}`,
          lines: je.lines.map((l) => ({
            accountCode: l.account.code,
            debitPoisha: l.creditPoisha,
            creditPoisha: l.debitPoisha,
            description: `Expense deletion reversal (${expense.title})`,
          })),
        });
      }
    }

    await this.prisma.client.expense.delete({ where: { id: expense.id } });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXPENSE_DELETED',
      entityType: 'Expense',
      entityId: expense.id,
      before: {
        title: expense.title,
        category: expense.category,
        amountPoisha: expense.amountPoisha,
      },
    });

    return { deleted: true, id: expense.id };
  }

  /**
   * Business-Level Executive Overview combining Live Double-Entry Ledger + Order Funnel + Stock & COD alerts.
   */
  async getBusinessOverview(user: AuthenticatedUser, businessId: string) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const overdueCutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const expiry30Cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [
      accounts,
      lineSums,
      orders,
      pendingReturnsCount,
      overdueCodCount,
      adSpendSum,
      stockLevels,
      expiringSoonBatches,
      activeProductionOrders,
      openMtoJobs,
      openPurchaseOrders,
      activeEmployees,
    ] = await Promise.all([
      this.prisma.client.account.findMany({
        where: { organizationId, businessId, isActive: true },
        select: { id: true, code: true, type: true, subType: true },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: { organizationId, businessId },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      this.prisma.client.order.findMany({
        where: { organizationId, businessId },
        select: { status: true, isOfflineSale: true, totalPoisha: true },
      }),
      this.prisma.client.returnInspection.count({
        where: {
          organizationId,
          businessId,
          status: ReturnInspectionStatus.PENDING_INSPECTION,
        },
      }),
      this.prisma.client.shipment.count({
        where: {
          organizationId,
          businessId,
          status: ShipmentStatus.DELIVERED,
          isCodSettled: false,
          deliveredAt: { lt: overdueCutoff },
        },
      }),
      this.prisma.client.adSpendEntry.aggregate({
        where: { organizationId, businessId },
        _sum: { bdtAmountPoisha: true },
      }),
      this.prisma.client.stockLevel.findMany({
        where: { organizationId, businessId },
        include: {
          variant: {
            select: { product: { select: { lowStockAlertAt: true } } },
          },
        },
      }),
      this.prisma.client.stockBatch.count({
        where: {
          organizationId,
          businessId,
          remainingQuantity: { gt: 0 },
          expiresAt: { not: null, lte: expiry30Cutoff },
        },
      }),
      this.prisma.client.productionOrder.count({
        where: {
          organizationId,
          businessId,
          status: { in: [ProductionStatus.PLANNED, ProductionStatus.IN_PROGRESS] },
        },
      }),
      this.prisma.client.mtoJobTicket.count({
        where: {
          organizationId,
          businessId,
          status: {
            in: [
              MtoJobStatus.QUEUED,
              MtoJobStatus.FABRICATING,
              MtoJobStatus.QC_PASSED,
            ],
          },
        },
      }),
      this.prisma.client.purchaseOrder.count({
        where: {
          organizationId,
          businessId,
          status: {
            in: [
              PurchaseOrderStatus.ORDERED,
              PurchaseOrderStatus.PARTIAL_RECEIVED,
            ],
          },
        },
      }),
      this.prisma.client.employee.count({
        where: { organizationId, businessId, isActive: true },
      }),
    ]);

    const sumMap = new Map(
      lineSums.map((r) => [
        r.accountId,
        {
          debit: r._sum.debitPoisha ?? 0n,
          credit: r._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    let revenuePoisha = 0n;
    let cogsPoisha = 0n;
    let expensePoisha = 0n;
    let cashBankMfsPoisha = 0n;
    let courierReceivablePoisha = 0n;
    let inventoryAssetPoisha = 0n;
    let payablePoisha = 0n;

    for (const a of accounts) {
      const s = sumMap.get(a.id);
      if (!s) continue;
      if (a.type === 'REVENUE') revenuePoisha += s.credit - s.debit;
      else if (a.type === 'COGS') cogsPoisha += s.debit - s.credit;
      else if (a.type === 'EXPENSE') expensePoisha += s.debit - s.credit;
      else if (
        a.subType === 'CASH' ||
        a.subType === 'BANK' ||
        a.subType === 'MFS_CLEARING'
      ) {
        cashBankMfsPoisha += s.debit - s.credit;
      } else if (a.subType === 'COURIER_RECEIVABLE') {
        courierReceivablePoisha += s.debit - s.credit;
      } else if (a.subType.startsWith('INVENTORY')) {
        inventoryAssetPoisha += s.debit - s.credit;
      } else if (
        a.subType === 'ACCOUNTS_PAYABLE' ||
        a.subType === 'SALARY_PAYABLE'
      ) {
        payablePoisha += s.credit - s.debit;
      }
    }

    const netProfitPoisha = revenuePoisha - cogsPoisha - expensePoisha;
    const profitMarginPct =
      revenuePoisha > 0n
        ? Number((netProfitPoisha * 10000n) / revenuePoisha) / 100
        : 0;

    const onlineOrders = orders.filter((o) => !o.isOfflineSale);
    const offlineOrders = orders.filter((o) => o.isOfflineSale);

    const lowStockCount = stockLevels.filter(
      (l) =>
        Math.max(0, l.quantityOnHand - l.quantityAllocated) <=
        l.variant.product.lowStockAlertAt,
    ).length;

    return {
      financials: {
        revenuePoisha,
        cogsPoisha,
        expensePoisha,
        netProfitPoisha,
        profitMarginPct,
        cashBankMfsPoisha,
        courierReceivablePoisha,
        inventoryAssetPoisha,
        payablePoisha,
        adSpendPoisha: adSpendSum._sum.bdtAmountPoisha ?? 0n,
      },
      orders: {
        totalRawOrders: onlineOrders.length,
        confirmedOrders: onlineOrders.filter((o) =>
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
        ).length,
        deliveredOrders: onlineOrders.filter(
          (o) =>
            o.status === OrderStatus.DELIVERED ||
            o.status === OrderStatus.PARTIAL_DELIVERED,
        ).length,
        returnedOrders: onlineOrders.filter(
          (o) => o.status === OrderStatus.RETURNED,
        ).length,
        offlinePosSales: offlineOrders.length,
      },
      alerts: {
        lowStockSkus: lowStockCount,
        pendingReturnInspections: pendingReturnsCount,
        overdueCodParcels: overdueCodCount,
        expiringSoonBatches,
      },
      operations: {
        activeProductionOrders,
        openMtoJobs,
        openPurchaseOrders,
        activeEmployees,
      },
    };
  }

  /**
   * Business BI Analytics: monthly P&L trend, expense categories, courier provider performance,
   * order sources & top products.
   */
  async getBusinessAnalytics(
    user: AuthenticatedUser,
    businessId: string,
    months = 6,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const safeMonths = Math.min(24, Math.max(1, Math.round(months || 6)));

    const offsetMs = 6 * 60 * 60 * 1000;
    const nowDhaka = new Date(Date.now() + offsetMs);
    const currentYear = nowDhaka.getUTCFullYear();
    const currentMonth = nowDhaka.getUTCMonth();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const monthKeys: Array<{ key: string; label: string }> = [];
    for (let i = safeMonths - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(currentYear, currentMonth - i, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      monthKeys.push({
        key: `${y}-${String(m + 1).padStart(2, '0')}`,
        label: `${monthNames[m]} '${String(y).slice(-2)}`,
      });
    }

    const startDate = new Date(
      Date.UTC(currentYear, currentMonth - (safeMonths - 1), 1) - offsetMs,
    );

    const [journalLines, adEntries, expenses, orders, shipments] =
      await Promise.all([
        this.prisma.client.journalLine.findMany({
          where: {
            organizationId,
            businessId,
            journalEntry: { entryDate: { gte: startDate } },
            account: { type: { in: ['REVENUE', 'COGS', 'EXPENSE'] } },
          },
          select: {
            debitPoisha: true,
            creditPoisha: true,
            account: { select: { type: true } },
            journalEntry: { select: { entryDate: true } },
          },
        }),
        this.prisma.client.adSpendEntry.findMany({
          where: { organizationId, businessId, spendDate: { gte: startDate } },
          select: { spendDate: true, bdtAmountPoisha: true },
        }),
        this.prisma.client.expense.findMany({
          where: { organizationId, businessId },
          select: { category: true, amountPoisha: true },
        }),
        this.prisma.client.order.findMany({
          where: { organizationId, businessId },
          include: {
            items: {
              select: {
                sku: true,
                title: true,
                quantity: true,
                lineTotalPoisha: true,
                unitCostPoisha: true,
                variant: { select: { productId: true, product: { select: { name: true } } } },
              },
            },
          },
        }),
        this.prisma.client.shipment.findMany({
          where: { organizationId, businessId },
          select: {
            provider: true,
            status: true,
            codAmountPoisha: true,
            deliveryFeePoisha: true,
            codFeePoisha: true,
            returnFeePoisha: true,
          },
        }),
      ]);

    const toDhakaMonthKey = (dt: Date) => {
      const shifted = new Date(dt.getTime() + offsetMs);
      return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
    };

    const seriesMap = new Map(
      monthKeys.map((mk) => [
        mk.key,
        {
          monthKey: mk.key,
          label: mk.label,
          revenuePoisha: 0n,
          cogsPoisha: 0n,
          expensePoisha: 0n,
          adSpendPoisha: 0n,
          netProfitPoisha: 0n,
          ordersCount: 0,
          deliveredCount: 0,
          returnedCount: 0,
        },
      ]),
    );

    for (const jl of journalLines) {
      const bucket = seriesMap.get(toDhakaMonthKey(jl.journalEntry.entryDate));
      if (!bucket) continue;
      if (jl.account.type === 'REVENUE') {
        bucket.revenuePoisha += jl.creditPoisha - jl.debitPoisha;
      } else if (jl.account.type === 'COGS') {
        bucket.cogsPoisha += jl.debitPoisha - jl.creditPoisha;
      } else if (jl.account.type === 'EXPENSE') {
        bucket.expensePoisha += jl.debitPoisha - jl.creditPoisha;
      }
    }

    for (const ad of adEntries) {
      const bucket = seriesMap.get(toDhakaMonthKey(ad.spendDate));
      if (bucket) bucket.adSpendPoisha += ad.bdtAmountPoisha;
    }

    const sourceMap = new Map<
      string,
      { source: string; ordersCount: number; deliveredCount: number; revenuePoisha: bigint }
    >();
    const productMap = new Map<
      string,
      { key: string; name: string; sku: string; units: number; revenuePoisha: bigint; cogsPoisha: bigint }
    >();

    for (const o of orders) {
      if (o.createdAt >= startDate) {
        const bucket = seriesMap.get(toDhakaMonthKey(o.createdAt));
        if (bucket) {
          bucket.ordersCount += 1;
          if (o.status === 'DELIVERED' || o.status === 'PARTIAL_DELIVERED') {
            bucket.deliveredCount += 1;
          } else if (o.status === 'RETURNED') {
            bucket.returnedCount += 1;
          }
        }
      }

      const src = sourceMap.get(o.source) || {
        source: o.source,
        ordersCount: 0,
        deliveredCount: 0,
        revenuePoisha: 0n,
      };
      src.ordersCount += 1;
      if (o.status === 'DELIVERED' || o.status === 'PARTIAL_DELIVERED') {
        src.deliveredCount += 1;
        src.revenuePoisha += o.totalPoisha;

        for (const it of o.items) {
          const pKey = it.variant?.productId || it.sku;
          const pName = it.variant?.product?.name || it.title;
          const prod = productMap.get(pKey) || {
            key: pKey,
            name: pName,
            sku: it.sku,
            units: 0,
            revenuePoisha: 0n,
            cogsPoisha: 0n,
          };
          prod.units += it.quantity;
          prod.revenuePoisha += it.lineTotalPoisha;
          prod.cogsPoisha += it.unitCostPoisha * BigInt(it.quantity);
          productMap.set(pKey, prod);
        }
      }
      sourceMap.set(o.source, src);
    }

    const monthlySeries = monthKeys.map((mk) => {
      const b = seriesMap.get(mk.key)!;
      b.netProfitPoisha = b.revenuePoisha - b.cogsPoisha - b.expensePoisha;
      return b;
    });

    // Expense breakdown
    const expCatMap = new Map<string, bigint>();
    for (const ex of expenses) {
      expCatMap.set(ex.category, (expCatMap.get(ex.category) ?? 0n) + ex.amountPoisha);
    }
    const totalAdSpendAll = adEntries.reduce((s, a) => s + a.bdtAmountPoisha, 0n);
    if (totalAdSpendAll > 0n) {
      expCatMap.set('MARKETING_ADS', (expCatMap.get('MARKETING_ADS') ?? 0n) + totalAdSpendAll);
    }
    const expenseBreakdown = [...expCatMap.entries()]
      .map(([category, amountPoisha]) => ({ category, amountPoisha }))
      .sort((a, b) => Number(b.amountPoisha - a.amountPoisha));

    // Courier performance by provider
    const courierMap = new Map<
      string,
      {
        provider: string;
        total: number;
        delivered: number;
        returned: number;
        inTransit: number;
        totalCodPoisha: bigint;
        totalFeesPoisha: bigint;
      }
    >();
    for (const sh of shipments) {
      const cur = courierMap.get(sh.provider) || {
        provider: sh.provider,
        total: 0,
        delivered: 0,
        returned: 0,
        inTransit: 0,
        totalCodPoisha: 0n,
        totalFeesPoisha: 0n,
      };
      cur.total += 1;
      cur.totalCodPoisha += sh.codAmountPoisha;
      cur.totalFeesPoisha += sh.deliveryFeePoisha + sh.codFeePoisha + sh.returnFeePoisha;
      if (sh.status === 'DELIVERED' || sh.status === 'PARTIAL_DELIVERED') cur.delivered += 1;
      else if (sh.status === 'RETURNED') cur.returned += 1;
      else if (sh.status !== 'CANCELLED') cur.inTransit += 1;
      courierMap.set(sh.provider, cur);
    }
    const courierPerformance = [...courierMap.values()].map((c) => {
      const completed = c.delivered + c.returned;
      return {
        ...c,
        deliveryRatePct: completed > 0 ? Math.round((c.delivered / completed) * 1000) / 10 : 0,
        returnRatePct: completed > 0 ? Math.round((c.returned / completed) * 1000) / 10 : 0,
      };
    });

    const topProducts = [...productMap.values()]
      .map((p) => ({
        ...p,
        grossProfitPoisha: p.revenuePoisha - p.cogsPoisha,
      }))
      .sort((a, b) => Number(b.revenuePoisha - a.revenuePoisha))
      .slice(0, 8);

    return {
      months: safeMonths,
      monthlySeries,
      expenseBreakdown,
      courierPerformance,
      sourceBreakdown: [...sourceMap.values()].sort((a, b) => b.ordersCount - a.ordersCount),
      topProducts,
    };
  }

  /**
   * Actionable Notification Center feed for header Notification Bell.
   */
  async getNotifications(user: AuthenticatedUser, businessId: string) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const overdueCutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const expiry30Cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [
      pendingReturns,
      overdueCod,
      expiringBatches,
      stockLevels,
      pendingOrders,
      openMtoJobs,
    ] = await Promise.all([
      this.prisma.client.returnInspection.count({
        where: { organizationId, businessId, status: ReturnInspectionStatus.PENDING_INSPECTION },
      }),
      this.prisma.client.shipment.count({
        where: {
          organizationId,
          businessId,
          status: ShipmentStatus.DELIVERED,
          isCodSettled: false,
          deliveredAt: { lt: overdueCutoff },
        },
      }),
      this.prisma.client.stockBatch.count({
        where: {
          organizationId,
          businessId,
          remainingQuantity: { gt: 0 },
          expiresAt: { not: null, lte: expiry30Cutoff },
        },
      }),
      this.prisma.client.stockLevel.findMany({
        where: { organizationId, businessId },
        include: { variant: { select: { product: { select: { lowStockAlertAt: true } } } } },
      }),
      this.prisma.client.order.count({
        where: {
          organizationId,
          businessId,
          status: { in: [OrderStatus.PENDING, OrderStatus.FOLLOW_UP] },
        },
      }),
      this.prisma.client.mtoJobTicket.count({
        where: {
          organizationId,
          businessId,
          status: { in: [MtoJobStatus.QUEUED, MtoJobStatus.FABRICATING] },
        },
      }),
    ]);

    const lowStockSkus = stockLevels.filter(
      (l) =>
        Math.max(0, l.quantityOnHand - l.quantityAllocated) <=
        l.variant.product.lowStockAlertAt,
    ).length;

    const items: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info';
      category: string;
      title: string;
      description: string;
      count: number;
      href: string;
    }> = [];

    if (overdueCod > 0) {
      items.push({
        id: 'overdue-cod',
        severity: 'critical',
        category: 'COD',
        title: `${overdueCod} Overdue COD Parcel(s)`,
        description: 'Delivered >5 days ago with unsettled courier payout',
        count: overdueCod,
        href: `/b/${businessId}/couriers`,
      });
    }
    if (pendingReturns > 0) {
      items.push({
        id: 'return-qc',
        severity: 'warning',
        category: 'RETURNS',
        title: `${pendingReturns} Return Inspection(s) Pending`,
        description: 'Returned parcels awaiting warehouse QC before restock or loss',
        count: pendingReturns,
        href: `/b/${businessId}/couriers`,
      });
    }
    if (expiringBatches > 0) {
      items.push({
        id: 'fefo-expiry',
        severity: 'critical',
        category: 'FEFO',
        title: `${expiringBatches} Expiring Batch(es) (<30d)`,
        description: 'Perishable lots expired or expiring within 30 days',
        count: expiringBatches,
        href: `/b/${businessId}/inventory`,
      });
    }
    if (lowStockSkus > 0) {
      items.push({
        id: 'low-stock',
        severity: 'warning',
        category: 'STOCK',
        title: `${lowStockSkus} Low-Stock SKU(s)`,
        description: 'Available warehouse stock is at or below reorder alert level',
        count: lowStockSkus,
        href: `/b/${businessId}/inventory`,
      });
    }
    if (pendingOrders > 0) {
      items.push({
        id: 'pending-orders',
        severity: 'info',
        category: 'ORDERS',
        title: `${pendingOrders} Order(s) Awaiting Call/Confirm`,
        description: 'Pending & follow-up customer orders in moderation queue',
        count: pendingOrders,
        href: `/b/${businessId}/orders`,
      });
    }
    if (openMtoJobs > 0) {
      items.push({
        id: 'open-mto',
        severity: 'info',
        category: 'MTO',
        title: `${openMtoJobs} Active MTO Fabrication Job(s)`,
        description: 'Custom shop-floor tickets queued or fabricating',
        count: openMtoJobs,
        href: `/b/${businessId}/mto`,
      });
    }

    return {
      totalCount: items.reduce((s, i) => s + i.count, 0),
      items,
    };
  }

  /**
   * Workspace-Scoped Search for Command Palette (Ctrl+K).
   */
  async searchWorkspace(
    user: AuthenticatedUser,
    businessId: string,
    rawQuery: string,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const q = (rawQuery || '').trim();
    if (q.length < 2) {
      return {
        orders: [],
        variants: [],
        suppliers: [],
        dealers: [],
        mtoJobs: [],
        employees: [],
        purchaseOrders: [],
      };
    }

    const [orders, variants, suppliers, dealers, mtoJobs, employees, purchaseOrders] =
      await Promise.all([
        this.prisma.client.order.findMany({
          where: {
            organizationId,
            businessId,
            OR: [
              { orderNumber: { contains: q, mode: 'insensitive' } },
              { customerName: { contains: q, mode: 'insensitive' } },
              { customerPhone: { contains: q } },
              { normalizedPhone: { contains: q } },
            ],
          },
          select: { id: true, orderNumber: true, customerName: true, normalizedPhone: true, status: true },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        this.prisma.client.productVariant.findMany({
          where: {
            organizationId,
            businessId,
            isActive: true,
            OR: [
              { sku: { contains: q, mode: 'insensitive' } },
              { barcode: { contains: q, mode: 'insensitive' } },
              { product: { name: { contains: q, mode: 'insensitive' } } },
            ],
          },
          select: { id: true, sku: true, variantName: true, product: { select: { name: true } } },
          take: 5,
        }),
        this.prisma.client.supplier.findMany({
          where: {
            organizationId,
            businessId,
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q } },
            ],
          },
          select: { id: true, name: true, phone: true },
          take: 5,
        }),
        this.prisma.client.dealer.findMany({
          where: {
            organizationId,
            businessId,
            OR: [
              { businessName: { contains: q, mode: 'insensitive' } },
              { contactName: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q } },
            ],
          },
          select: { id: true, businessName: true, contactName: true, phone: true },
          take: 5,
        }),
        this.prisma.client.mtoJobTicket.findMany({
          where: {
            organizationId,
            businessId,
            OR: [
              { jobNumber: { contains: q, mode: 'insensitive' } },
              { title: { contains: q, mode: 'insensitive' } },
            ],
          },
          select: { id: true, jobNumber: true, title: true, status: true },
          take: 5,
        }),
        this.prisma.client.employee.findMany({
          where: {
            organizationId,
            businessId,
            OR: [
              { fullName: { contains: q, mode: 'insensitive' } },
              { employeeCode: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q } },
            ],
          },
          select: { id: true, employeeCode: true, fullName: true, department: true },
          take: 5,
        }),
        this.prisma.client.purchaseOrder.findMany({
          where: {
            organizationId,
            businessId,
            poNumber: { contains: q, mode: 'insensitive' },
          },
          select: { id: true, poNumber: true, status: true },
          take: 5,
        }),
      ]);

    return {
      orders: orders.map((o) => ({
        id: o.id,
        title: `${o.orderNumber} — ${o.customerName}`,
        subtitle: `${o.normalizedPhone} · ${o.status}`,
        href: `/b/${businessId}/orders?search=${encodeURIComponent(o.orderNumber)}`,
      })),
      variants: variants.map((v) => ({
        id: v.id,
        title: `${v.product.name} (${v.sku})`,
        subtitle: v.variantName,
        href: `/b/${businessId}/catalog`,
      })),
      suppliers: suppliers.map((s) => ({
        id: s.id,
        title: s.name,
        subtitle: s.phone || 'Supplier',
        href: `/b/${businessId}/procurement`,
      })),
      dealers: dealers.map((d) => ({
        id: d.id,
        title: d.businessName,
        subtitle: `${d.contactName || 'Dealer'}${d.phone ? ` · ${d.phone}` : ''}`,
        href: `/b/${businessId}/b2b`,
      })),
      mtoJobs: mtoJobs.map((m) => ({
        id: m.id,
        title: `${m.jobNumber} — ${m.title}`,
        subtitle: m.status,
        href: `/b/${businessId}/mto`,
      })),
      employees: employees.map((e) => ({
        id: e.id,
        title: `${e.fullName} (${e.employeeCode})`,
        subtitle: e.department,
        href: `/b/${businessId}/workforce`,
      })),
      purchaseOrders: purchaseOrders.map((p) => ({
        id: p.id,
        title: p.poNumber,
        subtitle: p.status,
        href: `/b/${businessId}/procurement`,
      })),
    };
  }
}
