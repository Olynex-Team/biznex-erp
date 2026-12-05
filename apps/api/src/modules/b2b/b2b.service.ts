import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DealerChallanStatus, JournalSourceType } from '@biznex/database';
import {
  applyBasisPoints,
  BalancedJournalLineInput,
  bdtToPoisha,
  formatBdt,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  CreateDealerChallanDto,
  CreateDealerDto,
  RecordDealerPaymentDto,
} from './b2b.dto';

@Injectable()
export class B2bService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async listDealers(organizationId: string, businessId: string) {
    const dealers = await this.prisma.client.dealer.findMany({
      where: { organizationId, businessId },
      include: {
        challans: {
          where: { status: { not: DealerChallanStatus.CANCELLED } },
          select: { totalPoisha: true, paidPoisha: true },
        },
        payments: { select: { amountPoisha: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return dealers.map((d) => {
      const totalBilledPoisha = d.challans.reduce((s, c) => s + c.totalPoisha, 0n);
      const totalCollectedPoisha = d.payments.reduce((s, p) => s + p.amountPoisha, 0n);
      const outstandingReceivablePoisha =
        d.openingBalancePoisha + totalBilledPoisha - totalCollectedPoisha;
      const creditAvailablePoisha =
        d.creditLimitPoisha > 0n
          ? d.creditLimitPoisha > outstandingReceivablePoisha
            ? d.creditLimitPoisha - outstandingReceivablePoisha
            : 0n
          : null;

      return {
        id: d.id,
        code: d.code,
        businessName: d.businessName,
        contactName: d.contactName,
        phone: d.phone,
        email: d.email,
        address: d.address,
        district: d.district,
        creditLimitPoisha: d.creditLimitPoisha,
        openingBalancePoisha: d.openingBalancePoisha,
        discountBps: d.discountBps,
        totalBilledPoisha,
        totalCollectedPoisha,
        outstandingReceivablePoisha,
        creditAvailablePoisha,
        isOverCreditLimit:
          d.creditLimitPoisha > 0n && outstandingReceivablePoisha > d.creditLimitPoisha,
        challanCount: d.challans.length,
        isActive: d.isActive,
        note: d.note,
      };
    });
  }

  async createDealer(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateDealerDto,
  ) {
    const code =
      dto.code?.trim().toUpperCase() ||
      `DLR-${randomBytes(2).toString('hex').toUpperCase()}`;

    const existing = await this.prisma.client.dealer.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) {
      throw new ConflictException(`Dealer code "${code}" already exists.`);
    }

    const created = await this.prisma.client.dealer.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        code,
        businessName: dto.businessName.trim(),
        contactName: dto.contactName?.trim() || null,
        phone: dto.phone.trim(),
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        district: dto.district?.trim() || null,
        creditLimitPoisha: bdtToPoisha(dto.creditLimitBdt ?? 0),
        openingBalancePoisha: bdtToPoisha(dto.openingBalanceBdt ?? 0),
        discountBps: dto.discountBps ?? 0,
        note: dto.note?.trim() || null,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'B2B_DEALER_CREATED',
      entityType: 'Dealer',
      entityId: created.id,
      after: { code: created.code, businessName: created.businessName },
    });

    return created;
  }

  async getDealerLedger(
    organizationId: string,
    businessId: string,
    dealerId: string,
  ) {
    const dealer = await this.prisma.client.dealer.findFirst({
      where: { id: dealerId, organizationId, businessId },
      include: {
        challans: {
          where: { status: { not: DealerChallanStatus.CANCELLED } },
          orderBy: { challanDate: 'asc' },
        },
        payments: {
          orderBy: { paymentDate: 'asc' },
        },
      },
    });
    if (!dealer) throw new NotFoundException('B2B Dealer not found.');

    type LedgerRow = {
      id: string;
      date: Date;
      type: 'CHALLAN' | 'PAYMENT';
      reference: string;
      description: string;
      debitPoisha: bigint;
      creditPoisha: bigint;
    };

    const events: LedgerRow[] = [
      ...dealer.challans.map((c) => ({
        id: c.id,
        date: c.challanDate,
        type: 'CHALLAN' as const,
        reference: c.challanNumber,
        description: c.note || `Wholesale Delivery Challan ${c.challanNumber}`,
        debitPoisha: c.totalPoisha,
        creditPoisha: 0n,
      })),
      ...dealer.payments.map((p) => ({
        id: p.id,
        date: p.paymentDate,
        type: 'PAYMENT' as const,
        reference: p.referenceNo || `PMT-${p.id.slice(0, 6).toUpperCase()}`,
        description: p.note || `Dealer collection via ${p.paymentAccountCode}`,
        debitPoisha: 0n,
        creditPoisha: p.amountPoisha,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());

    let running = dealer.openingBalancePoisha;
    const rows = events.map((ev) => {
      running = running + ev.debitPoisha - ev.creditPoisha;
      return { ...ev, runningBalancePoisha: running };
    });

    return {
      dealer: {
        id: dealer.id,
        code: dealer.code,
        businessName: dealer.businessName,
        contactName: dealer.contactName,
        phone: dealer.phone,
        address: dealer.address,
        creditLimitPoisha: dealer.creditLimitPoisha,
      },
      openingBalancePoisha: dealer.openingBalancePoisha,
      closingBalancePoisha: running,
      rows,
    };
  }

  async listChallans(organizationId: string, businessId: string) {
    return this.prisma.client.dealerChallan.findMany({
      where: { organizationId, businessId },
      include: {
        dealer: {
          select: {
            id: true,
            code: true,
            businessName: true,
            contactName: true,
            phone: true,
            address: true,
            district: true,
          },
        },
        business: {
          select: { name: true, phone: true, address: true, invoicePrefix: true },
        },
        items: true,
      },
      orderBy: [{ challanDate: 'desc' }, { createdAt: 'desc' }],
      take: 150,
    });
  }

  /**
   * Issues a B2B Wholesale Delivery Challan / Invoice:
   * 1. Enforces credit limit (unless overrideCreditLimit is true)
   * 2. Deducts physical warehouse stock via FEFO/FIFO (`OUT_SALE`) & locks historical COGS
   * 3. Auto-posts balanced Double-Entry Journal (Dr 1110 B2B Receivable [+ Cash/Bank] / Cr 4020 Wholesale Revenue + Dr 5000 COGS / Cr 1220 Inventory)
   */
  async createChallan(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateDealerChallanDto,
  ) {
    const [biz, dealer, warehouse] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { invoicePrefix: true },
      }),
      this.prisma.client.dealer.findFirst({
        where: { id: dto.dealerId, organizationId: user.organizationId, businessId },
        include: {
          challans: {
            where: { status: { not: DealerChallanStatus.CANCELLED } },
            select: { totalPoisha: true },
          },
          payments: { select: { amountPoisha: true } },
        },
      }),
      this.inventory.getDefaultWarehouse(
        this.prisma.client,
        user.organizationId,
        businessId,
        dto.warehouseId,
      ),
    ]);

    if (!biz) throw new NotFoundException('Business not found.');
    if (!dealer) throw new NotFoundException('B2B Dealer not found.');

    const variantIds = [...new Set(dto.items.map((i) => i.variantId))];
    const variants = await this.prisma.client.productVariant.findMany({
      where: { id: { in: variantIds }, organizationId: user.organizationId, businessId },
      include: { product: { select: { name: true } } },
    });
    if (variants.length !== variantIds.length) {
      throw new BadRequestException('One or more SKUs were not found.');
    }
    const vMap = new Map(variants.map((v) => [v.id, v]));

    let subtotalPoisha = 0n;
    const preparedItems = dto.items.map((item) => {
      const v = vMap.get(item.variantId)!;
      const baseWholesale =
        v.wholesalePricePoisha > 0n ? v.wholesalePricePoisha : v.retailPricePoisha;
      const discounted =
        dealer.discountBps > 0
          ? baseWholesale - applyBasisPoints(baseWholesale, dealer.discountBps)
          : baseWholesale;
      const unitPricePoisha =
        item.unitPriceBdt !== undefined ? bdtToPoisha(item.unitPriceBdt) : discounted;
      const lineTotalPoisha = unitPricePoisha * BigInt(item.quantity);
      subtotalPoisha += lineTotalPoisha;

      return {
        variantId: v.id,
        sku: v.sku,
        title: `${v.product.name} (${v.variantName})`,
        quantity: item.quantity,
        unitPricePoisha,
        lineTotalPoisha,
      };
    });

    const discountPoisha = bdtToPoisha(dto.discountBdt ?? 0);
    const totalPoisha =
      subtotalPoisha > discountPoisha ? subtotalPoisha - discountPoisha : 0n;
    const requestedAdvance = bdtToPoisha(dto.advancePaidBdt ?? 0);
    const advancePaidPoisha =
      requestedAdvance > totalPoisha ? totalPoisha : requestedAdvance;
    const creditAdditionPoisha = totalPoisha - advancePaidPoisha;

    // Enforce credit limit check
    const currentOutstanding =
      dealer.openingBalancePoisha +
      dealer.challans.reduce((s, c) => s + c.totalPoisha, 0n) -
      dealer.payments.reduce((s, p) => s + p.amountPoisha, 0n);

    if (
      dealer.creditLimitPoisha > 0n &&
      !dto.overrideCreditLimit &&
      currentOutstanding + creditAdditionPoisha > dealer.creditLimitPoisha
    ) {
      throw new BadRequestException(
        `Credit limit exceeded for ${dealer.businessName}. Current Due: ${formatBdt(currentOutstanding)}, New Credit: ${formatBdt(creditAdditionPoisha)}, Limit: ${formatBdt(dealer.creditLimitPoisha)}.`,
      );
    }

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const challanNumber = `CHL-${biz.invoicePrefix}-${stamp}-${suffix}`;
    const challanDate = dto.challanDate ? new Date(dto.challanDate) : new Date();
    const payCode = dto.paymentAccountCode || '1010';

    const status: DealerChallanStatus =
      advancePaidPoisha >= totalPoisha && totalPoisha > 0n
        ? DealerChallanStatus.PAID
        : advancePaidPoisha > 0n
          ? DealerChallanStatus.PARTIAL_PAID
          : DealerChallanStatus.ISSUED;

    const created = await this.prisma.client.$transaction(async (tx) => {
      const deducted = await this.inventory.deductPhysicalStockInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        items: preparedItems.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
        })),
        movementType: 'OUT_SALE',
        wasReserved: false,
        referenceType: 'B2B_CHALLAN',
        referenceId: challanNumber,
        note: `B2B Challan ${challanNumber} (${dealer.businessName})`,
        actorUserId: user.id,
      });

      const challan = await tx.dealerChallan.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          challanNumber,
          dealerId: dealer.id,
          warehouseId: warehouse.id,
          challanDate,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          status,
          subtotalPoisha,
          discountPoisha,
          totalPoisha,
          paidPoisha: advancePaidPoisha,
          totalCogsPoisha: deducted.totalCogsPoisha,
          createdById: user.id,
          note: dto.note?.trim() || null,
          items: {
            create: preparedItems.map((i) => ({
              ...i,
              unitCostPoisha:
                deducted.perRequestedVariant.get(i.variantId)?.averageUnitCostPoisha ?? 0n,
            })),
          },
        },
        include: { items: true, dealer: { select: { businessName: true, code: true } } },
      });

      if (advancePaidPoisha > 0n) {
        await tx.dealerPayment.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            dealerId: dealer.id,
            challanId: challan.id,
            paymentDate: challanDate,
            amountPoisha: advancePaidPoisha,
            paymentAccountCode: payCode,
            referenceNo: challanNumber,
            note: `Immediate advance on ${challanNumber}`,
            createdById: user.id,
          },
        });
      }

      // Atomic Double-Entry Journal inside the same DB transaction
      const lines: BalancedJournalLineInput[] = [];
      if (totalPoisha > 0n) {
        if (advancePaidPoisha > 0n) {
          lines.push({
            accountCode: payCode,
            debitPoisha: advancePaidPoisha,
            creditPoisha: 0n,
            description: `B2B advance collected (${challanNumber})`,
          });
        }
        if (creditAdditionPoisha > 0n) {
          lines.push({
            accountCode: '1110',
            debitPoisha: creditAdditionPoisha,
            creditPoisha: 0n,
            description: `B2B Receivable: ${dealer.businessName} (${challanNumber})`,
          });
        }
        lines.push({
          accountCode: '4020',
          debitPoisha: 0n,
          creditPoisha: totalPoisha,
          description: `Wholesale B2B Revenue (${challanNumber})`,
        });
      }
      if (challan.totalCogsPoisha > 0n) {
        lines.push({
          accountCode: '5000',
          debitPoisha: challan.totalCogsPoisha,
          creditPoisha: 0n,
          description: `Historical Batch COGS (${challanNumber})`,
        });
        if (deducted.costByInventoryAccount.size > 0) {
          for (const [acctCode, creditPoisha] of deducted.costByInventoryAccount.entries()) {
            if (creditPoisha <= 0n) continue;
            lines.push({
              accountCode: acctCode,
              debitPoisha: 0n,
              creditPoisha,
              description: `Inventory dispatched (${challanNumber})`,
            });
          }
        } else {
          lines.push({
            accountCode: '1220',
            debitPoisha: 0n,
            creditPoisha: challan.totalCogsPoisha,
            description: `Finished Goods dispatched (${challanNumber})`,
          });
        }
      }

      if (lines.length >= 2) {
        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.B2B_SALE,
          sourceId: challan.id,
          entryDate: challanDate,
          description: `B2B Wholesale Challan ${challanNumber} — ${dealer.businessName}`,
          lines,
        });

        await tx.dealerChallan.update({
          where: { id: challan.id },
          data: { revenueJournalEntryId: journal.id },
        });
        return { ...challan, revenueJournalEntryId: journal.id };
      }

      return challan;
    });

    return created;
  }

  async recordDealerPayment(
    user: AuthenticatedUser,
    businessId: string,
    dealerId: string,
    dto: RecordDealerPaymentDto,
  ) {
    const dealer = await this.prisma.client.dealer.findFirst({
      where: { id: dealerId, organizationId: user.organizationId, businessId },
    });
    if (!dealer) throw new NotFoundException('B2B Dealer not found.');

    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const payCode = dto.paymentAccountCode || '1010';
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();

    return this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.B2B_PAYMENT,
        sourceId: dealer.id,
        entryDate: paymentDate,
        description: `B2B Collection from ${dealer.businessName}${dto.referenceNo ? ` (${dto.referenceNo})` : ''}`,
        lines: [
          {
            accountCode: payCode,
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: `Received via account ${payCode}`,
          },
          {
            accountCode: '1110',
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description: `B2B Receivable cleared (${dealer.businessName})`,
          },
        ],
      });

      const payment = await tx.dealerPayment.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          dealerId: dealer.id,
          challanId: dto.challanId || null,
          paymentDate,
          amountPoisha,
          paymentAccountCode: payCode,
          referenceNo: dto.referenceNo?.trim() || null,
          note: dto.note?.trim() || null,
          journalEntryId: journal.id,
          createdById: user.id,
        },
      });

      if (dto.challanId) {
        const ch = await tx.dealerChallan.findFirst({
          where: { id: dto.challanId, organizationId: user.organizationId, businessId },
        });
        if (ch) {
          const nextPaid = ch.paidPoisha + amountPoisha;
          await tx.dealerChallan.update({
            where: { id: ch.id },
            data: {
              paidPoisha: nextPaid,
              status:
                nextPaid >= ch.totalPoisha
                  ? DealerChallanStatus.PAID
                  : DealerChallanStatus.PARTIAL_PAID,
            },
          });
        }
      }

      return payment;
    });
  }
}
