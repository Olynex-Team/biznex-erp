import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { FixedAssetCategory, JournalSourceType } from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  computeCapexRecoverySummary,
  parseOperationalSettings,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import {
  AllocateCapexRecoveryDto,
  CreateAssetMaintenanceDto,
  CreateFixedAssetDto,
  DisposeFixedAssetDto,
  RunDepreciationDto,
} from './assets.dto';

function getDhakaCurrentMonth(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 7);
}

function getDhakaMonthRange(periodMonth: string): { start: Date; end: Date } {
  const [yStr, mStr] = periodMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr) - 1;
  const offsetMs = 6 * 60 * 60 * 1000;
  const start = new Date(Date.UTC(year, month, 1) - offsetMs);
  const end = new Date(Date.UTC(year, month + 1, 1) - offsetMs);
  return { start, end };
}

@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async listAssets(organizationId: string, businessId: string) {
    const assets = await this.prisma.client.fixedAsset.findMany({
      where: { organizationId, businessId },
      include: {
        depreciationRuns: {
          orderBy: { periodMonth: 'desc' },
          take: 6,
        },
        maintenanceLogs: {
          orderBy: { maintenanceDate: 'desc' },
          take: 5,
        },
      },
      orderBy: [{ isDisposed: 'asc' }, { purchaseDate: 'desc' }],
    });

    let totalCostPoisha = 0n;
    let totalAccumulatedDepPoisha = 0n;

    const items = assets.map((a) => {
      const depreciableBase =
        a.purchaseCostPoisha > a.salvageValuePoisha
          ? a.purchaseCostPoisha - a.salvageValuePoisha
          : 0n;
      const monthlyDepPoisha =
        a.usefulLifeMonths > 0
          ? depreciableBase / BigInt(a.usefulLifeMonths)
          : 0n;
      const netBookValuePoisha =
        a.purchaseCostPoisha > a.accumulatedDepPoisha
          ? a.purchaseCostPoisha - a.accumulatedDepPoisha
          : 0n;
      const remainingDepreciablePoisha =
        depreciableBase > a.accumulatedDepPoisha
          ? depreciableBase - a.accumulatedDepPoisha
          : 0n;

      if (!a.isDisposed) {
        totalCostPoisha += a.purchaseCostPoisha;
        totalAccumulatedDepPoisha += a.accumulatedDepPoisha;
      }

      return {
        ...a,
        monthlyDepPoisha,
        netBookValuePoisha,
        remainingDepreciablePoisha,
      };
    });

    return {
      summary: {
        assetCount: items.filter((i) => !i.isDisposed).length,
        totalCostPoisha,
        totalAccumulatedDepPoisha,
        totalNetBookValuePoisha: totalCostPoisha - totalAccumulatedDepPoisha,
      },
      items,
    };
  }

  async createAsset(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateFixedAssetDto,
  ) {
    const purchaseCostPoisha = bdtToPoisha(dto.purchaseCostBdt);
    const salvageValuePoisha = bdtToPoisha(dto.salvageValueBdt ?? 0);
    if (salvageValuePoisha >= purchaseCostPoisha) {
      throw new BadRequestException('Salvage value must be strictly less than purchase cost.');
    }

    const assetCode =
      dto.assetCode?.trim().toUpperCase() ||
      `AST-${randomBytes(2).toString('hex').toUpperCase()}`;
    const payCode = dto.paymentAccountCode?.trim() || '1010';
    const purchaseDate = new Date(dto.purchaseDate);

    const created = await this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.FIXED_ASSET,
        entryDate: purchaseDate,
        description: `Fixed Asset Capitalization: ${dto.name.trim()} (${assetCode})`,
        lines: [
          {
            accountCode: '1500',
            debitPoisha: purchaseCostPoisha,
            creditPoisha: 0n,
            description: `${dto.name.trim()} (${assetCode})`,
          },
          {
            accountCode: payCode,
            debitPoisha: 0n,
            creditPoisha: purchaseCostPoisha,
            description: `Asset funding via account ${payCode}`,
          },
        ],
      });

      return tx.fixedAsset.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          assetCode,
          name: dto.name.trim(),
          category: dto.category ?? FixedAssetCategory.MACHINERY,
          purchaseDate,
          purchaseCostPoisha,
          salvageValuePoisha,
          usefulLifeMonths: dto.usefulLifeMonths ?? 60,
          paymentAccountCode: payCode,
          purchaseJournalEntryId: journal.id,
          attachmentUrl: dto.attachmentUrl?.trim() || null,
          note: dto.note?.trim() || null,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'FIXED_ASSET_REGISTERED',
      entityType: 'FixedAsset',
      entityId: created.id,
      after: { assetCode: created.assetCode, purchaseCostPoisha },
    });

    return created;
  }

  /**
   * Idempotent Straight-Line Monthly Depreciation Run for all active assets in a business.
   * Posts Dr 6600 Depreciation Expense / Cr 1510 Accumulated Depreciation.
   */
  async runMonthlyDepreciation(
    user: AuthenticatedUser,
    businessId: string,
    dto: RunDepreciationDto,
  ) {
    const assets = await this.prisma.client.fixedAsset.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        isDisposed: false,
      },
      include: {
        depreciationRuns: {
          where: { periodMonth: dto.periodMonth },
          select: { id: true },
        },
      },
    });

    const eligible: Array<{ assetId: string; assetName: string; amountPoisha: bigint }> = [];
    let totalDepreciationPoisha = 0n;

    for (const a of assets) {
      if (a.depreciationRuns.length > 0) continue; // Already depreciated for this month
      const depreciableBase =
        a.purchaseCostPoisha > a.salvageValuePoisha
          ? a.purchaseCostPoisha - a.salvageValuePoisha
          : 0n;
      const remaining =
        depreciableBase > a.accumulatedDepPoisha
          ? depreciableBase - a.accumulatedDepPoisha
          : 0n;
      if (remaining <= 0n || a.usefulLifeMonths <= 0) continue;

      const monthly = depreciableBase / BigInt(a.usefulLifeMonths);
      const charge = monthly > remaining ? remaining : monthly > 0n ? monthly : remaining;

      if (charge > 0n) {
        eligible.push({ assetId: a.id, assetName: a.name, amountPoisha: charge });
        totalDepreciationPoisha += charge;
      }
    }

    if (eligible.length === 0 || totalDepreciationPoisha === 0n) {
      return {
        periodMonth: dto.periodMonth,
        assetsDepreciated: 0,
        totalDepreciationPoisha: 0n,
        message: `All active fixed assets are already depreciated for ${dto.periodMonth} or fully depreciated.`,
      };
    }

    const journal = await this.prisma.client.$transaction(async (tx) => {
      const posted = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.DEPRECIATION,
        description: `Monthly Straight-Line Depreciation (${dto.periodMonth}) — ${eligible.length} asset(s)`,
        lines: [
          {
            accountCode: '6600',
            debitPoisha: totalDepreciationPoisha,
            creditPoisha: 0n,
            description: `Depreciation Expense (${dto.periodMonth})`,
          },
          {
            accountCode: '1510',
            debitPoisha: 0n,
            creditPoisha: totalDepreciationPoisha,
            description: `Accumulated Depreciation (${dto.periodMonth})`,
          },
        ],
      });

      for (const item of eligible) {
        await tx.assetDepreciationRun.create({
          data: {
            fixedAssetId: item.assetId,
            periodMonth: dto.periodMonth,
            amountPoisha: item.amountPoisha,
            journalEntryId: posted.id,
          },
        });
        await tx.fixedAsset.update({
          where: { id: item.assetId },
          data: {
            accumulatedDepPoisha: { increment: item.amountPoisha },
            lastDepreciatedMonth: dto.periodMonth,
          },
        });
      }

      return posted;
    });

    return {
      periodMonth: dto.periodMonth,
      assetsDepreciated: eligible.length,
      totalDepreciationPoisha,
      journalEntryNumber: journal.entryNumber,
    };
  }

  async getPaybackSummary(
    organizationId: string,
    businessId: string,
    periodMonthRaw?: string,
  ) {
    const periodMonth =
      periodMonthRaw && /^\d{4}-\d{2}$/.test(periodMonthRaw)
        ? periodMonthRaw
        : getDhakaCurrentMonth();

    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId },
      select: { id: true, operationalSettings: true },
    });
    if (!business) {
      throw new NotFoundException('Business workspace not found.');
    }

    const opSettings = parseOperationalSettings(business.operationalSettings);
    const { start, end } = getDhakaMonthRange(periodMonth);

    const [assets, allocations, accounts, periodLineSums] = await Promise.all([
      this.prisma.client.fixedAsset.findMany({
        where: { organizationId, businessId, isDisposed: false },
      }),
      this.prisma.client.capexRecoveryAllocation.findMany({
        where: { organizationId, businessId },
        orderBy: { periodMonth: 'desc' },
        take: 24,
      }),
      this.prisma.client.account.findMany({
        where: { organizationId, businessId, isActive: true },
        select: { id: true, code: true, type: true },
      }),
      this.prisma.client.journalLine.groupBy({
        by: ['accountId'],
        where: {
          organizationId,
          businessId,
          journalEntry: {
            entryDate: { gte: start, lt: end },
          },
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
    ]);

    let totalInvestedPoisha = 0n;
    let monthlyDepreciationPoisha = 0n;
    for (const a of assets) {
      totalInvestedPoisha += a.purchaseCostPoisha;
      const base =
        a.purchaseCostPoisha > a.salvageValuePoisha
          ? a.purchaseCostPoisha - a.salvageValuePoisha
          : 0n;
      if (a.usefulLifeMonths > 0) {
        monthlyDepreciationPoisha += base / BigInt(a.usefulLifeMonths);
      }
    }

    const totalRecoveredPoisha = allocations.reduce(
      (s, a) => s + a.allocatedPoisha,
      0n,
    );

    const lineMap = new Map(
      periodLineSums.map((l) => [
        l.accountId,
        {
          debit: l._sum.debitPoisha ?? 0n,
          credit: l._sum.creditPoisha ?? 0n,
        },
      ]),
    );

    let periodRevenuePoisha = 0n;
    let periodCogsPoisha = 0n;
    let periodOperatingExpensePoisha = 0n;

    for (const acct of accounts) {
      const s = lineMap.get(acct.id);
      if (!s) continue;
      if (acct.type === 'REVENUE') {
        periodRevenuePoisha += s.credit - s.debit;
      } else if (acct.type === 'COGS') {
        periodCogsPoisha += s.debit - s.credit;
      } else if (acct.type === 'EXPENSE' && acct.code !== '6600') {
        periodOperatingExpensePoisha += s.debit - s.credit;
      }
    }

    const periodOperatingProfitPoisha =
      periodRevenuePoisha - periodCogsPoisha - periodOperatingExpensePoisha;

    const summary = computeCapexRecoverySummary({
      totalInvestedPoisha,
      totalRecoveredPoisha,
      periodRevenuePoisha,
      periodOperatingProfitPoisha,
      monthlyDepreciationPoisha,
      mode: opSettings.capexRecoveryMode,
      ratePct: opSettings.capexRecoveryPct,
    });

    const currentMonthAllocation =
      allocations.find((a) => a.periodMonth === periodMonth) ?? null;

    return {
      periodMonth,
      periodRevenuePoisha,
      periodCogsPoisha,
      periodOperatingExpensePoisha,
      periodOperatingProfitPoisha,
      monthlyDepreciationPoisha,
      summary,
      currentMonthAllocation,
      allocations,
    };
  }

  async allocateCapexRecovery(
    user: AuthenticatedUser,
    businessId: string,
    dto: AllocateCapexRecoveryDto,
  ) {
    const payback = await this.getPaybackSummary(
      user.organizationId,
      businessId,
      dto.periodMonth,
    );

    const allocatedPoisha =
      dto.overrideAmountBdt !== undefined
        ? bdtToPoisha(dto.overrideAmountBdt)
        : payback.summary.suggestedReservePoisha;

    const basisAmountPoisha =
      payback.summary.mode === 'PROFIT_PCT'
        ? payback.periodOperatingProfitPoisha
        : payback.periodRevenuePoisha;

    const saved = await this.prisma.client.$transaction(async (tx) => {
      let transferJournalEntryId: string | null = null;
      if (dto.transferCashToReserve && allocatedPoisha > 0n) {
        const sourceAcct = dto.sourceAccountCode?.trim() || '1010';
        const transferJournal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.FIXED_ASSET,
          description: `CAPEX Sinking Fund Cash Reserve Transfer (${dto.periodMonth})`,
          lines: [
            {
              accountCode: '1030',
              debitPoisha: allocatedPoisha,
              creditPoisha: 0n,
              description: `CAPEX Sinking Fund Reserve (${dto.periodMonth})`,
            },
            {
              accountCode: sourceAcct,
              debitPoisha: 0n,
              creditPoisha: allocatedPoisha,
              description: `Transferred from ${sourceAcct} into CAPEX Reserve`,
            },
          ],
        });
        transferJournalEntryId = transferJournal.id;
      }

      return tx.capexRecoveryAllocation.upsert({
        where: {
          businessId_periodMonth: {
            businessId,
            periodMonth: dto.periodMonth,
          },
        },
        update: {
          mode: payback.summary.mode,
          ratePct: payback.summary.ratePct,
          basisAmountPoisha,
          allocatedPoisha,
          ...(transferJournalEntryId ? { transferJournalEntryId } : {}),
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
        create: {
          organizationId: user.organizationId,
          businessId,
          periodMonth: dto.periodMonth,
          mode: payback.summary.mode,
          ratePct: payback.summary.ratePct,
          basisAmountPoisha,
          allocatedPoisha,
          transferJournalEntryId,
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'CAPEX_RECOVERY_ALLOCATED',
      entityType: 'CapexRecoveryAllocation',
      entityId: saved.id,
      after: {
        periodMonth: dto.periodMonth,
        mode: saved.mode,
        allocatedPoisha,
        transferJournalEntryId: saved.transferJournalEntryId,
      },
    });

    return saved;
  }

  /**
   * Disposes or sells a Fixed Asset atomically, derecognizing 1500 & 1510
   * and recognizing exact Disposal Gain (4040) or Loss (6900).
   */
  async disposeAsset(
    user: AuthenticatedUser,
    businessId: string,
    assetId: string,
    dto: DisposeFixedAssetDto,
  ) {
    const asset = await this.prisma.client.fixedAsset.findFirst({
      where: { id: assetId, organizationId: user.organizationId, businessId },
    });
    if (!asset) throw new NotFoundException('Fixed asset not found.');
    if (asset.isDisposed) {
      throw new BadRequestException(`Fixed asset ${asset.assetCode} is already disposed.`);
    }

    const proceedsPoisha = bdtToPoisha(dto.proceedsBdt);
    const payCode = dto.paymentAccountCode?.trim() || '1010';
    const disposalDate = dto.disposalDate ? new Date(dto.disposalDate) : new Date();
    const netBookValuePoisha =
      asset.purchaseCostPoisha > asset.accumulatedDepPoisha
        ? asset.purchaseCostPoisha - asset.accumulatedDepPoisha
        : 0n;

    const lines: BalancedJournalLineInput[] = [];
    if (proceedsPoisha > 0n) {
      lines.push({
        accountCode: payCode,
        debitPoisha: proceedsPoisha,
        creditPoisha: 0n,
        description: `Disposal proceeds for ${asset.name} (${asset.assetCode})`,
      });
    }
    if (asset.accumulatedDepPoisha > 0n) {
      lines.push({
        accountCode: '1510',
        debitPoisha: asset.accumulatedDepPoisha,
        creditPoisha: 0n,
        description: `Clear accumulated depreciation (${asset.assetCode})`,
      });
    }
    if (proceedsPoisha < netBookValuePoisha) {
      lines.push({
        accountCode: '6900',
        debitPoisha: netBookValuePoisha - proceedsPoisha,
        creditPoisha: 0n,
        description: `Loss on fixed asset disposal (${asset.assetCode})`,
      });
    }
    lines.push({
      accountCode: '1500',
      debitPoisha: 0n,
      creditPoisha: asset.purchaseCostPoisha,
      description: `Derecognize fixed asset cost (${asset.assetCode})`,
    });
    if (proceedsPoisha > netBookValuePoisha) {
      lines.push({
        accountCode: '4040',
        debitPoisha: 0n,
        creditPoisha: proceedsPoisha - netBookValuePoisha,
        description: `Gain on fixed asset disposal (${asset.assetCode})`,
      });
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.FIXED_ASSET,
        sourceId: asset.id,
        entryDate: disposalDate,
        description: `Fixed Asset Disposal: ${asset.name} (${asset.assetCode})`,
        lines,
      });

      return tx.fixedAsset.update({
        where: { id: asset.id },
        data: {
          isDisposed: true,
          disposedAt: disposalDate,
          disposalProceedsPoisha: proceedsPoisha,
          disposalJournalEntryId: journal.id,
          note: dto.note?.trim()
            ? `${asset.note ? `${asset.note} · ` : ''}Disposed: ${dto.note.trim()}`
            : asset.note,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'FIXED_ASSET_DISPOSED',
      entityType: 'FixedAsset',
      entityId: asset.id,
      after: {
        assetCode: asset.assetCode,
        proceedsPoisha,
        netBookValuePoisha,
        gainOrLossPoisha: proceedsPoisha - netBookValuePoisha,
      },
    });

    return updated;
  }

  async listAssetMaintenance(
    organizationId: string,
    businessId: string,
    assetId: string,
  ) {
    return this.prisma.client.assetMaintenanceLog.findMany({
      where: { organizationId, businessId, fixedAssetId: assetId },
      include: { createdBy: { select: { fullName: true } } },
      orderBy: { maintenanceDate: 'desc' },
      take: 100,
    });
  }

  async logAssetMaintenance(
    user: AuthenticatedUser,
    businessId: string,
    assetId: string,
    dto: CreateAssetMaintenanceDto,
  ) {
    const asset = await this.prisma.client.fixedAsset.findFirst({
      where: { id: assetId, organizationId: user.organizationId, businessId },
    });
    if (!asset) throw new NotFoundException('Fixed asset not found.');

    const costPoisha = bdtToPoisha(dto.costBdt);
    const payCode = dto.paymentAccountCode?.trim() || '1000';
    const maintenanceDate = dto.maintenanceDate
      ? new Date(dto.maintenanceDate)
      : new Date();

    return this.prisma.client.$transaction(async (tx) => {
      let journalEntryId: string | null = null;
      if (costPoisha > 0n) {
        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.EXPENSE,
          sourceId: asset.id,
          entryDate: maintenanceDate,
          description: `Machine Maintenance (${asset.assetCode}): ${dto.description.trim()}`,
          lines: [
            {
              accountCode: '6500',
              debitPoisha: costPoisha,
              creditPoisha: 0n,
              description: `${asset.name} maintenance: ${dto.description.trim()}`,
            },
            {
              accountCode: payCode,
              debitPoisha: 0n,
              creditPoisha: costPoisha,
              description: `Paid via ${payCode}`,
            },
          ],
        });
        journalEntryId = journal.id;
      }

      return tx.assetMaintenanceLog.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          fixedAssetId: asset.id,
          maintenanceDate,
          description: dto.description.trim(),
          costPoisha,
          vendorName: dto.vendorName?.trim() || null,
          paymentAccountCode: payCode,
          journalEntryId,
          createdById: user.id,
        },
      });
    });
  }
}
