import { Injectable } from '@nestjs/common';
import { bdtToPoisha } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateHqExpenseDto } from './mother.dto';

@Injectable()
export class MotherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listHqExpenses(organizationId: string) {
    const items = await this.prisma.client.hqExpense.findMany({
      where: { organizationId },
      include: { createdBy: { select: { fullName: true, email: true } } },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const totalPoisha = items.reduce((s, e) => s + e.amountPoisha, 0n);
    const byCategory: Record<string, bigint> = {};
    for (const item of items) {
      byCategory[item.category] = (byCategory[item.category] ?? 0n) + item.amountPoisha;
    }

    return { items, totalPoisha, byCategory };
  }

  async createHqExpense(user: AuthenticatedUser, dto: CreateHqExpenseDto) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const created = await this.prisma.client.hqExpense.create({
      data: {
        organizationId: user.organizationId,
        expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : new Date(),
        category: dto.category.trim().toUpperCase(),
        title: dto.title.trim(),
        vendorName: dto.vendorName?.trim() || null,
        amountPoisha,
        paymentMethod: dto.paymentMethod?.trim().toUpperCase() || 'BANK',
        referenceNo: dto.referenceNo?.trim() || null,
        note: dto.note?.trim() || null,
        createdById: user.id,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'MOTHER_HQ_EXPENSE_RECORDED',
      entityType: 'HqExpense',
      entityId: created.id,
      after: { title: created.title, category: created.category, amountPoisha },
    });

    return created;
  }

  async getOverview(user: AuthenticatedUser) {
    const orgId = user.organizationId;

    const [
      businesses,
      activeUsersCount,
      masterFraudCount,
      accounts,
      lineSums,
      recentAudits,
      allOrders,
      hqExpenseAgg,
    ] = await Promise.all([
        this.prisma.client.business.findMany({
          where: { organizationId: orgId },
          include: {
            _count: {
              select: {
                memberships: true,
                warehouses: true,
                websiteConnectors: true,
                journalEntries: true,
                fraudBlacklistEntries: true,
                orders: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.client.user.count({
          where: { organizationId: orgId, isActive: true },
        }),
        this.prisma.client.fraudBlacklistEntry.count({
          where: { organizationId: orgId, isActive: true },
        }),
        this.prisma.client.account.findMany({
          where: { organizationId: orgId, isActive: true },
          select: { id: true, businessId: true, code: true, type: true, subType: true },
        }),
        this.prisma.client.journalLine.groupBy({
          by: ['accountId'],
          where: { organizationId: orgId },
          _sum: { debitPoisha: true, creditPoisha: true },
        }),
        this.prisma.client.auditLog.findMany({
          where: { organizationId: orgId },
          include: {
            actor: { select: { id: true, fullName: true, email: true } },
            business: { select: { id: true, name: true, slug: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
        }),
        this.prisma.client.order.findMany({
          where: { organizationId: orgId },
          select: { businessId: true, status: true, isOfflineSale: true },
        }),
        this.prisma.client.hqExpense.aggregate({
          where: { organizationId: orgId },
          _sum: { amountPoisha: true },
        }),
      ]);

    const sumByAccountId = new Map(
      lineSums.map((r) => [
        r.accountId,
        {
          debit: r._sum.debitPoisha ?? 0n,
          credit: r._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    const perBizMetrics = new Map<
      string,
      {
        revenuePoisha: bigint;
        cogsPoisha: bigint;
        expensePoisha: bigint;
        cashBankMfsPoisha: bigint;
        courierReceivablePoisha: bigint;
        b2bReceivablePoisha: bigint;
        inventoryAssetPoisha: bigint;
        payablePoisha: bigint;
      }
    >();

    for (const b of businesses) {
      perBizMetrics.set(b.id, {
        revenuePoisha: 0n,
        cogsPoisha: 0n,
        expensePoisha: 0n,
        cashBankMfsPoisha: 0n,
        courierReceivablePoisha: 0n,
        b2bReceivablePoisha: 0n,
        inventoryAssetPoisha: 0n,
        payablePoisha: 0n,
      });
    }

    for (const acct of accounts) {
      const m = perBizMetrics.get(acct.businessId);
      if (!m) continue;
      const sums = sumByAccountId.get(acct.id);
      if (!sums) continue;

      if (acct.type === 'REVENUE') {
        m.revenuePoisha += sums.credit - sums.debit;
      } else if (acct.type === 'COGS') {
        m.cogsPoisha += sums.debit - sums.credit;
      } else if (acct.type === 'EXPENSE') {
        m.expensePoisha += sums.debit - sums.credit;
      } else if (
        acct.subType === 'CASH' ||
        acct.subType === 'BANK' ||
        acct.subType === 'MFS_CLEARING'
      ) {
        m.cashBankMfsPoisha += sums.debit - sums.credit;
      } else if (acct.subType === 'COURIER_RECEIVABLE') {
        m.courierReceivablePoisha += sums.debit - sums.credit;
      } else if (acct.subType === 'ACCOUNTS_RECEIVABLE') {
        m.b2bReceivablePoisha += sums.debit - sums.credit;
      } else if (acct.subType.startsWith('INVENTORY')) {
        m.inventoryAssetPoisha += sums.debit - sums.credit;
      } else if (
        acct.subType === 'ACCOUNTS_PAYABLE' ||
        acct.subType === 'SALARY_PAYABLE'
      ) {
        m.payablePoisha += sums.credit - sums.debit;
      }
    }

    let totalRevenuePoisha = 0n;
    let totalCogsPoisha = 0n;
    let totalExpensePoisha = 0n;
    let totalCashBankMfsPoisha = 0n;
    let totalCourierReceivablePoisha = 0n;
    let totalB2bReceivablePoisha = 0n;
    let totalInventoryAssetPoisha = 0n;
    let totalPayablePoisha = 0n;

    const businessSummaries = businesses.map((b) => {
      const m = perBizMetrics.get(b.id)!;
      const netProfitPoisha = m.revenuePoisha - m.cogsPoisha - m.expensePoisha;
      const profitMarginPct =
        m.revenuePoisha > 0n
          ? Number((netProfitPoisha * 10000n) / m.revenuePoisha) / 100
          : 0;

      totalRevenuePoisha += m.revenuePoisha;
      totalCogsPoisha += m.cogsPoisha;
      totalExpensePoisha += m.expensePoisha;
      totalCashBankMfsPoisha += m.cashBankMfsPoisha;
      totalCourierReceivablePoisha += m.courierReceivablePoisha;
      totalB2bReceivablePoisha += m.b2bReceivablePoisha;
      totalInventoryAssetPoisha += m.inventoryAssetPoisha;
      totalPayablePoisha += m.payablePoisha;

      return {
        id: b.id,
        name: b.name,
        slug: b.slug,
        invoicePrefix: b.invoicePrefix,
        templateKey: b.templateKey,
        isActive: b.isActive,
        counts: b._count,
        financials: {
          ...m,
          netProfitPoisha,
          profitMarginPct,
        },
      };
    });

    const totalHqExpensePoisha = hqExpenseAgg._sum.amountPoisha ?? 0n;
    const totalNetProfitPoisha =
      totalRevenuePoisha - totalCogsPoisha - totalExpensePoisha;
    const groupNetProfitAfterHqPoisha =
      totalNetProfitPoisha - totalHqExpensePoisha;
    const totalProfitMarginPct =
      totalRevenuePoisha > 0n
        ? Number((groupNetProfitAfterHqPoisha * 10000n) / totalRevenuePoisha) / 100
        : 0;
    const netLiquidPositionPoisha =
      totalCashBankMfsPoisha +
      totalCourierReceivablePoisha +
      totalB2bReceivablePoisha -
      totalPayablePoisha;

    const onlineOrders = allOrders.filter((o) => !o.isOfflineSale);
    const offlinePosSales = allOrders.filter((o) => o.isOfflineSale).length;
    const confirmedOrders = onlineOrders.filter((o) =>
      ['CONFIRMED', 'PACKING', 'DISPATCHED', 'DELIVERED', 'PARTIAL_DELIVERED', 'RETURNED'].includes(o.status),
    ).length;
    const deliveredOrders = onlineOrders.filter(
      (o) => o.status === 'DELIVERED' || o.status === 'PARTIAL_DELIVERED',
    ).length;
    const returnedOrders = onlineOrders.filter((o) => o.status === 'RETURNED').length;

    return {
      counts: {
        businesses: businesses.length,
        activeBusinesses: businesses.filter((b) => b.isActive).length,
        activeUsers: activeUsersCount,
        masterFraudEntries: masterFraudCount,
      },
      orderFunnel: {
        rawOrders: onlineOrders.length,
        confirmedOrders,
        deliveredOrders,
        returnedOrders,
        offlinePosSales,
      },
      consolidated: {
        totalRevenuePoisha,
        totalCogsPoisha,
        totalExpensePoisha,
        totalHqExpensePoisha,
        totalNetProfitPoisha,
        groupNetProfitAfterHqPoisha,
        totalProfitMarginPct,
        totalCashBankMfsPoisha,
        totalCourierReceivablePoisha,
        totalB2bReceivablePoisha,
        totalInventoryAssetPoisha,
        totalPayablePoisha,
        netLiquidPositionPoisha,
      },
      businesses: businessSummaries,
      recentAudits,
    };
  }
}
