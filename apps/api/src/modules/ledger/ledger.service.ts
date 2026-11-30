import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JournalSourceType } from '@biznex/database';
import {
  assertBalancedJournalLines,
  BalancedJournalLineInput,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { PostJournalEntryDto } from './ledger.dto';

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
    const { totalDebitPoisha, totalCreditPoisha } = assertBalancedJournalLines(
      params.lines,
    );

    const business = await this.prisma.client.business.findFirst({
      where: { id: params.businessId, organizationId: params.organizationId },
      select: { id: true, invoicePrefix: true },
    });
    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }

    const accountCodes = [...new Set(params.lines.map((l) => l.accountCode))];
    const accounts = await this.prisma.client.account.findMany({
      where: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        code: { in: accountCodes },
        isActive: true,
      },
    });
    const codeMap = new Map(accounts.map((a) => [a.code, a]));

    for (const code of accountCodes) {
      if (!codeMap.has(code)) {
        throw new BadRequestException(
          `Account code "${code}" does not exist in this business Chart of Accounts.`,
        );
      }
    }

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    const entryNumber = `JE-${business.invoicePrefix}-${stamp}-${suffix}`;

    const created = await this.prisma.client.$transaction(async (tx) => {
      return tx.journalEntry.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          entryNumber,
          entryDate: params.entryDate ?? new Date(),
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
    });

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
        totalDebitPoisha,
        totalCreditPoisha,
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
}
