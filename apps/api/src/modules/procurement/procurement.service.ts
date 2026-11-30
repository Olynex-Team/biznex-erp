import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  JournalSourceType,
  LandedCostMethod,
  PurchaseCurrency,
  PurchaseOrderStatus,
} from '@biznex/database';
import { BalancedJournalLineInput, bdtToPoisha } from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import { allocateLandedCosts } from './landed-cost.util';
import {
  CreatePurchaseOrderDto,
  CreateSupplierDto,
  ReceiveGrnDto,
  RecordSupplierPaymentDto,
} from './procurement.dto';

@Injectable()
export class ProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  // ==========================================================================
  // SUPPLIERS & PAYABLES LEDGER
  // ==========================================================================

  async listSuppliers(organizationId: string, businessId: string) {
    const suppliers = await this.prisma.client.supplier.findMany({
      where: { organizationId, businessId },
      include: {
        purchaseOrders: {
          select: {
            id: true,
            status: true,
            subtotalBdtPoisha: true,
            totalLandedCostPoisha: true,
            grns: {
              select: {
                totalGoodsBdtPoisha: true,
                totalLandedAddonPoisha: true,
              },
            },
          },
        },
        payments: {
          select: { amountPoisha: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return suppliers.map((s) => {
      let totalBilledPoisha = 0n;
      for (const po of s.purchaseOrders) {
        for (const grn of po.grns) {
          totalBilledPoisha += grn.totalGoodsBdtPoisha;
        }
      }
      const totalPaidPoisha = s.payments.reduce((acc, p) => acc + p.amountPoisha, 0n);
      const outstandingPayablePoisha =
        s.openingPayablePoisha + totalBilledPoisha - totalPaidPoisha;

      return {
        id: s.id,
        code: s.code,
        name: s.name,
        contactName: s.contactName,
        phone: s.phone,
        email: s.email,
        address: s.address,
        country: s.country,
        currency: s.currency,
        openingPayablePoisha: s.openingPayablePoisha,
        totalBilledPoisha,
        totalPaidPoisha,
        outstandingPayablePoisha,
        poCount: s.purchaseOrders.length,
        isActive: s.isActive,
        note: s.note,
      };
    });
  }

  async createSupplier(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateSupplierDto,
  ) {
    const code =
      dto.code?.trim().toUpperCase() ||
      `SUP-${randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await this.prisma.client.supplier.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        code,
        name: dto.name.trim(),
        contactName: dto.contactName?.trim() || null,
        phone: dto.phone?.trim() || null,
        email: dto.email?.trim() || null,
        address: dto.address?.trim() || null,
        country: dto.country?.trim() || 'Bangladesh',
        currency: dto.currency ?? PurchaseCurrency.BDT,
        openingPayablePoisha: bdtToPoisha(dto.openingPayableBdt ?? 0),
        note: dto.note?.trim() || null,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'SUPPLIER_CREATED',
      entityType: 'Supplier',
      entityId: created.id,
      after: { code: created.code, name: created.name, country: created.country },
    });

    return created;
  }

  async recordSupplierPayment(
    user: AuthenticatedUser,
    businessId: string,
    supplierId: string,
    dto: RecordSupplierPaymentDto,
  ) {
    const supplier = await this.prisma.client.supplier.findFirst({
      where: { id: supplierId, organizationId: user.organizationId, businessId },
    });
    if (!supplier) throw new NotFoundException('Supplier not found.');

    const amountPoisha = bdtToPoisha(dto.amountBdt);
    const payCode = dto.paymentAccountCode || '1010';
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();

    const journal = await this.ledger.postBalancedEntry({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      sourceType: JournalSourceType.SUPPLIER_PAYMENT,
      sourceId: supplier.id,
      entryDate: paymentDate,
      description: `Supplier Payment to ${supplier.name}${dto.referenceNo ? ` (${dto.referenceNo})` : ''}`,
      lines: [
        {
          accountCode: '2000',
          debitPoisha: amountPoisha,
          creditPoisha: 0n,
          description: `Accounts Payable settled (${supplier.name})`,
        },
        {
          accountCode: payCode,
          debitPoisha: 0n,
          creditPoisha: amountPoisha,
          description: `Paid via ${payCode}`,
        },
      ],
    });

    const payment = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.supplierPayment.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          supplierId: supplier.id,
          purchaseOrderId: dto.purchaseOrderId || null,
          paymentDate,
          amountPoisha,
          paymentAccountCode: payCode,
          referenceNo: dto.referenceNo?.trim() || null,
          note: dto.note?.trim() || null,
          journalEntryId: journal.id,
          createdById: user.id,
        },
      });

      if (dto.purchaseOrderId) {
        await tx.purchaseOrder.updateMany({
          where: { id: dto.purchaseOrderId, businessId },
          data: { paidPoisha: { increment: amountPoisha } },
        });
      }

      return created;
    });

    return payment;
  }

  // ==========================================================================
  // PURCHASE ORDERS WITH MULTI-CURRENCY & IMPORT LANDED COST ALLOCATION
  // ==========================================================================

  async listPurchaseOrders(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.purchaseOrder.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL'
          ? { status: status as PurchaseOrderStatus }
          : {}),
      },
      include: {
        supplier: { select: { id: true, code: true, name: true, country: true } },
        warehouse: { select: { id: true, name: true, code: true } },
        items: {
          include: {
            variant: {
              select: {
                id: true,
                sku: true,
                variantName: true,
                product: { select: { name: true, trackExpiry: true } },
              },
            },
          },
        },
        grns: {
          orderBy: { receivedDate: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createPurchaseOrder(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreatePurchaseOrderDto,
  ) {
    const [biz, supplier, warehouse] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { invoicePrefix: true },
      }),
      this.prisma.client.supplier.findFirst({
        where: {
          id: dto.supplierId,
          organizationId: user.organizationId,
          businessId,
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
    if (!supplier) throw new NotFoundException('Supplier not found.');

    const variantIds = [...new Set(dto.items.map((i) => i.variantId))];
    const variants = await this.prisma.client.productVariant.findMany({
      where: { id: { in: variantIds }, businessId, organizationId: user.organizationId },
      select: { id: true, weightGrams: true },
    });
    if (variants.length !== variantIds.length) {
      throw new BadRequestException('One or more product variants were not found.');
    }
    const weightLookup = new Map(variants.map((v) => [v.id, v.weightGrams ?? 0]));

    const currency = dto.currency ?? supplier.currency ?? PurchaseCurrency.BDT;
    const exchangeRatePoisha =
      currency === PurchaseCurrency.BDT
        ? 100
        : Math.max(1, Math.round((dto.exchangeRateBdt ?? 1) * 100));

    const freightCostPoisha = bdtToPoisha(dto.freightCostBdt ?? 0);
    const customsDutyPoisha = bdtToPoisha(dto.customsDutyBdt ?? 0);
    const localCarryingPoisha = bdtToPoisha(dto.localCarryingBdt ?? 0);
    const otherLandedPoisha = bdtToPoisha(dto.otherLandedBdt ?? 0);
    const totalLandedAddonPoisha =
      freightCostPoisha + customsDutyPoisha + localCarryingPoisha + otherLandedPoisha;
    const method = dto.landedAllocationMethod ?? LandedCostMethod.VALUE;

    const allocated = allocateLandedCosts({
      items: dto.items.map((item) => ({
        quantity: item.quantityOrdered,
        unitPriceForeignCents: Math.round(item.unitPriceForeign * 100),
        weightGrams: item.weightGrams ?? weightLookup.get(item.variantId) ?? 0,
      })),
      exchangeRatePoisha,
      totalLandedAddonPoisha,
      method,
    });

    const subtotalForeignCents = allocated.subtotalForeignCents;
    const subtotalBdtPoisha = allocated.subtotalBdtPoisha;

    const itemCreates = dto.items.map((item, idx) => {
      const line = allocated.lines[idx]!;
      return {
        variantId: item.variantId,
        quantityOrdered: item.quantityOrdered,
        unitPriceForeignCents: Math.round(item.unitPriceForeign * 100),
        unitPriceBdtPoisha: line.unitPriceBdtPoisha,
        allocatedLandedPerUnitPoisha: line.allocatedLandedPerUnitPoisha,
        finalLandedUnitCostPoisha: line.finalLandedUnitCostPoisha,
        weightGrams: item.weightGrams ?? weightLookup.get(item.variantId) ?? 0,
        expiresAt: item.expiresAt ? new Date(item.expiresAt) : null,
      };
    });

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const poNumber = `PO-${biz.invoicePrefix}-${stamp}-${suffix}`;

    const created = await this.prisma.client.purchaseOrder.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        poNumber,
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        status: PurchaseOrderStatus.ORDERED,
        currency,
        exchangeRatePoisha,
        subtotalForeignCents,
        subtotalBdtPoisha,
        freightCostPoisha,
        customsDutyPoisha,
        localCarryingPoisha,
        otherLandedPoisha,
        totalLandedCostPoisha: subtotalBdtPoisha + totalLandedAddonPoisha,
        landedAllocationMethod: method,
        landedPaymentAccount: dto.landedPaymentAccount || '1010',
        expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : null,
        createdById: user.id,
        note: dto.note?.trim() || null,
        items: { create: itemCreates },
      },
      include: {
        supplier: { select: { name: true, code: true } },
        items: { include: { variant: { select: { sku: true, variantName: true } } } },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'PurchaseOrder',
      entityId: created.id,
      after: {
        poNumber: created.poNumber,
        currency: created.currency,
        totalLandedCostPoisha: created.totalLandedCostPoisha,
      },
    });

    return created;
  }

  // ==========================================================================
  // GOODS RECEIPT NOTE (GRN) WITH QC & AUTO LANDED-COST DOUBLE-ENTRY POSTING
  // ==========================================================================

  async receiveGrn(
    user: AuthenticatedUser,
    businessId: string,
    poId: string,
    dto: ReceiveGrnDto,
  ) {
    const po = await this.prisma.client.purchaseOrder.findFirst({
      where: { id: poId, organizationId: user.organizationId, businessId },
      include: {
        supplier: { select: { name: true } },
        business: { select: { invoicePrefix: true } },
        items: { include: { variant: { select: { sku: true } } } },
      },
    });
    if (!po) throw new NotFoundException('Purchase order not found.');
    if (
      po.status === PurchaseOrderStatus.RECEIVED ||
      po.status === PurchaseOrderStatus.CANCELLED
    ) {
      throw new BadRequestException(`Purchase order is already ${po.status}.`);
    }

    const itemMap = new Map(po.items.map((i) => [i.id, i]));
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const grnNumber = `GRN-${po.business.invoicePrefix}-${stamp}-${suffix}`;
    const inventoryAccountCode = dto.inventoryAccountCode || '1220';

    const grnResult = await this.prisma.client.$transaction(async (tx) => {
      let totalGoodsBdtPoisha = 0n;
      let totalLandedAddonPoisha = 0n;
      let totalPassed = 0;
      let totalRejected = 0;

      for (const req of dto.items) {
        const line = itemMap.get(req.purchaseOrderItemId);
        if (!line) {
          throw new BadRequestException(
            `PO line item ${req.purchaseOrderItemId} does not belong to this PO.`,
          );
        }

        const rejected = req.qcRejectedQty ?? 0;
        const alreadyAccounted = line.quantityReceived + line.qcRejectedQuantity;
        const remaining = line.quantityOrdered - alreadyAccounted;
        if (req.qcPassedQty + rejected > remaining) {
          throw new BadRequestException(
            `Receiving qty (${req.qcPassedQty + rejected}) exceeds remaining ordered qty (${remaining}) for SKU ${line.variant.sku}.`,
          );
        }

        if (req.qcPassedQty > 0) {
          const lineGoods = line.unitPriceBdtPoisha * BigInt(req.qcPassedQty);
          const lineLanded =
            line.allocatedLandedPerUnitPoisha * BigInt(req.qcPassedQty);
          totalGoodsBdtPoisha += lineGoods;
          totalLandedAddonPoisha += lineLanded;
          totalPassed += req.qcPassedQty;

          await this.inventory.receiveBatchInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: po.warehouseId,
            variantId: line.variantId,
            quantity: req.qcPassedQty,
            unitCostPoisha: line.finalLandedUnitCostPoisha,
            batchCode: `${grnNumber}-${line.variant.sku}`,
            sourceType: 'PURCHASE',
            movementType: 'IN_RECEIPT',
            expiresAt: req.expiresAt ? new Date(req.expiresAt) : line.expiresAt,
            referenceType: 'PURCHASE_GRN',
            referenceId: po.id,
            note: `GRN ${grnNumber} (${po.poNumber} · ${po.supplier.name})`,
            actorUserId: user.id,
          });
        }

        totalRejected += rejected;

        if (req.qcPassedQty > 0 || rejected > 0) {
          await tx.purchaseOrderItem.update({
            where: { id: line.id },
            data: {
              quantityReceived: { increment: req.qcPassedQty },
              qcRejectedQuantity: { increment: rejected },
            },
          });
        }
      }

      if (totalPassed === 0 && totalRejected === 0) {
        throw new BadRequestException('Provide at least one received or rejected unit.');
      }

      const totalInventoryValPoisha = totalGoodsBdtPoisha + totalLandedAddonPoisha;

      const grn = await tx.goodsReceiptNote.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          grnNumber,
          purchaseOrderId: po.id,
          warehouseId: po.warehouseId,
          totalGoodsBdtPoisha,
          totalLandedAddonPoisha,
          totalInventoryValPoisha,
          receivedQuantity: totalPassed,
          rejectedQuantity: totalRejected,
          inventoryAccountCode,
          receivedById: user.id,
          note: dto.note?.trim() || null,
        },
      });

      const refreshedItems = await tx.purchaseOrderItem.findMany({
        where: { purchaseOrderId: po.id },
      });
      const allDone = refreshedItems.every(
        (i) => i.quantityReceived + i.qcRejectedQuantity >= i.quantityOrdered,
      );

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: allDone
            ? PurchaseOrderStatus.RECEIVED
            : PurchaseOrderStatus.PARTIAL_RECEIVED,
          ...(allDone ? { receivedAt: new Date() } : {}),
        },
      });

      return grn;
    });

    // Post balanced Double-Entry Journal for GRN
    if (grnResult.totalInventoryValPoisha > 0n) {
      const lines: BalancedJournalLineInput[] = [
        {
          accountCode: inventoryAccountCode,
          debitPoisha: grnResult.totalInventoryValPoisha,
          creditPoisha: 0n,
          description: `Inventory received (${grnNumber} / ${po.poNumber})`,
        },
      ];

      if (po.landedPaymentAccount === '2000') {
        lines.push({
          accountCode: '2000',
          debitPoisha: 0n,
          creditPoisha: grnResult.totalInventoryValPoisha,
          description: `Supplier AP + landed costs (${po.supplier.name})`,
        });
      } else {
        if (grnResult.totalGoodsBdtPoisha > 0n) {
          lines.push({
            accountCode: '2000',
            debitPoisha: 0n,
            creditPoisha: grnResult.totalGoodsBdtPoisha,
            description: `Supplier AP (${po.supplier.name} · ${po.poNumber})`,
          });
        }
        if (grnResult.totalLandedAddonPoisha > 0n) {
          lines.push({
            accountCode: po.landedPaymentAccount || '1010',
            debitPoisha: 0n,
            creditPoisha: grnResult.totalLandedAddonPoisha,
            description: `Import freight/customs/carrying (${po.poNumber})`,
          });
        }
      }

      const journal = await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.PURCHASE_GRN,
        sourceId: grnResult.id,
        description: `Goods Receipt ${grnNumber} (${po.poNumber} · ${po.supplier.name})`,
        lines,
      });

      await this.prisma.client.goodsReceiptNote.update({
        where: { id: grnResult.id },
        data: { journalEntryId: journal.id },
      });
    }

    return grnResult;
  }

  /**
   * Raw material & purchased SKU cost inflation tracker across historical Purchase Orders.
   */
  async getMaterialPriceHistory(organizationId: string, businessId: string) {
    const poItems = await this.prisma.client.purchaseOrderItem.findMany({
      where: {
        purchaseOrder: {
          organizationId,
          businessId,
          status: { not: PurchaseOrderStatus.CANCELLED },
        },
      },
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            product: { select: { name: true } },
          },
        },
        purchaseOrder: {
          select: {
            poNumber: true,
            currency: true,
            createdAt: true,
            supplier: { select: { name: true } },
          },
        },
      },
      orderBy: { purchaseOrder: { createdAt: 'desc' } },
      take: 300,
    });

    const grouped = new Map<
      string,
      {
        variantId: string;
        sku: string;
        productName: string;
        variantName: string;
        latestUnitCostPoisha: bigint;
        previousUnitCostPoisha: bigint | null;
        priceChangePct: number | null;
        history: Array<{
          poNumber: string;
          supplierName: string;
          currency: string;
          date: Date;
          quantityOrdered: number;
          unitPriceBdtPoisha: bigint;
          finalLandedUnitCostPoisha: bigint;
        }>;
      }
    >();

    for (const item of poItems) {
      const existing = grouped.get(item.variantId);
      const entry = {
        poNumber: item.purchaseOrder.poNumber,
        supplierName: item.purchaseOrder.supplier.name,
        currency: item.purchaseOrder.currency,
        date: item.purchaseOrder.createdAt,
        quantityOrdered: item.quantityOrdered,
        unitPriceBdtPoisha: item.unitPriceBdtPoisha,
        finalLandedUnitCostPoisha: item.finalLandedUnitCostPoisha,
      };
      if (!existing) {
        grouped.set(item.variantId, {
          variantId: item.variantId,
          sku: item.variant.sku,
          productName: item.variant.product.name,
          variantName: item.variant.variantName,
          latestUnitCostPoisha: item.finalLandedUnitCostPoisha,
          previousUnitCostPoisha: null,
          priceChangePct: null,
          history: [entry],
        });
      } else {
        if (existing.previousUnitCostPoisha === null) {
          existing.previousUnitCostPoisha = item.finalLandedUnitCostPoisha;
          if (item.finalLandedUnitCostPoisha > 0n) {
            const diff = existing.latestUnitCostPoisha - item.finalLandedUnitCostPoisha;
            existing.priceChangePct =
              Number((diff * 10000n) / item.finalLandedUnitCostPoisha) / 100;
          }
        }
        if (existing.history.length < 10) {
          existing.history.push(entry);
        }
      }
    }

    return [...grouped.values()];
  }
}
