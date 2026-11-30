import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';

@Injectable()
export class MotherService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(user: AuthenticatedUser) {
    const orgId = user.organizationId;

    const [businesses, activeUsersCount, masterFraudCount, accounts, lineSums, recentAudits] =
      await Promise.all([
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

    const totalNetProfitPoisha =
      totalRevenuePoisha - totalCogsPoisha - totalExpensePoisha;
    const totalProfitMarginPct =
      totalRevenuePoisha > 0n
        ? Number((totalNetProfitPoisha * 10000n) / totalRevenuePoisha) / 100
        : 0;

    return {
      counts: {
        businesses: businesses.length,
        activeBusinesses: businesses.filter((b) => b.isActive).length,
        activeUsers: activeUsersCount,
        masterFraudEntries: masterFraudCount,
      },
      consolidated: {
        totalRevenuePoisha,
        totalCogsPoisha,
        totalExpensePoisha,
        totalNetProfitPoisha,
        totalProfitMarginPct,
        totalCashBankMfsPoisha,
        totalCourierReceivablePoisha,
        totalPayablePoisha,
      },
      businesses: businessSummaries,
      recentAudits,
    };
  }
}
