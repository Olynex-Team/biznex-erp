import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AccountType, Prisma } from '@biznex/database';
import {
  assertBalancedJournalLines,
  BalancedJournalLineInput,
  bdtToPoisha,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { resolveOverviewPeriod } from '../../common/utils/date-period.util';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { CreateHqExpenseDto, PostHqCapitalDto, VoidHqExpenseDto } from './mother.dto';

const DEFAULT_HQ_ACCOUNTS: Array<{
  code: string;
  name: string;
  type: AccountType;
  subType: string;
}> = [
  { code: '1000', name: 'HQ Cash in Hand', type: AccountType.ASSET, subType: 'CASH' },
  { code: '1010', name: 'HQ Bank Account', type: AccountType.ASSET, subType: 'BANK' },
  { code: '1020', name: 'HQ MFS / Corporate Card', type: AccountType.ASSET, subType: 'MFS_CLEARING' },
  { code: '3000', name: 'Group Owner Capital (HQ)', type: AccountType.EQUITY, subType: 'OWNER_CAPITAL' },
  { code: '6000', name: 'HQ Software & ERP Hosting', type: AccountType.EXPENSE, subType: 'TECH' },
  { code: '6100', name: 'HQ Legal, Tax & Audit', type: AccountType.EXPENSE, subType: 'LEGAL' },
  { code: '6200', name: 'HQ Group Rent & Office', type: AccountType.EXPENSE, subType: 'RENT' },
  { code: '6300', name: 'HQ Executive & Management', type: AccountType.EXPENSE, subType: 'MANAGEMENT' },
  { code: '6900', name: 'HQ Miscellaneous Overhead', type: AccountType.EXPENSE, subType: 'OTHER' },
];

const HQ_CATEGORY_TO_ACCOUNT: Record<string, string> = {
  ERP_HOSTING: '6000',
  SOFTWARE: '6000',
  LEGAL_TAX: '6100',
  GROUP_RENT: '6200',
  MANAGEMENT: '6300',
  OTHER: '6900',
};

function hqPaymentMethodToAccount(method?: string): string {
  const m = (method || 'BANK').trim().toUpperCase();
  if (m === 'CASH' || m === '1000') return '1000';
  if (m === 'MFS' || m === 'CARD' || m === '1020') return '1020';
  return '1010';
}

@Injectable()
export class MotherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async ensureHqAccountsInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
  ) {
    const existing = await tx.hqAccount.findMany({
      where: { organizationId },
    });
    const existingCodes = new Set(existing.map((a) => a.code));
    const missing = DEFAULT_HQ_ACCOUNTS.filter((a) => !existingCodes.has(a.code));
    if (missing.length > 0) {
      await tx.hqAccount.createMany({
        data: missing.map((a) => ({
          organizationId,
          code: a.code,
          name: a.name,
          type: a.type,
          subType: a.subType,
          isSystem: true,
        })),
        skipDuplicates: true,
      });
    }
    const all = await tx.hqAccount.findMany({ where: { organizationId } });
    return new Map(all.map((a) => [a.code, a]));
  }

  private async postHqBalancedEntryInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      actorUserId?: string;
      entryDate?: Date;
      sourceType: string;
      sourceId?: string;
      description: string;
      reversedEntryId?: string;
      lines: BalancedJournalLineInput[];
    },
  ) {
    assertBalancedJournalLines(params.lines);
    const acctMap = await this.ensureHqAccountsInTx(tx, params.organizationId);
    const totalDebitPoisha = params.lines.reduce((s, l) => s + l.debitPoisha, 0n);
    const totalCreditPoisha = params.lines.reduce((s, l) => s + l.creditPoisha, 0n);
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();

    return tx.hqJournalEntry.create({
      data: {
        organizationId: params.organizationId,
        entryNumber: `HQ-JV-${stamp}-${suffix}`,
        entryDate: params.entryDate ?? new Date(),
        sourceType: params.sourceType,
        sourceId: params.sourceId ?? null,
        description: params.description,
        totalDebitPoisha,
        totalCreditPoisha,
        reversedEntryId: params.reversedEntryId ?? null,
        createdById: params.actorUserId ?? null,
        lines: {
          create: params.lines.map((l) => {
            const acct = acctMap.get(l.accountCode);
            if (!acct) {
              throw new BadRequestException(`Unknown HQ Account code: ${l.accountCode}`);
            }
            return {
              organizationId: params.organizationId,
              hqAccountId: acct.id,
              debitPoisha: l.debitPoisha,
              creditPoisha: l.creditPoisha,
              description: l.description ?? null,
            };
          }),
        },
      },
      include: {
        lines: { include: { hqAccount: { select: { code: true, name: true } } } },
      },
    });
  }

  async listHqExpenses(organizationId: string) {
    const items = await this.prisma.client.hqExpense.findMany({
      where: { organizationId },
      include: {
        createdBy: { select: { fullName: true, email: true } },
        voidedBy: { select: { fullName: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const active = items.filter((e) => !e.voidedAt);
    const totalPoisha = active.reduce((s, e) => s + e.amountPoisha, 0n);
    const byCategory: Record<string, bigint> = {};
    for (const item of active) {
      byCategory[item.category] = (byCategory[item.category] ?? 0n) + item.amountPoisha;
    }

    return { items, totalPoisha, byCategory };
  }

  async createHqExpense(user: AuthenticatedUser, dto: CreateHqExpenseDto) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const category = dto.category.trim().toUpperCase();
    const paymentMethod = dto.paymentMethod?.trim().toUpperCase() || 'BANK';
    const expenseDate = dto.expenseDate ? new Date(dto.expenseDate) : new Date();
    const expenseAcct = HQ_CATEGORY_TO_ACCOUNT[category] || '6900';
    const payAcct = hqPaymentMethodToAccount(paymentMethod);

    const created = await this.prisma.client.$transaction(async (tx) => {
      const je = await this.postHqBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        actorUserId: user.id,
        entryDate: expenseDate,
        sourceType: 'HQ_EXPENSE',
        description: `Mother HQ Expense (${category}): ${dto.title.trim()}`,
        lines: [
          {
            accountCode: expenseAcct,
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: dto.title.trim(),
          },
          {
            accountCode: payAcct,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `Paid via ${paymentMethod}`,
          },
        ],
      });

      return tx.hqExpense.create({
        data: {
          organizationId: user.organizationId,
          expenseDate,
          category,
          title: dto.title.trim(),
          vendorName: dto.vendorName?.trim() || null,
          amountPoisha,
          paymentMethod,
          referenceNo: dto.referenceNo?.trim() || null,
          attachmentUrl: dto.attachmentUrl?.trim() || null,
          journalEntryId: je.id,
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'MOTHER_HQ_EXPENSE_RECORDED',
      entityType: 'HqExpense',
      entityId: created.id,
      after: {
        title: created.title,
        category: created.category,
        amountPoisha,
        journalEntryId: created.journalEntryId,
      },
    });

    return created;
  }

  async voidHqExpense(
    user: AuthenticatedUser,
    expenseId: string,
    dto: VoidHqExpenseDto,
  ) {
    const existing = await this.prisma.client.hqExpense.findFirst({
      where: { id: expenseId, organizationId: user.organizationId },
    });
    if (!existing) throw new NotFoundException('Mother HQ expense not found.');
    if (existing.voidedAt) {
      throw new BadRequestException('This Mother HQ expense is already voided.');
    }

    const cleanReason = dto.reason.trim();
    const updated = await this.prisma.client.$transaction(async (tx) => {
      let voidJournalEntryId: string | null = null;
      if (existing.journalEntryId) {
        const origJe = await tx.hqJournalEntry.findFirst({
          where: { id: existing.journalEntryId, organizationId: user.organizationId },
          include: {
            lines: { include: { hqAccount: { select: { code: true } } } },
          },
        });
        if (origJe && origJe.lines.length >= 2) {
          const rev = await this.postHqBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            actorUserId: user.id,
            sourceType: 'HQ_REVERSAL',
            sourceId: existing.id,
            reversedEntryId: origJe.id,
            description: `Void Reversal of HQ Expense: ${existing.title} (${cleanReason})`,
            lines: origJe.lines.map((l) => ({
              accountCode: l.hqAccount.code,
              debitPoisha: l.creditPoisha,
              creditPoisha: l.debitPoisha,
              description: `HQ expense void reversal`,
            })),
          });
          voidJournalEntryId = rev.id;
        }
      }

      return tx.hqExpense.update({
        where: { id: existing.id },
        data: {
          voidedAt: new Date(),
          voidedById: user.id,
          voidReason: cleanReason,
          voidJournalEntryId,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'MOTHER_HQ_EXPENSE_VOIDED',
      entityType: 'HqExpense',
      entityId: existing.id,
      after: { voidReason: cleanReason, voidJournalEntryId: updated.voidJournalEntryId },
    });

    return updated;
  }

  async postHqCapitalEntry(user: AuthenticatedUser, dto: PostHqCapitalDto) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const dir = dto.direction.trim().toUpperCase();
    if (dir !== 'DEPOSIT' && dir !== 'DRAWING') {
      throw new BadRequestException('direction must be DEPOSIT or DRAWING.');
    }
    const cashAcct = ['1000', '1010', '1020'].includes(dto.accountCode || '')
      ? dto.accountCode!
      : '1010';
    const desc =
      dto.description?.trim() ||
      (dir === 'DEPOSIT'
        ? 'Mother HQ Owner Capital Funding'
        : 'Mother HQ Owner Drawing');

    const je = await this.prisma.client.$transaction((tx) =>
      this.postHqBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        actorUserId: user.id,
        entryDate: dto.entryDate ? new Date(dto.entryDate) : new Date(),
        sourceType: 'HQ_CAPITAL',
        description: desc,
        lines:
          dir === 'DEPOSIT'
            ? [
                { accountCode: cashAcct, debitPoisha: amountPoisha, creditPoisha: 0n, description: desc },
                { accountCode: '3000', debitPoisha: 0n, creditPoisha: amountPoisha, description: desc },
              ]
            : [
                { accountCode: '3000', debitPoisha: amountPoisha, creditPoisha: 0n, description: desc },
                { accountCode: cashAcct, debitPoisha: 0n, creditPoisha: amountPoisha, description: desc },
              ],
      }),
    );

    await this.audit.log({
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: 'MOTHER_HQ_CAPITAL_POSTED',
      entityType: 'HqJournalEntry',
      entityId: je.id,
      after: { direction: dir, accountCode: cashAcct, amountPoisha },
    });

    return je;
  }

  async getHqLedgerSummary(organizationId: string) {
    await this.prisma.client.$transaction((tx) =>
      this.ensureHqAccountsInTx(tx, organizationId),
    );

    const [accounts, lineSums, recentEntries] = await Promise.all([
      this.prisma.client.hqAccount.findMany({
        where: { organizationId, isActive: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.client.hqJournalLine.groupBy({
        by: ['hqAccountId'],
        where: { organizationId },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      this.prisma.client.hqJournalEntry.findMany({
        where: { organizationId },
        include: {
          lines: {
            include: { hqAccount: { select: { code: true, name: true } } },
          },
          createdBy: { select: { fullName: true } },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        take: 25,
      }),
    ]);

    const sumMap = new Map(
      lineSums.map((s) => [
        s.hqAccountId,
        {
          debitPoisha: s._sum.debitPoisha ?? 0n,
          creditPoisha: s._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    let totalDebitPoisha = 0n;
    let totalCreditPoisha = 0n;
    let hqCashBankMfsPoisha = 0n;

    const rows = accounts.map((a) => {
      const sums = sumMap.get(a.id) ?? { debitPoisha: 0n, creditPoisha: 0n };
      totalDebitPoisha += sums.debitPoisha;
      totalCreditPoisha += sums.creditPoisha;
      const isDebitNormal = a.type === 'ASSET' || a.type === 'EXPENSE';
      const netBalancePoisha = isDebitNormal
        ? sums.debitPoisha - sums.creditPoisha
        : sums.creditPoisha - sums.debitPoisha;

      if (a.type === 'ASSET') {
        hqCashBankMfsPoisha += netBalancePoisha;
      }

      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        subType: a.subType,
        debitPoisha: sums.debitPoisha,
        creditPoisha: sums.creditPoisha,
        netBalancePoisha,
      };
    });

    return {
      isBalanced: totalDebitPoisha === totalCreditPoisha,
      totalDebitPoisha,
      totalCreditPoisha,
      hqCashBankMfsPoisha,
      accounts: rows,
      recentEntries,
    };
  }

  async getOverview(
    user: AuthenticatedUser,
    filter?: { period?: string; from?: string; to?: string },
  ) {
    const orgId = user.organizationId;
    const resolvedPeriod = resolveOverviewPeriod(
      filter?.period,
      filter?.from,
      filter?.to,
    );
    const hasRange = Boolean(resolvedPeriod.startDate || resolvedPeriod.endDate);
    const rangeFilter: { gte?: Date; lt?: Date } = {};
    if (resolvedPeriod.startDate) rangeFilter.gte = resolvedPeriod.startDate;
    if (resolvedPeriod.endDate) rangeFilter.lt = resolvedPeriod.endDate;

    const [
      businesses,
      activeUsersCount,
      masterFraudCount,
      accounts,
      bsLineSums,
      pnlLineSums,
      recentAudits,
      allOrders,
      hqExpenseAgg,
      fixedAssetSums,
      capexAllocationSums,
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
          where: {
            organizationId: orgId,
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
                organizationId: orgId,
                journalEntry: { entryDate: rangeFilter },
              },
              _sum: { debitPoisha: true, creditPoisha: true },
            })
          : Promise.resolve(null),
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
          where: {
            organizationId: orgId,
            ...(hasRange ? { createdAt: rangeFilter } : {}),
          },
          select: { businessId: true, status: true, isOfflineSale: true },
        }),
        this.prisma.client.hqExpense.aggregate({
          where: {
            organizationId: orgId,
            voidedAt: null,
            ...(hasRange ? { expenseDate: rangeFilter } : {}),
          },
          _sum: { amountPoisha: true },
        }),
        this.prisma.client.fixedAsset.groupBy({
          by: ['businessId'],
          where: { organizationId: orgId, isDisposed: false },
          _sum: { purchaseCostPoisha: true },
        }),
        this.prisma.client.capexRecoveryAllocation.groupBy({
          by: ['businessId'],
          where: { organizationId: orgId },
          _sum: { allocatedPoisha: true },
        }),
      ]);

    const investedByBiz = new Map(
      fixedAssetSums.map((r) => [r.businessId, r._sum.purchaseCostPoisha ?? 0n]),
    );
    const recoveredByBiz = new Map(
      capexAllocationSums.map((r) => [r.businessId, r._sum.allocatedPoisha ?? 0n]),
    );

    const bsSumByAccountId = new Map(
      bsLineSums.map((r) => [
        r.accountId,
        {
          debit: r._sum.debitPoisha ?? 0n,
          credit: r._sum.creditPoisha ?? 0n,
        },
      ]),
    );
    const pnlSumByAccountId = pnlLineSums
      ? new Map(
          pnlLineSums.map((r) => [
            r.accountId,
            {
              debit: r._sum.debitPoisha ?? 0n,
              credit: r._sum.creditPoisha ?? 0n,
            },
          ]),
        )
      : bsSumByAccountId;

    const perBizMetrics = new Map<
      string,
      {
        revenuePoisha: bigint;
        cogsPoisha: bigint;
        expensePoisha: bigint;
        depreciationPoisha: bigint;
        operatingExpensePoisha: bigint;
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
        depreciationPoisha: 0n,
        operatingExpensePoisha: 0n,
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

      if (acct.type === 'REVENUE' || acct.type === 'COGS' || acct.type === 'EXPENSE') {
        const sums = pnlSumByAccountId.get(acct.id);
        if (!sums) continue;
        if (acct.type === 'REVENUE') {
          m.revenuePoisha += sums.credit - sums.debit;
        } else if (acct.type === 'COGS') {
          m.cogsPoisha += sums.debit - sums.credit;
        } else {
          const net = sums.debit - sums.credit;
          m.expensePoisha += net;
          if (acct.code === '6600') m.depreciationPoisha += net;
          else m.operatingExpensePoisha += net;
        }
        continue;
      }

      const sums = bsSumByAccountId.get(acct.id);
      if (!sums) continue;
      if (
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
    let totalOperatingProfitPoisha = 0n;
    let totalFixedInvestmentPoisha = 0n;
    let totalRecoveredCapexPoisha = 0n;
    let totalCashBankMfsPoisha = 0n;
    let totalCourierReceivablePoisha = 0n;
    let totalB2bReceivablePoisha = 0n;
    let totalInventoryAssetPoisha = 0n;
    let totalPayablePoisha = 0n;

    const businessSummaries = businesses.map((b) => {
      const m = perBizMetrics.get(b.id)!;
      const operatingProfitPoisha =
        m.revenuePoisha - m.cogsPoisha - m.operatingExpensePoisha;
      const netProfitPoisha = m.revenuePoisha - m.cogsPoisha - m.expensePoisha;
      const profitMarginPct =
        m.revenuePoisha > 0n
          ? Number((operatingProfitPoisha * 10000n) / m.revenuePoisha) / 100
          : 0;

      const totalInvestedPoisha = investedByBiz.get(b.id) ?? 0n;
      const totalRecoveredPoisha = recoveredByBiz.get(b.id) ?? 0n;
      const paybackPct =
        totalInvestedPoisha > 0n
          ? Math.min(
              100,
              Math.round(
                Number((totalRecoveredPoisha * 1000n) / totalInvestedPoisha),
              ) / 10,
            )
          : 0;

      totalRevenuePoisha += m.revenuePoisha;
      totalCogsPoisha += m.cogsPoisha;
      totalExpensePoisha += m.expensePoisha;
      totalOperatingProfitPoisha += operatingProfitPoisha;
      totalFixedInvestmentPoisha += totalInvestedPoisha;
      totalRecoveredCapexPoisha += totalRecoveredPoisha;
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
          operatingProfitPoisha,
          netProfitPoisha,
          profitMarginPct,
          totalInvestedPoisha,
          totalRecoveredPoisha,
          paybackPct,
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
      period: {
        key: resolvedPeriod.periodKey,
        from: resolvedPeriod.startDate?.toISOString() ?? null,
        to: resolvedPeriod.endDate?.toISOString() ?? null,
      },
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
        totalOperatingProfitPoisha,
        totalFixedInvestmentPoisha,
        totalRecoveredCapexPoisha,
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

  /**
   * Mother BI Analytics: Monthly Revenue vs Costs & Net Profit series,
   * Business Comparison Leaderboard, and Consolidated Expense Breakdown.
   */
  async getAnalytics(user: AuthenticatedUser, months = 6) {
    const orgId = user.organizationId;
    const safeMonths = Math.min(24, Math.max(1, Math.round(months || 6)));

    // Build month buckets in Asia/Dhaka (UTC+6)
    const offsetMs = 6 * 60 * 60 * 1000;
    const nowDhaka = new Date(Date.now() + offsetMs);
    const currentYear = nowDhaka.getUTCFullYear();
    const currentMonth = nowDhaka.getUTCMonth();

    const monthKeys: Array<{ key: string; label: string }> = [];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let i = safeMonths - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(currentYear, currentMonth - i, 1));
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const label = `${monthNames[m]} '${String(y).slice(-2)}`;
      monthKeys.push({ key, label });
    }

    const startDate = new Date(Date.UTC(currentYear, currentMonth - (safeMonths - 1), 1) - offsetMs);

    const [
      businesses,
      journalLines,
      hqExpenses,
      bizExpenses,
      orders,
      overview,
    ] = await Promise.all([
      this.prisma.client.business.findMany({
        where: { organizationId: orgId },
        select: { id: true, name: true, invoicePrefix: true, templateKey: true, isActive: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.client.journalLine.findMany({
        where: {
          organizationId: orgId,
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
      this.prisma.client.hqExpense.findMany({
        where: { organizationId: orgId, expenseDate: { gte: startDate } },
        select: { expenseDate: true, category: true, amountPoisha: true },
      }),
      this.prisma.client.expense.findMany({
        where: { organizationId: orgId, expenseDate: { gte: startDate } },
        select: { category: true, amountPoisha: true },
      }),
      this.prisma.client.order.findMany({
        where: { organizationId: orgId },
        select: { businessId: true, status: true, isOfflineSale: true, createdAt: true },
      }),
      this.getOverview(user),
    ]);

    const toDhakaMonthKey = (dt: Date) => {
      const shifted = new Date(dt.getTime() + offsetMs);
      return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
    };

    const bucketMap = new Map(
      monthKeys.map((mk) => [
        mk.key,
        {
          monthKey: mk.key,
          label: mk.label,
          revenuePoisha: 0n,
          cogsPoisha: 0n,
          expensePoisha: 0n,
          hqExpensePoisha: 0n,
          netProfitPoisha: 0n,
          ordersCount: 0,
          deliveredCount: 0,
          returnedCount: 0,
        },
      ]),
    );

    for (const jl of journalLines) {
      const key = toDhakaMonthKey(jl.journalEntry.entryDate);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (jl.account.type === 'REVENUE') {
        bucket.revenuePoisha += jl.creditPoisha - jl.debitPoisha;
      } else if (jl.account.type === 'COGS') {
        bucket.cogsPoisha += jl.debitPoisha - jl.creditPoisha;
      } else if (jl.account.type === 'EXPENSE') {
        bucket.expensePoisha += jl.debitPoisha - jl.creditPoisha;
      }
    }

    for (const hq of hqExpenses) {
      const key = toDhakaMonthKey(hq.expenseDate);
      const bucket = bucketMap.get(key);
      if (bucket) {
        bucket.hqExpensePoisha += hq.amountPoisha;
      }
    }

    for (const ord of orders) {
      if (ord.createdAt < startDate) continue;
      const key = toDhakaMonthKey(ord.createdAt);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      bucket.ordersCount += 1;
      if (ord.status === 'DELIVERED' || ord.status === 'PARTIAL_DELIVERED') {
        bucket.deliveredCount += 1;
      } else if (ord.status === 'RETURNED') {
        bucket.returnedCount += 1;
      }
    }

    const monthlySeries = monthKeys.map((mk) => {
      const b = bucketMap.get(mk.key)!;
      b.netProfitPoisha =
        b.revenuePoisha - b.cogsPoisha - b.expensePoisha - b.hqExpensePoisha;
      return b;
    });

    // Business comparison combining financials & operational funnel rates
    const orderStatsByBiz = new Map<
      string,
      { online: number; delivered: number; returned: number; pos: number }
    >();
    for (const b of businesses) {
      orderStatsByBiz.set(b.id, { online: 0, delivered: 0, returned: 0, pos: 0 });
    }
    for (const o of orders) {
      const st = orderStatsByBiz.get(o.businessId);
      if (!st) continue;
      if (o.isOfflineSale) {
        if (o.status !== 'CANCELLED') st.pos += 1;
      } else {
        st.online += 1;
        if (o.status === 'DELIVERED' || o.status === 'PARTIAL_DELIVERED') st.delivered += 1;
        else if (o.status === 'RETURNED') st.returned += 1;
      }
    }

    const businessComparison = overview.businesses.map((b) => {
      const st = orderStatsByBiz.get(b.id) ?? {
        online: 0,
        delivered: 0,
        returned: 0,
        pos: 0,
      };
      const shipped = st.delivered + st.returned;
      const deliveryRatePct =
        shipped > 0 ? Math.round((st.delivered / shipped) * 1000) / 10 : 0;
      const returnRatePct =
        shipped > 0 ? Math.round((st.returned / shipped) * 1000) / 10 : 0;
      return {
        ...b,
        orderStats: {
          ...st,
          deliveryRatePct,
          returnRatePct,
        },
      };
    });

    // Expense breakdown by category
    const categoryTotals = new Map<string, bigint>();
    for (const ex of bizExpenses) {
      categoryTotals.set(
        ex.category,
        (categoryTotals.get(ex.category) ?? 0n) + ex.amountPoisha,
      );
    }
    for (const hq of hqExpenses) {
      const key = `HQ_${hq.category}`;
      categoryTotals.set(key, (categoryTotals.get(key) ?? 0n) + hq.amountPoisha);
    }

    const expenseByCategory = [...categoryTotals.entries()]
      .map(([category, amountPoisha]) => ({ category, amountPoisha }))
      .sort((a, b) => Number(b.amountPoisha - a.amountPoisha));

    return {
      months: safeMonths,
      monthlySeries,
      businessComparison,
      expenseByCategory,
    };
  }

  /**
   * Global Command Palette search across Businesses, Orders, Product SKUs & Master Fraud List.
   */
  async searchGlobal(user: AuthenticatedUser, rawQuery: string) {
    const q = (rawQuery || '').trim();
    if (q.length < 2) {
      return { businesses: [], orders: [], variants: [], fraudEntries: [] };
    }

    const orgId = user.organizationId;
    const [businesses, orders, variants, fraudEntries] = await Promise.all([
      this.prisma.client.business.findMany({
        where: {
          organizationId: orgId,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { invoicePrefix: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, invoicePrefix: true, templateKey: true },
        take: 6,
      }),
      this.prisma.client.order.findMany({
        where: {
          organizationId: orgId,
          OR: [
            { orderNumber: { contains: q, mode: 'insensitive' } },
            { customerName: { contains: q, mode: 'insensitive' } },
            { customerPhone: { contains: q } },
            { normalizedPhone: { contains: q } },
          ],
        },
        select: {
          id: true,
          businessId: true,
          orderNumber: true,
          customerName: true,
          normalizedPhone: true,
          status: true,
          totalPoisha: true,
          business: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      this.prisma.client.productVariant.findMany({
        where: {
          organizationId: orgId,
          isActive: true,
          OR: [
            { sku: { contains: q, mode: 'insensitive' } },
            { barcode: { contains: q, mode: 'insensitive' } },
            { product: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          businessId: true,
          sku: true,
          variantName: true,
          product: { select: { name: true } },
          business: { select: { name: true } },
        },
        take: 6,
      }),
      this.prisma.client.fraudBlacklistEntry.findMany({
        where: {
          organizationId: orgId,
          isActive: true,
          OR: [
            { normalizedPhone: { contains: q } },
            { customerName: { contains: q, mode: 'insensitive' } },
            { reason: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          normalizedPhone: true,
          customerName: true,
          severity: true,
          reason: true,
        },
        take: 6,
      }),
    ]);

    return {
      businesses: businesses.map((b) => ({
        id: b.id,
        title: b.name,
        subtitle: `${b.invoicePrefix} · ${b.templateKey.replace(/_/g, ' ')}`,
        href: `/b/${b.id}`,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        title: `${o.orderNumber} — ${o.customerName}`,
        subtitle: `${o.business.name} · ${o.normalizedPhone} · ${o.status}`,
        href: `/b/${o.businessId}/orders?search=${encodeURIComponent(o.orderNumber)}`,
      })),
      variants: variants.map((v) => ({
        id: v.id,
        title: `${v.product.name} (${v.sku})`,
        subtitle: `${v.business.name} · ${v.variantName}`,
        href: `/b/${v.businessId}/catalog`,
      })),
      fraudEntries: fraudEntries.map((f) => ({
        id: f.id,
        title: `${f.normalizedPhone}${f.customerName ? ` (${f.customerName})` : ''}`,
        subtitle: `${f.severity} · ${f.reason}`,
        href: `/mother/fraud`,
      })),
    };
  }

  /**
   * Mother-level Smart Insights: Group Health Score, Top Brand, Attention Brand,
   * Cross-Business Recommendations & Holding Onboarding Checklist.
   */
  async getMotherInsights(user: AuthenticatedUser) {
    const overview = await this.getOverview(user);
    const bizList = overview.businesses;
    const completedOrders =
      overview.orderFunnel.deliveredOrders + overview.orderFunnel.returnedOrders;
    const fulfillmentScore =
      completedOrders > 0
        ? Math.min(
            100,
            Math.max(
              0,
              Math.round(
                (overview.orderFunnel.deliveredOrders / completedOrders) * 100,
              ),
            ),
          )
        : 85;

    let marginScore = 80;
    if (overview.consolidated.totalRevenuePoisha > 0n) {
      marginScore = Math.min(
        100,
        Math.max(
          20,
          Math.round(55 + overview.consolidated.totalProfitMarginPct * 2.25),
        ),
      );
    }

    const codTrapRatio =
      overview.consolidated.totalRevenuePoisha > 0n
        ? Number(overview.consolidated.totalCourierReceivablePoisha) /
          Number(overview.consolidated.totalRevenuePoisha)
        : 0;
    const liquidityScore = Math.min(
      100,
      Math.max(30, Math.round(100 - codTrapRatio * 80)),
    );

    const groupScore = Math.round(
      fulfillmentScore * 0.35 + marginScore * 0.4 + liquidityScore * 0.25,
    );
    const groupGrade =
      groupScore >= 85
        ? 'A'
        : groupScore >= 70
          ? 'B'
          : groupScore >= 50
            ? 'C'
            : 'D';

    const sortedByProfit = [...bizList].sort((a, b) =>
      Number(b.financials.netProfitPoisha - a.financials.netProfitPoisha),
    );
    const topPerformer = sortedByProfit[0]
      ? {
          id: sortedByProfit[0].id,
          name: sortedByProfit[0].name,
          revenuePoisha: sortedByProfit[0].financials.revenuePoisha,
          netProfitPoisha: sortedByProfit[0].financials.netProfitPoisha,
          marginPct: sortedByProfit[0].financials.profitMarginPct,
        }
      : null;

    const attentionCandidate = [...bizList]
      .filter((b) => b.financials.netProfitPoisha < 0n || b.financials.profitMarginPct < 5)
      .sort((a, b) => a.financials.profitMarginPct - b.financials.profitMarginPct)[0];

    const needsAttention = attentionCandidate
      ? {
          id: attentionCandidate.id,
          name: attentionCandidate.name,
          revenuePoisha: attentionCandidate.financials.revenuePoisha,
          netProfitPoisha: attentionCandidate.financials.netProfitPoisha,
          marginPct: attentionCandidate.financials.profitMarginPct,
        }
      : null;

    const recommendations: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info' | 'positive';
      category: string;
      title: string;
      description: string;
      metric?: string;
      actionLabel: string;
      href: string;
    }> = [];

    if (bizList.length === 0) {
      recommendations.push({
        id: 'create-first-biz',
        severity: 'info',
        category: 'SETUP',
        title: 'Launch Your First Business Workspace',
        description:
          'Start with Khamari Agro, Axvoro BD, Cutnex, Asfa Food, or any custom template with isolated ledger & inventory.',
        metric: '0 brands',
        actionLabel: 'Create Business',
        href: '/mother/businesses/new',
      });
    }

    if (needsAttention) {
      recommendations.push({
        id: 'attention-brand',
        severity:
          needsAttention.netProfitPoisha < 0n ? 'critical' : 'warning',
        category: 'MARGIN',
        title: `${needsAttention.name} Needs Margin Review`,
        description: `Operating at ${needsAttention.marginPct}% net margin. Audit ad CPA, return rate, and SKU landed cost.`,
        metric: `${needsAttention.marginPct}%`,
        actionLabel: 'Open Profitability',
        href: `/b/${needsAttention.id}/profitability`,
      });
    }

    if (overview.consolidated.totalCourierReceivablePoisha > 0n) {
      recommendations.push({
        id: 'cod-receivable',
        severity: 'warning',
        category: 'CASHFLOW',
        title: 'Cash Trapped in Courier COD Clearing',
        description:
          'Reconcile Steadfast/Pathao/RedX settlement CSV batches across active businesses to move COD into Bank/MFS.',
        metric: 'COD Pending',
        actionLabel: 'Inspect Holding Cash',
        href: topPerformer ? `/b/${topPerformer.id}/couriers` : '/mother',
      });
    }

    if (overview.counts.masterFraudEntries === 0 && bizList.length > 0) {
      recommendations.push({
        id: 'fraud-shield',
        severity: 'info',
        category: 'RISK',
        title: 'Initialize Master Fraud Shield',
        description:
          'Add known serial-returner phone numbers to protect all businesses from fake COD bookings.',
        metric: '0 blocked',
        actionLabel: 'Manage Blacklist',
        href: '/mother/fraud',
      });
    }

    if (
      topPerformer &&
      topPerformer.netProfitPoisha > 0n &&
      recommendations.length < 3
    ) {
      recommendations.push({
        id: 'top-brand',
        severity: 'positive',
        category: 'GROWTH',
        title: `${topPerformer.name} Leads Group Profitability`,
        description: `Delivering ${topPerformer.marginPct}% net margin — benchmark its ad CPA & fulfillment workflow across sister brands.`,
        metric: `${topPerformer.marginPct}%`,
        actionLabel: 'Open Workspace',
        href: `/b/${topPerformer.id}`,
      });
    }

    const steps = [
      {
        key: 'business',
        title: 'Provision your first Business Workspace',
        description: 'Each brand gets its own Chart of Accounts, warehouse & SKUs.',
        done: overview.counts.businesses > 0,
        href: '/mother/businesses/new',
      },
      {
        key: 'team',
        title: 'Invite or verify Staff Accounts & RBAC',
        description: 'Assign moderators, warehouse packers, or finance managers.',
        done: overview.counts.activeUsers > 1,
        href: '/mother/users',
      },
      {
        key: 'orders',
        title: 'Process orders across a Business Workspace',
        description: 'Run website webhook sync, manual WhatsApp order, or Quick POS.',
        done:
          overview.orderFunnel.rawOrders +
            overview.orderFunnel.offlinePosSales >
          0,
        href: bizList[0] ? `/b/${bizList[0].id}/orders` : '/mother/businesses/new',
      },
      {
        key: 'fraud',
        title: 'Configure Master Fraud Blacklist or BDCourier',
        description: 'Cross-business protection against fake COD customers.',
        done: overview.counts.masterFraudEntries > 0,
        href: '/mother/fraud',
      },
    ];
    const completedCount = steps.filter((s) => s.done).length;

    return {
      health: {
        score: groupScore,
        grade: groupGrade,
        breakdown: {
          fulfillment: fulfillmentScore,
          profitability: marginScore,
          liquidity: liquidityScore,
        },
      },
      topPerformer,
      needsAttention,
      recommendations: recommendations.slice(0, 5),
      onboarding: {
        completedCount,
        totalCount: steps.length,
        progressPct: Math.round((completedCount / steps.length) * 100),
        steps,
      },
    };
  }
}
