import { Injectable } from '@nestjs/common';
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
  ) {}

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

  /**
   * Business-Level Executive Overview combining Live Double-Entry Ledger + Order Funnel + Stock & COD alerts.
   */
  async getBusinessOverview(organizationId: string, businessId: string) {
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
}
