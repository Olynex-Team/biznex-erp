import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApprovalStatus,
  ExpenseCategory,
  JournalSourceType,
  MtoJobStatus,
  OrderStatus,
  ProductionStatus,
  PurchaseOrderStatus,
  ReturnInspectionStatus,
  ShipmentStatus,
} from '@biznex/database';
import {
  bdtToPoisha,
  computeCapexRecoverySummary,
  fromStoredQty,
  parseOperationalSettings,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { resolveOverviewPeriod } from '../../common/utils/date-period.util';
import { LedgerService } from '../ledger/ledger.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateExpenseDto, RejectApprovalDto } from './expenses.dto';
import {
  computeBusinessHealthScore,
  computeReorderForecast,
} from './insights.util';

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
      include: {
        createdBy: { select: { fullName: true } },
        approvedBy: { select: { fullName: true } },
        voidedBy: { select: { fullName: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const activeItems = items.filter((e) => e.approvalStatus === ApprovalStatus.APPROVED);
    const pendingItems = items.filter(
      (e) => e.approvalStatus === ApprovalStatus.PENDING_APPROVAL,
    );

    const totalPoisha = activeItems.reduce((s, e) => s + e.amountPoisha, 0n);
    const pendingApprovalPoisha = pendingItems.reduce(
      (s, e) => s + e.amountPoisha,
      0n,
    );
    const byCategory: Record<string, bigint> = {};
    for (const item of activeItems) {
      byCategory[item.category] =
        (byCategory[item.category] ?? 0n) + item.amountPoisha;
    }

    return {
      items,
      totalPoisha,
      byCategory,
      pendingApprovalCount: pendingItems.length,
      pendingApprovalPoisha,
    };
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
    const expenseDate = new Date(dto.expenseDate);

    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { operationalSettings: true },
    });
    const opSettings = parseOperationalSettings(biz?.operationalSettings);
    const thresholdBdt = opSettings.expenseApprovalThresholdBdt || 0;
    const requiresApproval =
      thresholdBdt > 0 && dto.amountBdt > thresholdBdt && !user.isSuperAdmin;

    const created = await this.prisma.client.$transaction(async (tx) => {
      if (requiresApproval) {
        return tx.expense.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            expenseDate,
            category,
            accountCode: expenseAccountCode,
            paymentAccountCode: payCode,
            amountPoisha,
            vendorName: dto.vendorName?.trim() || null,
            title: dto.title.trim(),
            note: dto.note?.trim() || null,
            attachmentUrl: dto.attachmentUrl?.trim() || null,
            approvalStatus: ApprovalStatus.PENDING_APPROVAL,
            journalEntryId: null,
            createdById: user.id,
          },
        });
      }

      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        entryDate: expenseDate,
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

      return tx.expense.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          expenseDate,
          category,
          accountCode: expenseAccountCode,
          paymentAccountCode: payCode,
          amountPoisha,
          vendorName: dto.vendorName?.trim() || null,
          title: dto.title.trim(),
          note: dto.note?.trim() || null,
          attachmentUrl: dto.attachmentUrl?.trim() || null,
          approvalStatus: ApprovalStatus.APPROVED,
          approvedById: user.id,
          approvedAt: new Date(),
          journalEntryId: journal.id,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: requiresApproval ? 'EXPENSE_SUBMITTED_FOR_APPROVAL' : 'EXPENSE_POSTED',
      entityType: 'Expense',
      entityId: created.id,
      after: {
        title: created.title,
        amountPoisha: created.amountPoisha,
        approvalStatus: created.approvalStatus,
      },
    });

    return created;
  }

  async approveExpense(
    user: AuthenticatedUser,
    businessId: string,
    expenseId: string,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const expense = await this.prisma.client.expense.findFirst({
      where: { id: expenseId, organizationId: user.organizationId, businessId },
    });
    if (!expense) throw new NotFoundException('Expense entry not found.');
    if (expense.approvalStatus !== ApprovalStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Expense is already in status ${expense.approvalStatus}.`,
      );
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        entryDate: expense.expenseDate,
        description: `Approved Expense (${expense.category}): ${expense.title}`,
        lines: [
          {
            accountCode: expense.accountCode,
            debitPoisha: expense.amountPoisha,
            creditPoisha: 0n,
            description: expense.title,
          },
          {
            accountCode: expense.paymentAccountCode,
            debitPoisha: 0n,
            creditPoisha: expense.amountPoisha,
            description: `Paid via ${expense.paymentAccountCode}`,
          },
        ],
      });

      return tx.expense.update({
        where: { id: expense.id },
        data: {
          approvalStatus: ApprovalStatus.APPROVED,
          approvedById: user.id,
          approvedAt: new Date(),
          journalEntryId: journal.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXPENSE_APPROVED',
      entityType: 'Expense',
      entityId: expense.id,
      after: {
        title: expense.title,
        amountPoisha: expense.amountPoisha,
        journalEntryId: updated.journalEntryId,
      },
    });

    return updated;
  }

  async rejectExpense(
    user: AuthenticatedUser,
    businessId: string,
    expenseId: string,
    dto: RejectApprovalDto,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const expense = await this.prisma.client.expense.findFirst({
      where: { id: expenseId, organizationId: user.organizationId, businessId },
    });
    if (!expense) throw new NotFoundException('Expense entry not found.');
    if (expense.approvalStatus !== ApprovalStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Only PENDING_APPROVAL expenses can be rejected (current: ${expense.approvalStatus}).`,
      );
    }

    const updated = await this.prisma.client.expense.update({
      where: { id: expense.id },
      data: {
        approvalStatus: ApprovalStatus.REJECTED,
        approvedById: user.id,
        approvedAt: new Date(),
        rejectedReason: dto.reason.trim(),
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXPENSE_REJECTED',
      entityType: 'Expense',
      entityId: expense.id,
      after: { rejectedReason: updated.rejectedReason },
    });

    return updated;
  }

  /**
   * P2 Soft-Void: Never hard-deletes financial expense rows.
   * Marks approvalStatus = VOIDED and posts an immutable reversal journal entry if posted to GL.
   */
  async voidExpense(
    user: AuthenticatedUser,
    businessId: string,
    expenseId: string,
    reason: string,
  ) {
    await this.assertBusinessAccess(user, businessId);
    const expense = await this.prisma.client.expense.findFirst({
      where: { id: expenseId, organizationId: user.organizationId, businessId },
    });
    if (!expense) throw new NotFoundException('Expense entry not found.');
    if (expense.approvalStatus === ApprovalStatus.VOIDED) {
      throw new BadRequestException('This expense has already been voided.');
    }

    const cleanReason = reason?.trim() || 'Voided by operator';

    const updated = await this.prisma.client.$transaction(async (tx) => {
      let voidJournalEntryId: string | null = null;
      if (expense.journalEntryId) {
        const je = await tx.journalEntry.findFirst({
          where: {
            id: expense.journalEntryId,
            organizationId: user.organizationId,
            businessId,
          },
          include: { lines: { include: { account: { select: { code: true } } } } },
        });
        if (je && je.lines.length >= 2) {
          const rev = await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.REVERSAL,
            sourceId: je.id,
            description: `Void Reversal of Expense: ${expense.title} (${cleanReason})`,
            lines: je.lines.map((l) => ({
              accountCode: l.account.code,
              debitPoisha: l.creditPoisha,
              creditPoisha: l.debitPoisha,
              description: `Expense void reversal (${expense.title})`,
            })),
          });
          voidJournalEntryId = rev.id;
        }
      }

      return tx.expense.update({
        where: { id: expense.id },
        data: {
          approvalStatus: ApprovalStatus.VOIDED,
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: cleanReason,
          voidJournalEntryId,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'EXPENSE_VOIDED',
      entityType: 'Expense',
      entityId: expense.id,
      before: {
        title: expense.title,
        category: expense.category,
        amountPoisha: expense.amountPoisha,
        approvalStatus: expense.approvalStatus,
      },
      after: {
        approvalStatus: ApprovalStatus.VOIDED,
        voidReason: cleanReason,
        voidJournalEntryId: updated.voidJournalEntryId,
      },
    });

    return {
      voided: true,
      deleted: true,
      id: expense.id,
      voidJournalEntryId: updated.voidJournalEntryId,
    };
  }

  /**
   * Business-Level Executive Overview combining Live Double-Entry Ledger + Order Funnel + Stock & COD alerts.
   */
  async getBusinessOverview(
    user: AuthenticatedUser,
    businessId: string,
    filter?: { period?: string; from?: string; to?: string },
  ) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const overdueCutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const expiry30Cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const resolvedPeriod = resolveOverviewPeriod(
      filter?.period,
      filter?.from,
      filter?.to,
    );
    const hasRange = Boolean(resolvedPeriod.startDate || resolvedPeriod.endDate);
    const rangeFilter: { gte?: Date; lt?: Date } = {};
    if (resolvedPeriod.startDate) rangeFilter.gte = resolvedPeriod.startDate;
    if (resolvedPeriod.endDate) rangeFilter.lt = resolvedPeriod.endDate;

    // Current Asia/Dhaka calendar month bounds for monthly CAPEX reserve preview
    const offsetMs = 6 * 60 * 60 * 1000;
    const nowDhaka = new Date(Date.now() + offsetMs);
    const monthStart = new Date(
      Date.UTC(nowDhaka.getUTCFullYear(), nowDhaka.getUTCMonth(), 1) - offsetMs,
    );
    const monthEnd = new Date(
      Date.UTC(nowDhaka.getUTCFullYear(), nowDhaka.getUTCMonth() + 1, 1) - offsetMs,
    );

    const [
      businessRow,
      accounts,
      bsLineSums,
      pnlLineSums,
      currentMonthLineSums,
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
      fixedAssets,
      capexAllocations,
    ] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId },
        select: { id: true, operationalSettings: true },
      }),
      this.prisma.client.account.findMany({
        where: { organizationId, businessId, isActive: true },
        select: { id: true, code: true, type: true, subType: true },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: {
          organizationId,
          businessId,
          ...(resolvedPeriod.endDate
            ? { journalEntry: { entryDate: { lt: resolvedPeriod.endDate } } }
            : {}),
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      hasRange
        ? this.prisma.client.journalLine.groupBy({
            by: ['accountId'],
            where: {
              organizationId,
              businessId,
              journalEntry: { entryDate: rangeFilter },
            },
            _sum: { debitPoisha: true, creditPoisha: true },
          })
        : Promise.resolve(null),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: {
          organizationId,
          businessId,
          journalEntry: { entryDate: { gte: monthStart, lt: monthEnd } },
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      this.prisma.client.order.findMany({
        where: {
          organizationId,
          businessId,
          ...(hasRange ? { createdAt: rangeFilter } : {}),
        },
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
        where: {
          organizationId,
          businessId,
          ...(hasRange ? { spendDate: rangeFilter } : {}),
        },
        _sum: { bdtAmountPoisha: true },
      }),
      this.prisma.client.stockLevel.findMany({
        where: { organizationId, businessId },
        include: {
          variant: {
            select: {
              quantityScale: true,
              product: { select: { lowStockAlertAt: true } },
            },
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
      this.prisma.client.fixedAsset.findMany({
        where: { organizationId, businessId, isDisposed: false },
        select: {
          purchaseCostPoisha: true,
          salvageValuePoisha: true,
          usefulLifeMonths: true,
        },
      }),
      this.prisma.client.capexRecoveryAllocation.aggregate({
        where: { organizationId, businessId },
        _sum: { allocatedPoisha: true },
      }),
    ]);

    const bsSumMap = new Map(
      bsLineSums.map((r) => [
        r.accountId,
        {
          debit: r._sum.debitPoisha ?? 0n,
          credit: r._sum.creditPoisha ?? 0n,
        },
      ]),
    );
    const pnlSumMap = pnlLineSums
      ? new Map(
          pnlLineSums.map((r) => [
            r.accountId,
            {
              debit: r._sum.debitPoisha ?? 0n,
              credit: r._sum.creditPoisha ?? 0n,
            },
          ]),
        )
      : bsSumMap;

    let revenuePoisha = 0n;
    let cogsPoisha = 0n;
    let expensePoisha = 0n;
    let depreciationPoisha = 0n;
    let operatingExpensePoisha = 0n;
    let cashBankMfsPoisha = 0n;
    let courierReceivablePoisha = 0n;
    let inventoryAssetPoisha = 0n;
    let payablePoisha = 0n;

    for (const a of accounts) {
      if (a.type === 'REVENUE' || a.type === 'COGS' || a.type === 'EXPENSE') {
        const s = pnlSumMap.get(a.id);
        if (!s) continue;
        if (a.type === 'REVENUE') revenuePoisha += s.credit - s.debit;
        else if (a.type === 'COGS') cogsPoisha += s.debit - s.credit;
        else {
          const net = s.debit - s.credit;
          expensePoisha += net;
          if (a.code === '6600') depreciationPoisha += net;
          else operatingExpensePoisha += net;
        }
        continue;
      }

      const s = bsSumMap.get(a.id);
      if (!s) continue;
      if (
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

    const grossProfitPoisha = revenuePoisha - cogsPoisha;
    const operatingProfitPoisha = grossProfitPoisha - operatingExpensePoisha;
    const operatingMarginPct =
      revenuePoisha > 0n
        ? Number((operatingProfitPoisha * 10000n) / revenuePoisha) / 100
        : 0;

    const netProfitPoisha = revenuePoisha - cogsPoisha - expensePoisha;
    const profitMarginPct =
      revenuePoisha > 0n
        ? Number((netProfitPoisha * 10000n) / revenuePoisha) / 100
        : 0;

    const opSettings = parseOperationalSettings(businessRow?.operationalSettings);
    let totalInvestedPoisha = 0n;
    let monthlyDepreciationPoisha = 0n;
    for (const fa of fixedAssets) {
      totalInvestedPoisha += fa.purchaseCostPoisha;
      const base =
        fa.purchaseCostPoisha > fa.salvageValuePoisha
          ? fa.purchaseCostPoisha - fa.salvageValuePoisha
          : 0n;
      if (fa.usefulLifeMonths > 0) {
        monthlyDepreciationPoisha += base / BigInt(fa.usefulLifeMonths);
      }
    }
    const monthSumMap = new Map(
      currentMonthLineSums.map((r) => [
        r.accountId,
        {
          debit: r._sum.debitPoisha ?? 0n,
          credit: r._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    let currentMonthRevenuePoisha = 0n;
    let currentMonthCogsPoisha = 0n;
    let currentMonthOperatingExpensePoisha = 0n;
    for (const a of accounts) {
      const ms = monthSumMap.get(a.id);
      if (!ms) continue;
      if (a.type === 'REVENUE') currentMonthRevenuePoisha += ms.credit - ms.debit;
      else if (a.type === 'COGS') currentMonthCogsPoisha += ms.debit - ms.credit;
      else if (a.type === 'EXPENSE' && a.code !== '6600') {
        currentMonthOperatingExpensePoisha += ms.debit - ms.credit;
      }
    }
    const currentMonthOperatingProfitPoisha =
      currentMonthRevenuePoisha -
      currentMonthCogsPoisha -
      currentMonthOperatingExpensePoisha;

    const totalRecoveredPoisha = capexAllocations._sum.allocatedPoisha ?? 0n;
    const capexSummary = computeCapexRecoverySummary({
      totalInvestedPoisha,
      totalRecoveredPoisha,
      periodRevenuePoisha: currentMonthRevenuePoisha,
      periodOperatingProfitPoisha: currentMonthOperatingProfitPoisha,
      monthlyDepreciationPoisha,
      mode: opSettings.capexRecoveryMode,
      ratePct: opSettings.capexRecoveryPct,
    });

    const onlineOrders = orders.filter((o) => !o.isOfflineSale);
    const offlineOrders = orders.filter((o) => o.isOfflineSale);

    const lowStockCount = stockLevels.filter(
      (l) =>
        fromStoredQty(
          Math.max(0, l.quantityOnHand - l.quantityAllocated),
          l.variant.quantityScale,
        ) <= l.variant.product.lowStockAlertAt,
    ).length;

    return {
      period: {
        key: resolvedPeriod.periodKey,
        from: resolvedPeriod.startDate?.toISOString() ?? null,
        to: resolvedPeriod.endDate?.toISOString() ?? null,
      },
      financials: {
        revenuePoisha,
        cogsPoisha,
        grossProfitPoisha,
        expensePoisha,
        operatingExpensePoisha,
        depreciationPoisha,
        operatingProfitPoisha,
        operatingMarginPct,
        netProfitPoisha,
        profitMarginPct,
        cashBankMfsPoisha,
        courierReceivablePoisha,
        inventoryAssetPoisha,
        payablePoisha,
        adSpendPoisha: adSpendSum._sum.bdtAmountPoisha ?? 0n,
      },
      capex: capexSummary,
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

  /**
   * Smart Business Insights: Health Score, 30-day Sales Velocity & Reorder Forecast,
   * Prioritized Operational Alerts, and Live Onboarding Checklist.
   */
  async getBusinessInsights(user: AuthenticatedUser, businessId: string) {
    await this.assertBusinessAccess(user, businessId);
    const organizationId = user.organizationId;
    const now = Date.now();
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now - 60 * 24 * 60 * 60 * 1000);
    const overdueCutoff = new Date(now - 5 * 24 * 60 * 60 * 1000);
    const expiry30Cutoff = new Date(now + 30 * 24 * 60 * 60 * 1000);

    const [
      orders,
      recentOrderItems,
      stockLevels,
      stockBatches,
      shipments,
      pendingReturnsCount,
      accounts,
      lineSums,
      productsCount,
      batchesCount,
      credentialsCount,
      connectorsCount,
      expensesCount,
    ] = await Promise.all([
      this.prisma.client.order.findMany({
        where: { organizationId, businessId },
        select: { status: true },
      }),
      this.prisma.client.orderItem.findMany({
        where: {
          organizationId,
          businessId,
          order: {
            status: { not: OrderStatus.CANCELLED },
            createdAt: { gte: thirtyDaysAgo },
          },
        },
        select: { variantId: true, quantity: true },
      }),
      this.prisma.client.stockLevel.findMany({
        where: { organizationId, businessId },
        include: {
          variant: {
            select: {
              id: true,
              sku: true,
              variantName: true,
              product: { select: { name: true, lowStockAlertAt: true } },
            },
          },
        },
      }),
      this.prisma.client.stockBatch.findMany({
        where: { organizationId, businessId, remainingQuantity: { gt: 0 } },
        select: { variantId: true, expiresAt: true, receivedAt: true },
      }),
      this.prisma.client.shipment.findMany({
        where: { organizationId, businessId },
        select: {
          provider: true,
          status: true,
          isCodSettled: true,
          deliveredAt: true,
        },
      }),
      this.prisma.client.returnInspection.count({
        where: {
          organizationId,
          businessId,
          status: ReturnInspectionStatus.PENDING_INSPECTION,
        },
      }),
      this.prisma.client.account.findMany({
        where: { organizationId, businessId, isActive: true },
        select: { id: true, type: true },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: { organizationId, businessId },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      this.prisma.client.product.count({ where: { organizationId, businessId } }),
      this.prisma.client.stockBatch.count({ where: { organizationId, businessId } }),
      this.prisma.client.integrationCredential.count({
        where: { organizationId, businessId, isActive: true },
      }),
      this.prisma.client.websiteConnector.count({
        where: { organizationId, businessId, isActive: true },
      }),
      this.prisma.client.expense.count({ where: { organizationId, businessId } }),
    ]);

    // Ledger totals for Profitability sub-score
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
    for (const acct of accounts) {
      const s = sumMap.get(acct.id);
      if (!s) continue;
      if (acct.type === 'REVENUE') revenuePoisha += s.credit - s.debit;
      else if (acct.type === 'COGS') cogsPoisha += s.debit - s.credit;
      else if (acct.type === 'EXPENSE') expensePoisha += s.debit - s.credit;
    }
    const netProfitPoisha = revenuePoisha - cogsPoisha - expensePoisha;

    const deliveredCount = orders.filter(
      (o) =>
        o.status === OrderStatus.DELIVERED ||
        o.status === OrderStatus.PARTIAL_DELIVERED,
    ).length;
    const returnedCount = orders.filter(
      (o) => o.status === OrderStatus.RETURNED,
    ).length;

    const overdueCodCount = shipments.filter(
      (s) =>
        s.status === ShipmentStatus.DELIVERED &&
        !s.isCodSettled &&
        s.deliveredAt !== null &&
        s.deliveredAt < overdueCutoff,
    ).length;

    const expiringBatchesCount = stockBatches.filter(
      (b) => b.expiresAt !== null && b.expiresAt <= expiry30Cutoff,
    ).length;

    // 30-day velocity map
    const soldByVariant = new Map<string, number>();
    for (const item of recentOrderItems) {
      if (!item.variantId) continue;
      soldByVariant.set(
        item.variantId,
        (soldByVariant.get(item.variantId) ?? 0) + item.quantity,
      );
    }

    const olderBatchVariants = new Set<string>();
    for (const b of stockBatches) {
      if (b.receivedAt <= sixtyDaysAgo) {
        olderBatchVariants.add(b.variantId);
      }
    }

    // Aggregate stock levels across warehouses per variant
    const stockByVariant = new Map<
      string,
      {
        variantId: string;
        sku: string;
        productName: string;
        variantName: string;
        availableQty: number;
        lowStockAlertAt: number;
      }
    >();
    for (const lvl of stockLevels) {
      const avail = Math.max(0, lvl.quantityOnHand - lvl.quantityAllocated);
      const existing = stockByVariant.get(lvl.variantId);
      if (existing) {
        existing.availableQty += avail;
      } else {
        stockByVariant.set(lvl.variantId, {
          variantId: lvl.variantId,
          sku: lvl.variant.sku,
          productName: lvl.variant.product.name,
          variantName: lvl.variant.variantName,
          availableQty: avail,
          lowStockAlertAt: lvl.variant.product.lowStockAlertAt,
        });
      }
    }

    const reorderForecast = computeReorderForecast(
      [...stockByVariant.values()].map((v) => ({
        ...v,
        sold30d: soldByVariant.get(v.variantId) ?? 0,
        hasOlderStock: olderBatchVariants.has(v.variantId),
      })),
    ).slice(0, 15);

    const lowStockSkus = [...stockByVariant.values()].filter(
      (v) => v.availableQty <= v.lowStockAlertAt,
    ).length;

    const health = computeBusinessHealthScore({
      deliveredCount,
      returnedCount,
      revenuePoisha,
      netProfitPoisha,
      lowStockSkus,
      totalSkus: stockByVariant.size,
      overdueCodCount,
      pendingReturnsCount,
    });

    // High-RTO courier detection
    const providerStats = new Map<string, { delivered: number; returned: number }>();
    for (const sh of shipments) {
      const cur = providerStats.get(sh.provider) || { delivered: 0, returned: 0 };
      if (
        sh.status === ShipmentStatus.DELIVERED ||
        sh.status === ShipmentStatus.PARTIAL_DELIVERED
      ) {
        cur.delivered += 1;
      } else if (sh.status === ShipmentStatus.RETURNED) {
        cur.returned += 1;
      }
      providerStats.set(sh.provider, cur);
    }

    const insights: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info' | 'positive';
      category: string;
      title: string;
      description: string;
      metric?: string;
      actionLabel: string;
      href: string;
    }> = [];

    const criticalSkus = reorderForecast.filter((r) => r.urgency === 'CRITICAL');
    const topCritical = criticalSkus[0];
    if (topCritical) {
      insights.push({
        id: 'critical-stockout',
        severity: 'critical',
        category: 'INVENTORY',
        title: `${criticalSkus.length} SKU(s) Need Immediate Reorder`,
        description: `${topCritical.productName} (${topCritical.sku}) has ${topCritical.availableQty} unit(s) left${
          topCritical.daysRemaining !== null ? ` (~${topCritical.daysRemaining}d cover)` : ''
        }.`,
        metric: `${topCritical.suggestedReorderQty > 0 ? `+${topCritical.suggestedReorderQty} rec` : `${topCritical.availableQty} left`}`,
        actionLabel: 'Create Draft PO',
        href: `/b/${businessId}/procurement?reorderVariantId=${topCritical.variantId}&qty=${Math.max(1, topCritical.suggestedReorderQty || 10)}`,
      });
    }

    if (overdueCodCount > 0) {
      insights.push({
        id: 'overdue-cod',
        severity: 'critical',
        category: 'CASHFLOW',
        title: `${overdueCodCount} COD Parcel(s) Unsettled >5 Days`,
        description: 'Import courier CSV statement or mark COD payouts settled to unlock cash.',
        metric: `${overdueCodCount} parcels`,
        actionLabel: 'Reconcile COD',
        href: `/b/${businessId}/couriers`,
      });
    }

    for (const [provider, st] of providerStats.entries()) {
      const completed = st.delivered + st.returned;
      if (completed >= 3) {
        const rtoPct = Math.round((st.returned / completed) * 100);
        if (rtoPct >= 25) {
          insights.push({
            id: `high-rto-${provider}`,
            severity: 'warning',
            category: 'COURIER',
            title: `High Return Rate on ${provider} (${rtoPct}% RTO)`,
            description: `${st.returned} of ${completed} completed parcels returned. Tighten pre-dispatch call verification.`,
            metric: `${rtoPct}% RTO`,
            actionLabel: 'Review Courier Stats',
            href: `/b/${businessId}/couriers`,
          });
        }
      }
    }

    if (expiringBatchesCount > 0) {
      insights.push({
        id: 'fefo-expiry',
        severity: 'warning',
        category: 'FEFO',
        title: `${expiringBatchesCount} Batch(es) Expiring Within 30 Days`,
        description: 'Prioritize FEFO dispatch or run promotional clearance before expiry loss.',
        metric: `${expiringBatchesCount} lots`,
        actionLabel: 'Inspect FEFO Lots',
        href: `/b/${businessId}/inventory`,
      });
    }

    if (revenuePoisha > 0n && netProfitPoisha < 0n) {
      insights.push({
        id: 'negative-margin',
        severity: 'critical',
        category: 'PROFITABILITY',
        title: 'Net Operating Margin is Negative',
        description: 'COGS, ad spend, and overhead currently exceed net delivered revenue.',
        metric: 'Loss',
        actionLabel: 'Inspect Unit Economics',
        href: `/b/${businessId}/profitability`,
      });
    } else if (revenuePoisha > 0n && netProfitPoisha > 0n && insights.length < 2) {
      const margin = Math.round((Number(netProfitPoisha) / Number(revenuePoisha)) * 1000) / 10;
      insights.push({
        id: 'healthy-margin',
        severity: 'positive',
        category: 'PROFITABILITY',
        title: `Healthy Net Margin at ${margin}%`,
        description: 'Unit economics and overhead ratio are generating net ledger profit.',
        metric: `${margin}%`,
        actionLabel: 'View Profit Analytics',
        href: `/b/${businessId}/profitability`,
      });
    }

    const deadStockCount = reorderForecast.filter((r) => r.urgency === 'DEAD_STOCK').length;
    if (deadStockCount > 0) {
      insights.push({
        id: 'dead-stock',
        severity: 'info',
        category: 'CAPITAL',
        title: `${deadStockCount} Slow/Dead-Stock SKU(s) (>60d)`,
        description: 'Consider bundling slow SKUs with bestsellers or running clearance POS discounts.',
        metric: `${deadStockCount} SKUs`,
        actionLabel: 'View Inventory',
        href: `/b/${businessId}/inventory`,
      });
    }

    const steps = [
      {
        key: 'catalog',
        title: 'Add your first Product & SKU',
        description: 'Define selling price, cost basis, and barcode.',
        done: productsCount > 0,
        href: `/b/${businessId}/catalog`,
      },
      {
        key: 'stock',
        title: 'Receive Opening Stock Batch',
        description: 'Log warehouse inventory so orders & POS can fulfill.',
        done: batchesCount > 0,
        href: `/b/${businessId}/inventory`,
      },
      {
        key: 'integrations',
        title: 'Connect Courier / Website / BDCourier',
        description: 'Add Steadfast, Pathao, RedX or WooCommerce keys in Vault.',
        done: credentialsCount + connectorsCount > 0,
        href: `/b/${businessId}?tab=integrations`,
      },
      {
        key: 'orders',
        title: 'Process your first Order or POS Sale',
        description: 'Test smart order entry, fraud check, or quick POS.',
        done: orders.length > 0,
        href: `/b/${businessId}/orders`,
      },
      {
        key: 'finance',
        title: 'Record an Expense or Review Accounting Ledger',
        description: 'Keep double-entry P&L and cash books balanced.',
        done: expensesCount > 0,
        href: `/b/${businessId}/expenses`,
      },
    ];

    const completedCount = steps.filter((s) => s.done).length;

    return {
      health,
      reorderForecast,
      insights: insights.slice(0, 6),
      onboarding: {
        completedCount,
        totalCount: steps.length,
        progressPct: Math.round((completedCount / steps.length) * 100),
        steps,
      },
    };
  }
}
