import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JournalSourceType, Prisma } from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  computeMushak63Lines,
  parseOperationalSettings,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import {
  CreateManualMushakDto,
  IssueMushakFromOrderDto,
  RecordVatTreasuryPaymentDto,
} from './tax.dto';

function getDhakaPeriodMonth(date = new Date()): string {
  const dhaka = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 7);
}

@Injectable()
export class TaxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async getTaxSummary(
    organizationId: string,
    businessId: string,
    periodMonth?: string,
  ) {
    const targetMonth =
      periodMonth && /^\d{4}-\d{2}$/.test(periodMonth)
        ? periodMonth
        : getDhakaPeriodMonth();

    const [biz, challans, treasuryPayments, vatAccount] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId },
        select: {
          id: true,
          name: true,
          address: true,
          phone: true,
          invoicePrefix: true,
          operationalSettings: true,
        },
      }),
      this.prisma.client.vatChallan.findMany({
        where: { organizationId, businessId, periodMonth: targetMonth },
        orderBy: { issuedAt: 'desc' },
      }),
      this.prisma.client.vatTreasuryPayment.findMany({
        where: { organizationId, businessId, periodMonth: targetMonth },
        orderBy: { paymentDate: 'desc' },
      }),
      this.prisma.client.account.findFirst({
        where: { organizationId, businessId, code: '2300' },
        select: { id: true, code: true, name: true },
      }),
    ]);

    if (!biz) throw new NotFoundException('Business workspace not found.');
    const opSettings = parseOperationalSettings(biz.operationalSettings);

    const activeChallans = challans.filter((c) => c.status === 'ISSUED');
    let totalTaxableValuePoisha = 0n;
    let totalSdPoisha = 0n;
    let totalOutputVatPoisha = 0n;
    let totalGrossPoisha = 0n;

    for (const c of activeChallans) {
      totalTaxableValuePoisha += c.taxableValuePoisha;
      totalSdPoisha += c.sdAmountPoisha;
      totalOutputVatPoisha += c.vatAmountPoisha;
      totalGrossPoisha += c.grossTotalPoisha;
    }

    const totalTreasuryPaidPoisha = treasuryPayments.reduce(
      (sum, p) => sum + p.amountPoisha,
      0n,
    );

    let glVatBalancePoisha = 0n;
    if (vatAccount) {
      const agg = await this.prisma.client.journalLine.aggregate({
        where: { organizationId, businessId, accountId: vatAccount.id },
        _sum: { debitPoisha: true, creditPoisha: true },
      });
      glVatBalancePoisha =
        (agg._sum.creditPoisha ?? 0n) - (agg._sum.debitPoisha ?? 0n);
    }

    return {
      periodMonth: targetMonth,
      taxProfile: {
        businessName: biz.name,
        address: biz.address || '',
        vatEnabled: opSettings.vatEnabled,
        binNumber: opSettings.binNumber,
        tinNumber: opSettings.tinNumber,
        defaultVatRatePct: opSettings.defaultVatRatePct,
        vatPricingMode: opSettings.vatPricingMode,
        mushakSeriesPrefix: opSettings.mushakSeriesPrefix,
      },
      summary: {
        issuedChallansCount: activeChallans.length,
        voidedChallansCount: challans.length - activeChallans.length,
        totalTaxableValuePoisha,
        totalSdPoisha,
        totalOutputVatPoisha,
        totalGrossPoisha,
        totalTreasuryPaidPoisha,
        netPeriodVatPayablePoisha:
          totalOutputVatPoisha + totalSdPoisha - totalTreasuryPaidPoisha,
        glVatPayableBalancePoisha: glVatBalancePoisha,
      },
      challans,
      treasuryPayments,
    };
  }

  async listChallans(
    organizationId: string,
    businessId: string,
    periodMonth?: string,
  ) {
    return this.prisma.client.vatChallan.findMany({
      where: {
        organizationId,
        businessId,
        ...(periodMonth && /^\d{4}-\d{2}$/.test(periodMonth)
          ? { periodMonth }
          : {}),
      },
      orderBy: { issuedAt: 'desc' },
      take: 100,
    });
  }

  async getChallanDetail(
    organizationId: string,
    businessId: string,
    challanId: string,
  ) {
    const challan = await this.prisma.client.vatChallan.findFirst({
      where: { id: challanId, organizationId, businessId },
      include: {
        order: { select: { id: true, orderNumber: true, status: true } },
      },
    });
    if (!challan) throw new NotFoundException('Mushak-6.3 VAT challan not found.');
    return challan;
  }

  private async generateChallanNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
    prefix: string,
    invoicePrefix: string,
    periodMonth: string,
  ): Promise<string> {
    const compactYm = periodMonth.replace('-', '');
    const count = await tx.vatChallan.count({
      where: { businessId, periodMonth },
    });
    const seq = String(count + 1).padStart(4, '0');
    return `${prefix.toUpperCase()}-${invoicePrefix.toUpperCase()}-${compactYm}-${seq}`;
  }

  /**
   * Issues an official NBR Mushak-6.3 Tax Invoice linked to an existing Order.
   * If the order already posted revenue without a VAT split, reclassifies the VAT portion
   * from Revenue (4000/4010) to 2300 VAT & Tax Payable so the General Ledger matches Mushak-6.3.
   */
  async issueMushakFromOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
    dto: IssueMushakFromOrderDto,
  ) {
    const [biz, order] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: {
          id: true,
          name: true,
          address: true,
          invoicePrefix: true,
          operationalSettings: true,
        },
      }),
      this.prisma.client.order.findFirst({
        where: { id: orderId, businessId, organizationId: user.organizationId },
        include: { items: true, vatChallan: true },
      }),
    ]);

    if (!biz) throw new NotFoundException('Business workspace not found.');
    if (!order) throw new NotFoundException('Order not found.');
    if (order.vatChallan && order.vatChallan.status === 'ISSUED') {
      throw new ConflictException(
        `Mushak-6.3 (${order.vatChallan.challanNumber}) is already issued for order ${order.orderNumber}.`,
      );
    }
    if (order.items.length === 0) {
      throw new BadRequestException('Cannot issue Mushak-6.3 for an order with no line items.');
    }

    const opSettings = parseOperationalSettings(biz.operationalSettings);
    const vatRatePct =
      dto.vatRatePct ??
      (order.vatRatePct > 0 ? order.vatRatePct : opSettings.defaultVatRatePct);
    const vatMode = (
      dto.vatMode ??
      (order.vatMode === 'INCLUSIVE' || order.vatMode === 'EXCLUSIVE'
        ? order.vatMode
        : opSettings.vatPricingMode)
    ) as 'INCLUSIVE' | 'EXCLUSIVE';

    // Distribute order-level discount pro-rata across line items so Mushak total matches order net product total
    const rawSubtotal = order.items.reduce((s, i) => s + i.lineTotalPoisha, 0n);
    const netProductTarget =
      order.totalPoisha > order.deliveryChargePoisha
        ? order.totalPoisha - order.deliveryChargePoisha
        : order.totalPoisha;

    const lineInputs = order.items.map((item, idx) => {
      let effectiveAmount = item.lineTotalPoisha;
      if (rawSubtotal > 0n && netProductTarget !== rawSubtotal) {
        effectiveAmount = (item.lineTotalPoisha * netProductTarget) / rawSubtotal;
        if (idx === order.items.length - 1) {
          const priorSum = order.items
            .slice(0, idx)
            .reduce((s, prev) => s + (prev.lineTotalPoisha * netProductTarget) / rawSubtotal, 0n);
          effectiveAmount = netProductTarget - priorSum;
        }
      }
      return {
        description: item.variantLabel ? `${item.title} (${item.variantLabel})` : item.title,
        unit: 'pcs',
        quantity: item.deliveredQuantity ?? item.quantity,
        lineAmountPoisha: effectiveAmount > 0n ? effectiveAmount : 0n,
        vatRatePct,
      };
    });

    const computed = computeMushak63Lines(lineInputs, vatMode);
    const now = new Date();
    const periodMonth = getDhakaPeriodMonth(now);

    const challan = await this.prisma.client.$transaction(async (tx) => {
      const challanNumber = await this.generateChallanNumber(
        tx,
        businessId,
        opSettings.mushakSeriesPrefix || 'M63',
        biz.invoicePrefix,
        periodMonth,
      );

      let journalEntryId: string | null = null;
      // If revenue was already posted WITHOUT splitting VAT into 2300, post reclassification entry
      if (
        order.revenuePosted &&
        order.vatAmountPoisha === 0n &&
        computed.vatAmountPoisha > 0n
      ) {
        const revAccount = order.isOfflineSale ? '4010' : '4000';
        const je = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          entryDate: now,
          sourceType: JournalSourceType.MANUAL,
          sourceId: order.id,
          description: `Mushak-6.3 VAT Recognition ${challanNumber} (${order.orderNumber})`,
          lines: [
            {
              accountCode: revAccount,
              debitPoisha: computed.vatAmountPoisha,
              creditPoisha: 0n,
              description: `Output VAT carve-out (${challanNumber})`,
            },
            {
              accountCode: '2300',
              debitPoisha: 0n,
              creditPoisha: computed.vatAmountPoisha,
              description: `NBR VAT Payable ${vatRatePct}% (${challanNumber})`,
            },
          ],
        });
        journalEntryId = je.id;
      }

      const created = await tx.vatChallan.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          orderId: order.id,
          challanNumber,
          periodMonth,
          issuedAt: now,
          sellerName: biz.name,
          sellerBin: opSettings.binNumber || '',
          sellerAddress: biz.address || '',
          buyerName: order.customerName,
          buyerPhone: order.customerPhone,
          buyerBin: dto.buyerBin?.trim() || null,
          buyerAddress: dto.buyerAddress?.trim() || order.customerAddress,
          vehicleNumber: dto.vehicleNumber?.trim() || null,
          vatMode,
          vatRatePct,
          taxableValuePoisha: computed.taxableValuePoisha,
          sdAmountPoisha: computed.sdAmountPoisha,
          vatAmountPoisha: computed.vatAmountPoisha,
          grossTotalPoisha: computed.grossTotalPoisha,
          itemsJson: computed.lines as unknown as Prisma.InputJsonValue,
          status: 'ISSUED',
          journalEntryId,
          note: dto.note?.trim() || `Issued from order ${order.orderNumber}`,
          createdById: user.id,
        },
      });

      await tx.order.update({
        where: { id: order.id },
        data: {
          vatRatePct,
          vatMode,
          taxableValuePoisha: computed.taxableValuePoisha,
          vatAmountPoisha: computed.vatAmountPoisha,
          mushakNumber: challanNumber,
          mushakIssuedAt: now,
        },
      });

      return created;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'MUSHAK_6_3_ISSUED',
      entityType: 'VatChallan',
      entityId: challan.id,
      after: {
        challanNumber: challan.challanNumber,
        orderNumber: order.orderNumber,
        vatAmountPoisha: challan.vatAmountPoisha,
      },
    });

    return challan;
  }

  /**
   * Issues a standalone NBR Mushak-6.3 Tax Invoice for B2B / Corporate / Cutnex Laser job clients.
   */
  async issueManualMushak(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateManualMushakDto,
  ) {
    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: {
        id: true,
        name: true,
        address: true,
        invoicePrefix: true,
        operationalSettings: true,
      },
    });
    if (!biz) throw new NotFoundException('Business workspace not found.');

    const opSettings = parseOperationalSettings(biz.operationalSettings);
    const vatMode = dto.vatMode ?? 'EXCLUSIVE';
    const defaultRate = opSettings.defaultVatRatePct || 15;

    const lineInputs = dto.items.map((item) => ({
      description: item.description.trim(),
      hsCode: item.hsCode,
      unit: item.unit || 'pcs',
      quantity: item.quantity,
      lineAmountPoisha: bdtToPoisha(item.lineAmountBdt),
      vatRatePct: item.vatRatePct ?? defaultRate,
      sdRatePct: item.sdRatePct ?? 0,
    }));

    const computed = computeMushak63Lines(lineInputs, vatMode);
    const now = new Date();
    const periodMonth = getDhakaPeriodMonth(now);
    const avgRate =
      lineInputs.length > 0 ? (lineInputs[0]?.vatRatePct ?? defaultRate) : defaultRate;

    const challan = await this.prisma.client.$transaction(async (tx) => {
      const challanNumber = await this.generateChallanNumber(
        tx,
        businessId,
        opSettings.mushakSeriesPrefix || 'M63',
        biz.invoicePrefix,
        periodMonth,
      );

      let journalEntryId: string | null = null;
      if (dto.postToLedger !== false && computed.grossTotalPoisha > 0n) {
        const settleAcct = ['1000', '1010', '1020', '1110'].includes(
          dto.settlementAccountCode || '',
        )
          ? dto.settlementAccountCode!
          : '1110';
        const revAcct = ['4000', '4010', '4015', '4020', '4050'].includes(
          dto.revenueAccountCode || '',
        )
          ? dto.revenueAccountCode!
          : '4020';

        const lines: BalancedJournalLineInput[] = [
          {
            accountCode: settleAcct,
            debitPoisha: computed.grossTotalPoisha,
            creditPoisha: 0n,
            description: `Mushak-6.3 Invoice ${challanNumber} — ${dto.buyerName.trim()}`,
          },
        ];
        if (computed.taxableValuePoisha > 0n) {
          lines.push({
            accountCode: revAcct,
            debitPoisha: 0n,
            creditPoisha: computed.taxableValuePoisha,
            description: `Taxable Sales Revenue (${challanNumber})`,
          });
        }
        const totalTax = computed.vatAmountPoisha + computed.sdAmountPoisha;
        if (totalTax > 0n) {
          lines.push({
            accountCode: '2300',
            debitPoisha: 0n,
            creditPoisha: totalTax,
            description: `Output VAT & SD Payable (${challanNumber})`,
          });
        }

        const je = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          entryDate: now,
          sourceType: JournalSourceType.B2B_SALE,
          description: `Mushak-6.3 Tax Invoice ${challanNumber} (${dto.buyerName.trim()})`,
          lines,
        });
        journalEntryId = je.id;
      }

      return tx.vatChallan.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          challanNumber,
          periodMonth,
          issuedAt: now,
          sellerName: biz.name,
          sellerBin: opSettings.binNumber || '',
          sellerAddress: biz.address || '',
          buyerName: dto.buyerName.trim(),
          buyerPhone: dto.buyerPhone?.trim() || null,
          buyerBin: dto.buyerBin?.trim() || null,
          buyerAddress: dto.buyerAddress?.trim() || null,
          vehicleNumber: dto.vehicleNumber?.trim() || null,
          vatMode,
          vatRatePct: avgRate,
          taxableValuePoisha: computed.taxableValuePoisha,
          sdAmountPoisha: computed.sdAmountPoisha,
          vatAmountPoisha: computed.vatAmountPoisha,
          grossTotalPoisha: computed.grossTotalPoisha,
          itemsJson: computed.lines as unknown as Prisma.InputJsonValue,
          status: 'ISSUED',
          journalEntryId,
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'MUSHAK_6_3_MANUAL_ISSUED',
      entityType: 'VatChallan',
      entityId: challan.id,
      after: {
        challanNumber: challan.challanNumber,
        buyerName: challan.buyerName,
        vatAmountPoisha: challan.vatAmountPoisha,
      },
    });

    return challan;
  }

  async voidChallan(
    user: AuthenticatedUser,
    businessId: string,
    challanId: string,
    reason?: string,
  ) {
    const existing = await this.prisma.client.vatChallan.findFirst({
      where: { id: challanId, businessId, organizationId: user.organizationId },
    });
    if (!existing) throw new NotFoundException('Mushak-6.3 challan not found.');
    if (existing.status === 'VOIDED') {
      throw new BadRequestException('Mushak-6.3 challan is already voided.');
    }

    const updated = await this.prisma.client.$transaction(async (tx) => {
      if (existing.journalEntryId) {
        const origJe = await tx.journalEntry.findUnique({
          where: { id: existing.journalEntryId },
          include: { lines: { include: { account: { select: { code: true } } } } },
        });
        if (origJe && origJe.lines.length >= 2) {
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.REVERSAL,
            sourceId: existing.id,
            description: `Void Reversal of Mushak-6.3 ${existing.challanNumber}${reason ? ` — ${reason}` : ''}`,
            lines: origJe.lines.map((l) => ({
              accountCode: l.account.code,
              debitPoisha: l.creditPoisha,
              creditPoisha: l.debitPoisha,
              description: `Reversal: ${l.memo || existing.challanNumber}`,
            })),
          });
        }
      }

      if (existing.orderId) {
        await tx.order.update({
          where: { id: existing.orderId },
          data: { mushakNumber: null, mushakIssuedAt: null },
        });
      }

      return tx.vatChallan.update({
        where: { id: existing.id },
        data: {
          status: 'VOIDED',
          note: reason?.trim()
            ? `${existing.note ? `${existing.note} | ` : ''}VOIDED: ${reason.trim()}`
            : existing.note,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'MUSHAK_6_3_VOIDED',
      entityType: 'VatChallan',
      entityId: existing.id,
      after: { challanNumber: existing.challanNumber, reason: reason || null },
    });

    return updated;
  }

  /**
   * Records an NBR Treasury VAT Deposit (Sonali Bank / e-Challan):
   * Atomically posts Dr 2300 VAT & Tax Payable / Cr Bank (1010) or Cash (1000).
   */
  async recordTreasuryPayment(
    user: AuthenticatedUser,
    businessId: string,
    dto: RecordVatTreasuryPaymentDto,
  ) {
    const amountPoisha = bdtToPoisha(dto.amountBdt);
    if (amountPoisha <= 0n) {
      throw new BadRequestException('Treasury payment amount must be positive.');
    }

    const payAcct = ['1000', '1010', '1020'].includes(dto.paymentAccountCode || '')
      ? dto.paymentAccountCode!
      : '1010';
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();

    const payment = await this.prisma.client.$transaction(async (tx) => {
      const je = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        entryDate: paymentDate,
        sourceType: JournalSourceType.MANUAL,
        description: `NBR VAT Treasury Deposit (${dto.periodMonth}) — e-Challan ${dto.challanCode.trim()}`,
        lines: [
          {
            accountCode: '2300',
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: `VAT Treasury Remittance (${dto.challanCode.trim()})`,
          },
          {
            accountCode: payAcct,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `Treasury payment via ${payAcct}`,
          },
        ],
      });

      return tx.vatTreasuryPayment.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          periodMonth: dto.periodMonth,
          challanCode: dto.challanCode.trim(),
          paymentDate,
          amountPoisha,
          paymentAccountCode: payAcct,
          note: dto.note?.trim() || null,
          journalEntryId: je.id,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'VAT_TREASURY_PAID',
      entityType: 'VatTreasuryPayment',
      entityId: payment.id,
      after: {
        periodMonth: payment.periodMonth,
        challanCode: payment.challanCode,
        amountPoisha: payment.amountPoisha,
      },
    });

    return payment;
  }
}
