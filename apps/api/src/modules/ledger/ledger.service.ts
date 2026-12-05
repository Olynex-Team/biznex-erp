import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountType,
  FiscalPeriodStatus,
  JournalSourceType,
  Prisma,
} from '@biznex/database';
import {
  assertBalancedJournalLines,
  BalancedJournalLineInput,
  bdtToPoisha,
  DEFAULT_BD_CHART_OF_ACCOUNTS,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import {
  CashBoxActionDto,
  CreateAccountDto,
  CreateBankReconciliationDto,
  PostJournalEntryDto,
  UpdateAccountDto,
} from './ledger.dto';

@Injectable()
export class LedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listAccountsWithBalances(
    organizationId: string,
    businessId: string,
  ) {
    const [accounts, aggregates] = await Promise.all([
      this.prisma.client.account.findMany({
        where: { organizationId, businessId, isActive: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: { organizationId, businessId },
        _sum: {
          debitPoisha: true,
          creditPoisha: true,
        },
      }),
    ]);

    const sumMap = new Map(
      aggregates.map((row) => [
        row.accountId,
        {
          debitPoisha: row._sum.debitPoisha ?? 0n,
          creditPoisha: row._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    return accounts.map((acct) => {
      const sums = sumMap.get(acct.id) ?? {
        debitPoisha: 0n,
        creditPoisha: 0n,
      };
      const isDebitNormal =
        acct.type === 'ASSET' || acct.type === 'COGS' || acct.type === 'EXPENSE';
      const netBalancePoisha = isDebitNormal
        ? sums.debitPoisha - sums.creditPoisha
        : sums.creditPoisha - sums.debitPoisha;

      return {
        ...acct,
        totalDebitPoisha: sums.debitPoisha,
        totalCreditPoisha: sums.creditPoisha,
        netBalancePoisha,
      };
    });
  }

  async listEntries(
    organizationId: string,
    businessId: string,
    page = 1,
    limit = 20,
  ) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));

    const [items, total] = await Promise.all([
      this.prisma.client.journalEntry.findMany({
        where: { organizationId, businessId },
        include: {
          lines: {
            include: {
              account: { select: { code: true, name: true, type: true } },
            },
          },
          createdBy: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.client.journalEntry.count({
        where: { organizationId, businessId },
      }),
    ]);

    return { items, total, page: safePage, limit: safeLimit };
  }

  private getDhakaPeriodMonth(date: Date): string {
    const dhaka = new Date(date.getTime() + 6 * 60 * 60 * 1000);
    return dhaka.toISOString().slice(0, 7);
  }

  /**
   * Core atomic Double-Entry Journal Posting Engine inside a caller-owned Prisma transaction.
   * Enforces: (1) Debit === Credit, (2) Open Fiscal Period lock, (3) Auto-seeded standard CoA accounts.
   */
  async postBalancedEntryInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      businessId: string;
      actorUserId?: string;
      description: string;
      sourceType: JournalSourceType;
      sourceId?: string;
      entryDate?: Date;
      lines: BalancedJournalLineInput[];
    },
  ) {
    const { totalDebitPoisha, totalCreditPoisha } = assertBalancedJournalLines(
      params.lines,
    );

    const entryDate = params.entryDate ?? new Date();
    const periodMonth = this.getDhakaPeriodMonth(entryDate);

    const closedPeriod = await tx.fiscalPeriod.findUnique({
      where: {
        businessId_periodMonth: {
          businessId: params.businessId,
          periodMonth,
        },
      },
      select: { status: true },
    });
    if (closedPeriod?.status === FiscalPeriodStatus.CLOSED) {
      throw new BadRequestException(
        `Fiscal period ${periodMonth} is CLOSED. Reopen the period or post to an open month.`,
      );
    }

    const business = await tx.business.findFirst({
      where: { id: params.businessId, organizationId: params.organizationId },
      select: { id: true, invoicePrefix: true },
    });
    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }

    const accountCodes = [...new Set(params.lines.map((l) => l.accountCode))];
    let accounts = await tx.account.findMany({
      where: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        code: { in: accountCodes },
        isActive: true,
      },
    });
    let codeMap = new Map(accounts.map((a) => [a.code, a]));

    // Auto-ensure newly introduced standard system CoA accounts (e.g. 1240, 1130, 4015, 4050, 6290)
    const missingCodes = accountCodes.filter((c) => !codeMap.has(c));
    if (missingCodes.length > 0) {
      const seedable = DEFAULT_BD_CHART_OF_ACCOUNTS.filter((a) =>
        missingCodes.includes(a.code),
      );
      if (seedable.length > 0) {
        await tx.account.createMany({
          data: seedable.map((acct) => ({
            organizationId: params.organizationId,
            businessId: params.businessId,
            code: acct.code,
            name: acct.name,
            type: acct.type as AccountType,
            subType: acct.subType,
            isSystem: acct.isSystem,
          })),
          skipDuplicates: true,
        });
        accounts = await tx.account.findMany({
          where: {
            organizationId: params.organizationId,
            businessId: params.businessId,
            code: { in: accountCodes },
            isActive: true,
          },
        });
        codeMap = new Map(accounts.map((a) => [a.code, a]));
      }
    }

    for (const code of accountCodes) {
      if (!codeMap.has(code)) {
        throw new BadRequestException(
          `Account code "${code}" does not exist in this business Chart of Accounts.`,
        );
      }
    }

    const stamp = entryDate.toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    const entryNumber = `JE-${business.invoicePrefix}-${stamp}-${suffix}`;

    return tx.journalEntry.create({
      data: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        entryNumber,
        entryDate,
        sourceType: params.sourceType,
        sourceId: params.sourceId ?? null,
        description: params.description,
        totalDebitPoisha,
        totalCreditPoisha,
        createdById: params.actorUserId ?? null,
        lines: {
          create: params.lines.map((line) => ({
            organizationId: params.organizationId,
            businessId: params.businessId,
            accountId: codeMap.get(line.accountCode)!.id,
            debitPoisha: line.debitPoisha,
            creditPoisha: line.creditPoisha,
            memo: line.description ?? null,
          })),
        },
      },
      include: {
        lines: {
          include: {
            account: { select: { code: true, name: true, type: true } },
          },
        },
      },
    });
  }

  /**
   * Core atomic Double-Entry Journal Posting Engine.
   * Reused both by manual Accountant vouchers and automatic Phase 1/2/3 domain events.
   */
  async postBalancedEntry(params: {
    organizationId: string;
    businessId: string;
    actorUserId?: string;
    description: string;
    sourceType: JournalSourceType;
    sourceId?: string;
    entryDate?: Date;
    lines: BalancedJournalLineInput[];
  }) {
    const created = await this.prisma.client.$transaction((tx) =>
      this.postBalancedEntryInTx(tx, params),
    );

    await this.audit.log({
      organizationId: params.organizationId,
      businessId: params.businessId,
      actorUserId: params.actorUserId ?? null,
      action: 'JOURNAL_ENTRY_POSTED',
      entityType: 'JournalEntry',
      entityId: created.id,
      after: {
        entryNumber: created.entryNumber,
        sourceType: created.sourceType,
        totalDebitPoisha: created.totalDebitPoisha,
        totalCreditPoisha: created.totalCreditPoisha,
      },
    });

    return created;
  }

  async postFromDto(
    user: AuthenticatedUser,
    businessId: string,
    dto: PostJournalEntryDto,
  ) {
    try {
      return await this.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        description: dto.description.trim(),
        sourceType: (dto.sourceType as JournalSourceType) || JournalSourceType.MANUAL,
        sourceId: dto.sourceId,
        entryDate: dto.entryDate ? new Date(dto.entryDate) : new Date(),
        lines: dto.lines.map((l) => ({
          accountCode: l.accountCode.trim(),
          debitPoisha: BigInt(l.debitPoisha),
          creditPoisha: BigInt(l.creditPoisha),
          description: l.memo,
        })),
      });
    } catch (err) {
      if (err instanceof Error && !(err instanceof NotFoundException)) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }

  async getTrialBalance(organizationId: string, businessId: string) {
    const accounts = await this.listAccountsWithBalances(
      organizationId,
      businessId,
    );
    let totalDebitPoisha = 0n;
    let totalCreditPoisha = 0n;

    for (const acct of accounts) {
      totalDebitPoisha += acct.totalDebitPoisha;
      totalCreditPoisha += acct.totalCreditPoisha;
    }

    return {
      businessId,
      isBalanced: totalDebitPoisha === totalCreditPoisha,
      totalDebitPoisha,
      totalCreditPoisha,
      accounts,
    };
  }

  // ==========================================================================
  // PHASE 3: CHART OF ACCOUNTS EDITOR & IMMUTABLE REVERSAL VOUCHERS
  // ==========================================================================

  async createAccount(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateAccountDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.client.account.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) {
      throw new ConflictException(`Account code "${code}" already exists in this business.`);
    }

    const created = await this.prisma.client.account.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        code,
        name: dto.name.trim(),
        type: dto.type as AccountType,
        subType: dto.subType?.trim().toUpperCase() || 'CUSTOM',
        isSystem: false,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'COA_ACCOUNT_CREATED',
      entityType: 'Account',
      entityId: created.id,
      after: { code: created.code, name: created.name, type: created.type },
    });

    return created;
  }

  async updateAccount(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    dto: UpdateAccountDto,
  ) {
    const acct = await this.prisma.client.account.findFirst({
      where: { id: accountId, organizationId: user.organizationId, businessId },
    });
    if (!acct) throw new NotFoundException('Account not found.');
    if (acct.isSystem && dto.isActive === false) {
      throw new BadRequestException('System Chart of Accounts entries cannot be deactivated.');
    }

    return this.prisma.client.account.update({
      where: { id: acct.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  /**
   * Immutable Double-Entry Reversal: creates a mirror voucher swapping Debit <-> Credit.
   */
  async reverseEntry(
    user: AuthenticatedUser,
    businessId: string,
    entryId: string,
  ) {
    const original = await this.prisma.client.journalEntry.findFirst({
      where: { id: entryId, organizationId: user.organizationId, businessId },
      include: {
        lines: { include: { account: { select: { code: true } } } },
      },
    });
    if (!original) throw new NotFoundException('Journal entry not found.');

    const alreadyReversed = await this.prisma.client.journalEntry.findFirst({
      where: { businessId, reversedEntryId: original.id },
      select: { entryNumber: true },
    });
    if (alreadyReversed) {
      throw new ConflictException(
        `Entry ${original.entryNumber} was already reversed by ${alreadyReversed.entryNumber}.`,
      );
    }

    const reversal = await this.postBalancedEntry({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      sourceType: JournalSourceType.REVERSAL,
      sourceId: original.id,
      description: `Reversal of ${original.entryNumber}: ${original.description}`,
      lines: original.lines.map((l) => ({
        accountCode: l.account.code,
        debitPoisha: l.creditPoisha,
        creditPoisha: l.debitPoisha,
        description: `Reversal — ${l.memo || original.entryNumber}`,
      })),
    });

    await this.prisma.client.journalEntry.update({
      where: { id: reversal.id },
      data: { reversedEntryId: original.id },
    });

    return reversal;
  }

  // ==========================================================================
  // PHASE 3: FULL CFO FINANCIAL STATEMENTS (P&L, BALANCE SHEET, CASH FLOW)
  // ==========================================================================

  private buildDateFilter(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    const filter: Prisma.DateTimeFilter = {};
    if (from) filter.gte = new Date(from);
    if (to) {
      const end = new Date(to);
      if (to.length === 10) end.setUTCHours(23, 59, 59, 999);
      filter.lte = end;
    }
    return Object.keys(filter).length > 0 ? filter : undefined;
  }

  async getProfitAndLossStatement(
    organizationId: string,
    businessId: string,
    from?: string,
    to?: string,
  ) {
    const dateFilter = this.buildDateFilter(from, to);

    const [accounts, lines] = await Promise.all([
      this.prisma.client.account.findMany({
        where: {
          organizationId,
          businessId,
          type: { in: [AccountType.REVENUE, AccountType.COGS, AccountType.EXPENSE] },
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: {
          organizationId,
          businessId,
          ...(dateFilter ? { journalEntry: { entryDate: dateFilter } } : {}),
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
    ]);

    const sumMap = new Map(
      lines.map((l) => [
        l.accountId,
        { debit: l._sum.debitPoisha ?? 0n, credit: l._sum.creditPoisha ?? 0n },
      ]),
    );

    const revenueLines: Array<{ code: string; name: string; subType: string; amountPoisha: bigint }> = [];
    const cogsLines: Array<{ code: string; name: string; subType: string; amountPoisha: bigint }> = [];
    const expenseLines: Array<{ code: string; name: string; subType: string; amountPoisha: bigint }> = [];

    let totalRevenuePoisha = 0n;
    let totalCogsPoisha = 0n;
    let totalExpensePoisha = 0n;

    for (const a of accounts) {
      const s = sumMap.get(a.id) ?? { debit: 0n, credit: 0n };
      if (a.type === AccountType.REVENUE) {
        const amt = s.credit - s.debit;
        totalRevenuePoisha += amt;
        revenueLines.push({ code: a.code, name: a.name, subType: a.subType, amountPoisha: amt });
      } else if (a.type === AccountType.COGS) {
        const amt = s.debit - s.credit;
        totalCogsPoisha += amt;
        cogsLines.push({ code: a.code, name: a.name, subType: a.subType, amountPoisha: amt });
      } else if (a.type === AccountType.EXPENSE) {
        const amt = s.debit - s.credit;
        totalExpensePoisha += amt;
        expenseLines.push({ code: a.code, name: a.name, subType: a.subType, amountPoisha: amt });
      }
    }

    const grossProfitPoisha = totalRevenuePoisha - totalCogsPoisha;
    const netProfitPoisha = grossProfitPoisha - totalExpensePoisha;
    const grossMarginPct =
      totalRevenuePoisha > 0n
        ? Number((grossProfitPoisha * 10000n) / totalRevenuePoisha) / 100
        : 0;
    const netMarginPct =
      totalRevenuePoisha > 0n
        ? Number((netProfitPoisha * 10000n) / totalRevenuePoisha) / 100
        : 0;

    return {
      period: { from: from || null, to: to || null },
      revenueLines,
      cogsLines,
      expenseLines,
      totalRevenuePoisha,
      totalCogsPoisha,
      grossProfitPoisha,
      grossMarginPct,
      totalExpensePoisha,
      netProfitPoisha,
      netMarginPct,
    };
  }

  async getBalanceSheetStatement(
    organizationId: string,
    businessId: string,
    asOf?: string,
  ) {
    const asOfDate = asOf
      ? (() => {
          const d = new Date(asOf);
          if (asOf.length === 10) d.setUTCHours(23, 59, 59, 999);
          return d;
        })()
      : new Date();

    const [accounts, lines] = await Promise.all([
      this.prisma.client.account.findMany({
        where: { organizationId, businessId },
        orderBy: { code: 'asc' },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: {
          organizationId,
          businessId,
          journalEntry: { entryDate: { lte: asOfDate } },
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
    ]);

    const sumMap = new Map(
      lines.map((l) => [
        l.accountId,
        { debit: l._sum.debitPoisha ?? 0n, credit: l._sum.creditPoisha ?? 0n },
      ]),
    );

    const assets: Array<{ code: string; name: string; subType: string; balancePoisha: bigint }> = [];
    const liabilities: Array<{ code: string; name: string; subType: string; balancePoisha: bigint }> = [];
    const equity: Array<{ code: string; name: string; subType: string; balancePoisha: bigint }> = [];

    let totalAssetsPoisha = 0n;
    let totalLiabilitiesPoisha = 0n;
    let totalRecordedEquityPoisha = 0n;
    let currentEarningsPoisha = 0n;

    for (const a of accounts) {
      const s = sumMap.get(a.id) ?? { debit: 0n, credit: 0n };
      if (a.type === AccountType.ASSET) {
        const bal = s.debit - s.credit;
        totalAssetsPoisha += bal;
        assets.push({ code: a.code, name: a.name, subType: a.subType, balancePoisha: bal });
      } else if (a.type === AccountType.LIABILITY) {
        const bal = s.credit - s.debit;
        totalLiabilitiesPoisha += bal;
        liabilities.push({ code: a.code, name: a.name, subType: a.subType, balancePoisha: bal });
      } else if (a.type === AccountType.EQUITY) {
        const bal = s.credit - s.debit;
        totalRecordedEquityPoisha += bal;
        equity.push({ code: a.code, name: a.name, subType: a.subType, balancePoisha: bal });
      } else if (a.type === AccountType.REVENUE) {
        currentEarningsPoisha += s.credit - s.debit;
      } else if (a.type === AccountType.COGS || a.type === AccountType.EXPENSE) {
        currentEarningsPoisha -= s.debit - s.credit;
      }
    }

    const totalEquityWithEarningsPoisha = totalRecordedEquityPoisha + currentEarningsPoisha;
    const totalLiabilitiesAndEquityPoisha =
      totalLiabilitiesPoisha + totalEquityWithEarningsPoisha;

    return {
      asOf: asOfDate.toISOString(),
      assets,
      liabilities,
      equity,
      currentEarningsPoisha,
      totalAssetsPoisha,
      totalLiabilitiesPoisha,
      totalEquityWithEarningsPoisha,
      totalLiabilitiesAndEquityPoisha,
      isBalanced: totalAssetsPoisha === totalLiabilitiesAndEquityPoisha,
    };
  }

  /**
   * Direct Cash Flow Statement + Profit-vs-Cash Bridge.
   */
  async getCashFlowStatement(
    organizationId: string,
    businessId: string,
    from?: string,
    to?: string,
  ) {
    const cashAccounts = await this.prisma.client.account.findMany({
      where: {
        organizationId,
        businessId,
        subType: { in: ['CASH', 'BANK', 'MFS_CLEARING'] },
      },
      select: { id: true, code: true, name: true, subType: true },
    });
    const cashIds = new Set(cashAccounts.map((a) => a.id));

    const dateFilter = this.buildDateFilter(from, to);

    // Opening cash prior to `from`
    let openingCashPoisha = 0n;
    if (from) {
      const prev = await this.prisma.client.journalLine.aggregate({
        where: {
          organizationId,
          businessId,
          accountId: { in: [...cashIds] },
          journalEntry: { entryDate: { lt: new Date(from) } },
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      });
      openingCashPoisha =
        (prev._sum.debitPoisha ?? 0n) - (prev._sum.creditPoisha ?? 0n);
    }

    const entries = await this.prisma.client.journalEntry.findMany({
      where: {
        organizationId,
        businessId,
        ...(dateFilter ? { entryDate: dateFilter } : {}),
        lines: { some: { accountId: { in: [...cashIds] } } },
      },
      include: {
        lines: { include: { account: { select: { id: true, code: true, subType: true } } } },
      },
      orderBy: { entryDate: 'asc' },
    });

    let operatingInflowPoisha = 0n;
    let operatingOutflowPoisha = 0n;
    let investingInflowPoisha = 0n;
    let investingOutflowPoisha = 0n;
    let financingInflowPoisha = 0n;
    let financingOutflowPoisha = 0n;

    for (const entry of entries) {
      let cashDelta = 0n;
      let touchesFixedAsset = entry.sourceType === JournalSourceType.FIXED_ASSET;
      let touchesFinancing = entry.sourceType === JournalSourceType.OWNER_CAPITAL;

      for (const l of entry.lines) {
        if (cashIds.has(l.accountId)) {
          cashDelta += l.debitPoisha - l.creditPoisha;
        } else {
          if (l.account.subType === 'FIXED_ASSET') touchesFixedAsset = true;
          if (
            l.account.subType === 'CAPITAL' ||
            l.account.subType === 'DRAWINGS' ||
            l.account.subType === 'LOAN'
          ) {
            touchesFinancing = true;
          }
        }
      }

      if (cashDelta === 0n) continue;

      if (touchesFixedAsset) {
        if (cashDelta > 0n) investingInflowPoisha += cashDelta;
        else investingOutflowPoisha += -cashDelta;
      } else if (touchesFinancing) {
        if (cashDelta > 0n) financingInflowPoisha += cashDelta;
        else financingOutflowPoisha += -cashDelta;
      } else {
        if (cashDelta > 0n) operatingInflowPoisha += cashDelta;
        else operatingOutflowPoisha += -cashDelta;
      }
    }

    const operatingNetPoisha = operatingInflowPoisha - operatingOutflowPoisha;
    const investingNetPoisha = investingInflowPoisha - investingOutflowPoisha;
    const financingNetPoisha = financingInflowPoisha - financingOutflowPoisha;
    const netCashChangePoisha =
      operatingNetPoisha + investingNetPoisha + financingNetPoisha;
    const closingCashPoisha = openingCashPoisha + netCashChangePoisha;

    // Profit vs. Cash Bridge balances
    const [pnl, allBalances] = await Promise.all([
      this.getProfitAndLossStatement(organizationId, businessId, from, to),
      this.listAccountsWithBalances(organizationId, businessId),
    ]);

    const sumBySubType = (subTypes: string[]) =>
      allBalances
        .filter((a) => subTypes.includes(a.subType))
        .reduce((s, a) => s + a.netBalancePoisha, 0n);

    return {
      period: { from: from || null, to: to || null },
      openingCashPoisha,
      operating: {
        inflowPoisha: operatingInflowPoisha,
        outflowPoisha: operatingOutflowPoisha,
        netPoisha: operatingNetPoisha,
      },
      investing: {
        inflowPoisha: investingInflowPoisha,
        outflowPoisha: investingOutflowPoisha,
        netPoisha: investingNetPoisha,
      },
      financing: {
        inflowPoisha: financingInflowPoisha,
        outflowPoisha: financingOutflowPoisha,
        netPoisha: financingNetPoisha,
      },
      netCashChangePoisha,
      closingCashPoisha,
      profitVsCashBridge: {
        netProfitPoisha: pnl.netProfitPoisha,
        courierCodReceivablePoisha: sumBySubType(['COURIER_RECEIVABLE']),
        b2bDealerReceivablePoisha: sumBySubType(['ACCOUNTS_RECEIVABLE']),
        inventoryTiedUpPoisha: sumBySubType([
          'INVENTORY_RAW',
          'INVENTORY_WIP',
          'INVENTORY_FINISHED',
          'INVENTORY_PACKAGING',
          'INVENTORY_TRANSIT',
          'INVENTORY_CONSUMABLE',
          'INVENTORY_SPARE',
        ]),
        unpaidPayablesPoisha: sumBySubType(['ACCOUNTS_PAYABLE', 'SALARY_PAYABLE']),
      },
    };
  }

  /**
   * Running Balance Account Book (Cash Book 1000, Bank Book 1010, MFS Book 1020, or any GL Account).
   */
  async getAccountBook(
    organizationId: string,
    businessId: string,
    accountCode: string,
    from?: string,
    to?: string,
  ) {
    const account = await this.prisma.client.account.findFirst({
      where: { organizationId, businessId, code: accountCode.trim().toUpperCase() },
    });
    if (!account) {
      throw new NotFoundException(`Account code "${accountCode}" not found.`);
    }

    const isDebitNormal =
      account.type === AccountType.ASSET ||
      account.type === AccountType.COGS ||
      account.type === AccountType.EXPENSE;

    let openingBalancePoisha = 0n;
    if (from) {
      const prev = await this.prisma.client.journalLine.aggregate({
        where: {
          organizationId,
          businessId,
          accountId: account.id,
          journalEntry: { entryDate: { lt: new Date(from) } },
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      });
      const d = prev._sum.debitPoisha ?? 0n;
      const c = prev._sum.creditPoisha ?? 0n;
      openingBalancePoisha = isDebitNormal ? d - c : c - d;
    }

    const dateFilter = this.buildDateFilter(from, to);
    const rawLines = await this.prisma.client.journalLine.findMany({
      where: {
        organizationId,
        businessId,
        accountId: account.id,
        ...(dateFilter ? { journalEntry: { entryDate: dateFilter } } : {}),
      },
      include: {
        journalEntry: {
          select: {
            id: true,
            entryNumber: true,
            entryDate: true,
            sourceType: true,
            description: true,
          },
        },
      },
      orderBy: [{ journalEntry: { entryDate: 'asc' } }, { createdAt: 'asc' }],
      take: 500,
    });

    let running = openingBalancePoisha;
    const rows = rawLines.map((l) => {
      running += isDebitNormal
        ? l.debitPoisha - l.creditPoisha
        : l.creditPoisha - l.debitPoisha;
      return {
        lineId: l.id,
        journalEntryId: l.journalEntry.id,
        entryNumber: l.journalEntry.entryNumber,
        entryDate: l.journalEntry.entryDate,
        sourceType: l.journalEntry.sourceType,
        description: l.memo || l.journalEntry.description,
        debitPoisha: l.debitPoisha,
        creditPoisha: l.creditPoisha,
        runningBalancePoisha: running,
      };
    });

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        subType: account.subType,
      },
      openingBalancePoisha,
      closingBalancePoisha: running,
      rows,
    };
  }

  // ==========================================================================
  // PHASE 3: BANK / CASH / MFS STATEMENT RECONCILIATION
  // ==========================================================================

  async listReconciliations(organizationId: string, businessId: string) {
    return this.prisma.client.bankReconciliation.findMany({
      where: { organizationId, businessId },
      include: { reconciledBy: { select: { fullName: true } } },
      orderBy: [{ statementDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async recordReconciliation(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateBankReconciliationDto,
  ) {
    const code = dto.accountCode.trim().toUpperCase();
    const account = await this.prisma.client.account.findFirst({
      where: { organizationId: user.organizationId, businessId, code },
    });
    if (!account) {
      throw new NotFoundException(`Account "${code}" not found.`);
    }

    const statementDate = new Date(dto.statementDate);
    const asOfEnd = new Date(dto.statementDate);
    if (dto.statementDate.length === 10) asOfEnd.setUTCHours(23, 59, 59, 999);

    const agg = await this.prisma.client.journalLine.aggregate({
      where: {
        organizationId: user.organizationId,
        businessId,
        accountId: account.id,
        journalEntry: { entryDate: { lte: asOfEnd } },
      },
      _sum: { debitPoisha: true, creditPoisha: true },
    });

    const ledgerBalancePoisha =
      (agg._sum.debitPoisha ?? 0n) - (agg._sum.creditPoisha ?? 0n);
    const statementBalancePoisha = bdtToPoisha(dto.statementBalanceBdt);
    const differencePoisha = statementBalancePoisha - ledgerBalancePoisha;

    return this.prisma.client.bankReconciliation.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        accountCode: code,
        statementDate,
        statementBalancePoisha,
        ledgerBalancePoisha,
        differencePoisha,
        isMatched: differencePoisha === 0n,
        reconciledById: user.id,
        note: dto.note?.trim() || null,
      },
      include: { reconciledBy: { select: { fullName: true } } },
    });
  }

  // ==========================================================================
  // P0: FISCAL PERIOD CLOSING & LOCKING
  // ==========================================================================

  async listFiscalPeriods(organizationId: string, businessId: string) {
    return this.prisma.client.fiscalPeriod.findMany({
      where: { organizationId, businessId },
      include: { closedBy: { select: { fullName: true, email: true } } },
      orderBy: { periodMonth: 'desc' },
      take: 36,
    });
  }

  async setFiscalPeriodStatus(
    user: AuthenticatedUser,
    businessId: string,
    periodMonth: string,
    status: FiscalPeriodStatus,
    note?: string,
  ) {
    if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
      throw new BadRequestException('periodMonth must match YYYY-MM format.');
    }

    const period = await this.prisma.client.fiscalPeriod.upsert({
      where: {
        businessId_periodMonth: { businessId, periodMonth },
      },
      update: {
        status,
        closedAt: status === FiscalPeriodStatus.CLOSED ? new Date() : null,
        closedById: status === FiscalPeriodStatus.CLOSED ? user.id : null,
        ...(note !== undefined ? { note: note.trim() || null } : {}),
      },
      create: {
        organizationId: user.organizationId,
        businessId,
        periodMonth,
        status,
        closedAt: status === FiscalPeriodStatus.CLOSED ? new Date() : null,
        closedById: status === FiscalPeriodStatus.CLOSED ? user.id : null,
        note: note?.trim() || null,
      },
      include: { closedBy: { select: { fullName: true, email: true } } },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action:
        status === FiscalPeriodStatus.CLOSED
          ? 'FISCAL_PERIOD_CLOSED'
          : 'FISCAL_PERIOD_REOPENED',
      entityType: 'FiscalPeriod',
      entityId: period.id,
      after: { periodMonth, status },
    });

    return period;
  }

  /**
   * UX-2: Plain-language Cash & Bank Box action (no Debit/Credit jargon required).
   * - OWNER_DEPOSIT: Dr Cash/Bank/MFS -> Cr 3000 Owner Capital Investment
   * - OWNER_WITHDRAWAL: Dr 3100 Owner Drawings -> Cr Cash/Bank/MFS
   * - TRANSFER: Dr Destination Cash/Bank/MFS -> Cr Source Cash/Bank/MFS
   */
  async recordCashBoxAction(
    user: AuthenticatedUser,
    businessId: string,
    dto: CashBoxActionDto,
  ) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    if (amountPoisha <= 0n) {
      throw new BadRequestException('Amount must be greater than zero.');
    }

    const allowedLiquid = ['1000', '1010', '1020'];
    const labels: Record<string, string> = {
      '1000': 'Cash in Hand',
      '1010': 'Bank Account',
      '1020': 'bKash / Nagad / MFS',
    };
    const entryDate = dto.entryDate ? new Date(dto.entryDate) : new Date();
    const noteSuffix = dto.note?.trim() ? ` — ${dto.note.trim()}` : '';

    if (dto.action === 'OWNER_DEPOSIT') {
      const target = allowedLiquid.includes(dto.accountCode || '')
        ? dto.accountCode!
        : '1000';
      return this.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        entryDate,
        sourceType: JournalSourceType.OWNER_CAPITAL,
        description: `Owner Cash/Capital Added to ${labels[target]}${noteSuffix}`,
        lines: [
          {
            accountCode: target,
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: `Added to ${labels[target]}`,
          },
          {
            accountCode: '3000',
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: 'Owner Capital Investment',
          },
        ],
      });
    }

    if (dto.action === 'OWNER_WITHDRAWAL') {
      const source = allowedLiquid.includes(dto.accountCode || '')
        ? dto.accountCode!
        : '1000';
      return this.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        entryDate,
        sourceType: JournalSourceType.OWNER_CAPITAL,
        description: `Owner Withdrawal from ${labels[source]}${noteSuffix}`,
        lines: [
          {
            accountCode: '3100',
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: 'Owner Drawings / Withdrawal',
          },
          {
            accountCode: source,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `Withdrawn from ${labels[source]}`,
          },
        ],
      });
    }

    // TRANSFER
    const fromCode = allowedLiquid.includes(dto.fromAccountCode || '')
      ? dto.fromAccountCode!
      : '1000';
    const toCode = allowedLiquid.includes(dto.toAccountCode || '')
      ? dto.toAccountCode!
      : '1010';
    if (fromCode === toCode) {
      throw new BadRequestException(
        'Choose two different accounts for Cash / Bank / MFS transfer.',
      );
    }

    return this.postBalancedEntry({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      entryDate,
      sourceType: JournalSourceType.MANUAL,
      description: `Transfer ${labels[fromCode]} → ${labels[toCode]}${noteSuffix}`,
      lines: [
        {
          accountCode: toCode,
          debitPoisha: amountPoisha,
          creditPoisha: 0n,
          description: `Transferred into ${labels[toCode]}`,
        },
        {
          accountCode: fromCode,
          debitPoisha: 0n,
          creditPoisha: amountPoisha,
          description: `Transferred out of ${labels[fromCode]}`,
        },
      ],
    });
  }
}
