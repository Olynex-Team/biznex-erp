import { BadRequestException, Injectable } from '@nestjs/common';
import { FixedAssetCategory, JournalSourceType } from '@biznex/database';
import { bdtToPoisha } from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import { CreateFixedAssetDto, RunDepreciationDto } from './assets.dto';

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

    const journal = await this.ledger.postBalancedEntry({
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

    const created = await this.prisma.client.fixedAsset.create({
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
        note: dto.note?.trim() || null,
      },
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

    const journal = await this.ledger.postBalancedEntry({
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

    await this.prisma.client.$transaction(async (tx) => {
      for (const item of eligible) {
        await tx.assetDepreciationRun.create({
          data: {
            fixedAssetId: item.assetId,
            periodMonth: dto.periodMonth,
            amountPoisha: item.amountPoisha,
            journalEntryId: journal.id,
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
    });

    return {
      periodMonth: dto.periodMonth,
      assetsDepreciated: eligible.length,
      totalDepreciationPoisha,
      journalEntryNumber: journal.entryNumber,
    };
  }
}
