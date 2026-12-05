import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ApprovalStatus,
  JournalSourceType,
  LandedCostMethod,
  PurchaseCurrency,
  PurchaseOrderStatus,
} from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  parseOperationalSettings,
  poishaToBdt,
  toStoredQty,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import { allocateLandedCosts } from './landed-cost.util';
import {
  CreatePurchaseOrderDto,
  CreatePurchaseReturnDto,
  CreateSupplierDto,
  QuickPurchaseDto,
  ReceiveGrnDto,
  RecordSupplierPaymentDto,
  RejectPurchaseOrderDto,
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
            returnedPoisha: true,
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
      let totalReturnedPoisha = 0n;
      for (const po of s.purchaseOrders) {
        totalReturnedPoisha += po.returnedPoisha;
        for (const grn of po.grns) {
          totalBilledPoisha += grn.totalGoodsBdtPoisha;
        }
      }
      const totalPaidPoisha = s.payments.reduce((acc, p) => acc + p.amountPoisha, 0n);
      const outstandingPayablePoisha =
        s.openingPayablePoisha + totalBilledPoisha - totalReturnedPoisha - totalPaidPoisha;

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
        totalReturnedPoisha,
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

    const payment = await this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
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
          where: { id: dto.purchaseOrderId, organizationId: user.organizationId, businessId },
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
        purchaseReturns: {
          orderBy: { returnDate: 'desc' },
          include: {
            items: {
              include: { variant: { select: { sku: true, variantName: true } } },
            },
          },
        },
        approvedBy: { select: { fullName: true } },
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
        select: { invoicePrefix: true, operationalSettings: true },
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

    const totalLandedCostPoisha = subtotalBdtPoisha + totalLandedAddonPoisha;
    const opSettings = parseOperationalSettings(biz.operationalSettings);
    const poThresholdBdt = opSettings.poApprovalThresholdBdt || 0;
    const requiresApproval =
      poThresholdBdt > 0 &&
      poishaToBdt(totalLandedCostPoisha) > poThresholdBdt &&
      !user.isSuperAdmin;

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
        totalLandedCostPoisha,
        landedAllocationMethod: method,
        landedPaymentAccount: dto.landedPaymentAccount || '1010',
        attachmentUrl: dto.attachmentUrl?.trim() || null,
        approvalStatus: requiresApproval
          ? ApprovalStatus.PENDING_APPROVAL
          : ApprovalStatus.APPROVED,
        ...(requiresApproval
          ? {}
          : { approvedById: user.id, approvedAt: new Date() }),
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
        items: {
          include: {
            variant: {
              select: {
                sku: true,
                quantityScale: true,
                product: { select: { inventoryAccountCode: true } },
              },
            },
          },
        },
      },
    });
    if (!po) throw new NotFoundException('Purchase order not found.');
    if (po.approvalStatus !== ApprovalStatus.APPROVED) {
      throw new BadRequestException(
        `Purchase order ${po.poNumber} requires management approval before receiving stock (status: ${po.approvalStatus}).`,
      );
    }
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
    const explicitInventoryAccount = dto.inventoryAccountCode?.trim() || null;

    const grnResult = await this.prisma.client.$transaction(async (tx) => {
      let totalGoodsBdtPoisha = 0n;
      let totalLandedAddonPoisha = 0n;
      let totalPassed = 0;
      let totalRejected = 0;
      const debitByInventoryAccount = new Map<string, bigint>();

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

          const itemAccountCode =
            explicitInventoryAccount ||
            line.variant.product.inventoryAccountCode ||
            '1220';
          debitByInventoryAccount.set(
            itemAccountCode,
            (debitByInventoryAccount.get(itemAccountCode) ?? 0n) +
              lineGoods +
              lineLanded,
          );

          const storedQty = toStoredQty(
            req.qcPassedQty,
            line.variant.quantityScale,
          );

          await this.inventory.receiveBatchInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: po.warehouseId,
            variantId: line.variantId,
            quantity: storedQty,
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
      const primaryInventoryAccountCode =
        explicitInventoryAccount ||
        [...debitByInventoryAccount.keys()][0] ||
        '1220';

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
          inventoryAccountCode: primaryInventoryAccountCode,
          attachmentUrl: dto.attachmentUrl?.trim() || null,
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

      // Atomic Double-Entry Journal inside the same DB transaction
      if (totalInventoryValPoisha > 0n) {
        const lines: BalancedJournalLineInput[] = [];
        for (const [accountCode, debitPoisha] of debitByInventoryAccount.entries()) {
          if (debitPoisha <= 0n) continue;
          lines.push({
            accountCode,
            debitPoisha,
            creditPoisha: 0n,
            description: `Inventory received (${grnNumber} / ${po.poNumber})`,
          });
        }

        if (po.landedPaymentAccount === '2000') {
          lines.push({
            accountCode: '2000',
            debitPoisha: 0n,
            creditPoisha: totalInventoryValPoisha,
            description: `Supplier AP + landed costs (${po.supplier.name})`,
          });
        } else {
          if (totalGoodsBdtPoisha > 0n) {
            lines.push({
              accountCode: '2000',
              debitPoisha: 0n,
              creditPoisha: totalGoodsBdtPoisha,
              description: `Supplier AP (${po.supplier.name} · ${po.poNumber})`,
            });
          }
          if (totalLandedAddonPoisha > 0n) {
            lines.push({
              accountCode: po.landedPaymentAccount || '1010',
              debitPoisha: 0n,
              creditPoisha: totalLandedAddonPoisha,
              description: `Import freight/customs/carrying (${po.poNumber})`,
            });
          }
        }

        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PURCHASE_GRN,
          sourceId: grn.id,
          description: `Goods Receipt ${grnNumber} (${po.poNumber} · ${po.supplier.name})`,
          lines,
        });

        return tx.goodsReceiptNote.update({
          where: { id: grn.id },
          data: { journalEntryId: journal.id },
        });
      }

      return grn;
    });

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

  // ==========================================================================
  // P2: PO APPROVAL WORKFLOW & PURCHASE RETURN DEBIT NOTES
  // ==========================================================================

  async approvePurchaseOrder(
    user: AuthenticatedUser,
    businessId: string,
    poId: string,
  ) {
    const po = await this.prisma.client.purchaseOrder.findFirst({
      where: { id: poId, organizationId: user.organizationId, businessId },
    });
    if (!po) throw new NotFoundException('Purchase order not found.');
    if (po.approvalStatus !== ApprovalStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `PO ${po.poNumber} is already ${po.approvalStatus}.`,
      );
    }

    const updated = await this.prisma.client.purchaseOrder.update({
      where: { id: po.id },
      data: {
        approvalStatus: ApprovalStatus.APPROVED,
        approvedById: user.id,
        approvedAt: new Date(),
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PURCHASE_ORDER_APPROVED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      after: { poNumber: po.poNumber, approvalStatus: ApprovalStatus.APPROVED },
    });

    return updated;
  }

  async rejectPurchaseOrder(
    user: AuthenticatedUser,
    businessId: string,
    poId: string,
    dto: RejectPurchaseOrderDto,
  ) {
    const po = await this.prisma.client.purchaseOrder.findFirst({
      where: { id: poId, organizationId: user.organizationId, businessId },
    });
    if (!po) throw new NotFoundException('Purchase order not found.');
    if (po.approvalStatus !== ApprovalStatus.PENDING_APPROVAL) {
      throw new BadRequestException(
        `Only PENDING_APPROVAL purchase orders can be rejected (current: ${po.approvalStatus}).`,
      );
    }

    const updated = await this.prisma.client.purchaseOrder.update({
      where: { id: po.id },
      data: {
        approvalStatus: ApprovalStatus.REJECTED,
        status: PurchaseOrderStatus.CANCELLED,
        approvedById: user.id,
        approvedAt: new Date(),
        rejectedReason: dto.reason.trim(),
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PURCHASE_ORDER_REJECTED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      after: { poNumber: po.poNumber, rejectedReason: updated.rejectedReason },
    });

    return updated;
  }

  async listPurchaseReturns(organizationId: string, businessId: string) {
    return this.prisma.client.purchaseReturn.findMany({
      where: { organizationId, businessId },
      include: {
        supplier: { select: { id: true, name: true, code: true } },
        purchaseOrder: { select: { id: true, poNumber: true } },
        warehouse: { select: { id: true, name: true, code: true } },
        createdBy: { select: { fullName: true } },
        items: {
          include: {
            variant: {
              select: {
                id: true,
                sku: true,
                variantName: true,
                stockUnit: true,
                product: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: [{ returnDate: 'desc' }, { createdAt: 'desc' }],
      take: 150,
    });
  }

  /**
   * P2 Purchase Return Debit Note:
   * Atomically deducts returned raw/finished stock from warehouse (respecting quantityScale)
   * and posts Dr 2000 Supplier AP / Cr Inventory (1200/1220/1230/1250) + 5000 variance if any.
   */
  async createPurchaseReturn(
    user: AuthenticatedUser,
    businessId: string,
    poId: string,
    dto: CreatePurchaseReturnDto,
  ) {
    const po = await this.prisma.client.purchaseOrder.findFirst({
      where: { id: poId, organizationId: user.organizationId, businessId },
      include: {
        supplier: { select: { id: true, name: true } },
        business: { select: { invoicePrefix: true } },
        items: {
          include: {
            variant: {
              select: {
                id: true,
                sku: true,
                quantityScale: true,
                product: { select: { inventoryAccountCode: true } },
              },
            },
          },
        },
      },
    });
    if (!po) throw new NotFoundException('Purchase order not found.');
    if (po.status === PurchaseOrderStatus.ORDERED) {
      throw new BadRequestException(
        'Cannot issue a Purchase Return Debit Note before goods are received via GRN.',
      );
    }

    const variantById = new Map(po.items.map((i) => [i.variantId, i.variant]));
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const returnNumber = `DN-${po.business.invoicePrefix}-${stamp}-${suffix}`;
    const returnDate = dto.returnDate ? new Date(dto.returnDate) : new Date();

    const preparedItems = dto.items.map((item) => {
      const variant = variantById.get(item.variantId);
      if (!variant) {
        throw new BadRequestException(
          `Variant ${item.variantId} is not part of Purchase Order ${po.poNumber}.`,
        );
      }
      const scale = Math.max(1, variant.quantityScale || 1);
      const storedQuantity = toStoredQty(item.quantityReturned, scale);
      if (storedQuantity <= 0) {
        throw new BadRequestException('Returned quantity must be positive.');
      }
      const unitCreditPoisha = bdtToPoisha(item.unitCreditBdt);
      // lineCreditPoisha = round(unitCreditPoisha * quantityReturned)
      const lineCreditPoisha = BigInt(
        Math.round(Number(unitCreditPoisha) * item.quantityReturned),
      );
      return {
        variantId: variant.id,
        sku: variant.sku,
        quantityReturned: item.quantityReturned,
        storedQuantity,
        unitCreditPoisha,
        lineCreditPoisha,
      };
    });

    const totalCreditPoisha = preparedItems.reduce(
      (sum, i) => sum + i.lineCreditPoisha,
      0n,
    );

    const createdReturn = await this.prisma.client.$transaction(async (tx) => {
      const deduction = await this.inventory.deductPhysicalStockInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: po.warehouseId,
        items: preparedItems.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantityReturned,
        })),
        movementType: 'ADJUSTMENT_SUB',
        wasReserved: false,
        referenceType: 'PURCHASE_RETURN',
        referenceId: returnNumber,
        note: `Purchase Return Debit Note ${returnNumber} (${po.poNumber}): ${dto.reason.trim()}`,
        actorUserId: user.id,
      });

      const totalInventoryCostPoisha = deduction.totalCogsPoisha;

      const lines: BalancedJournalLineInput[] = [];
      if (totalCreditPoisha > 0n) {
        lines.push({
          accountCode: '2000',
          debitPoisha: totalCreditPoisha,
          creditPoisha: 0n,
          description: `Debit Note ${returnNumber} reducing AP (${po.supplier.name})`,
        });
      }

      if (deduction.costByInventoryAccount.size > 0) {
        for (const [acctCode, costPoisha] of deduction.costByInventoryAccount.entries()) {
          if (costPoisha <= 0n) continue;
          lines.push({
            accountCode: acctCode,
            debitPoisha: 0n,
            creditPoisha: costPoisha,
            description: `Returned stock removed from ${acctCode} (${returnNumber})`,
          });
        }
      } else if (totalInventoryCostPoisha > 0n) {
        lines.push({
          accountCode: '1200',
          debitPoisha: 0n,
          creditPoisha: totalInventoryCostPoisha,
          description: `Returned stock removed (${returnNumber})`,
        });
      }

      // Route any supplier credit vs FIFO inventory book-cost variance cleanly to 5000
      if (totalCreditPoisha > totalInventoryCostPoisha) {
        lines.push({
          accountCode: '5000',
          debitPoisha: 0n,
          creditPoisha: totalCreditPoisha - totalInventoryCostPoisha,
          description: `Purchase return price variance credit (${returnNumber})`,
        });
      } else if (totalInventoryCostPoisha > totalCreditPoisha) {
        lines.push({
          accountCode: '5000',
          debitPoisha: totalInventoryCostPoisha - totalCreditPoisha,
          creditPoisha: 0n,
          description: `Purchase return price variance loss (${returnNumber})`,
        });
      }

      let journalEntryId: string | null = null;
      if (lines.length >= 2) {
        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          entryDate: returnDate,
          sourceType: JournalSourceType.PURCHASE_GRN,
          sourceId: po.id,
          description: `Purchase Return Debit Note ${returnNumber} (${po.poNumber} · ${po.supplier.name})`,
          lines,
        });
        journalEntryId = journal.id;
      }

      const pr = await tx.purchaseReturn.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          returnNumber,
          purchaseOrderId: po.id,
          supplierId: po.supplierId,
          warehouseId: po.warehouseId,
          returnDate,
          totalCreditPoisha,
          totalInventoryCostPoisha,
          reason: dto.reason.trim(),
          attachmentUrl: dto.attachmentUrl?.trim() || null,
          note: dto.note?.trim() || null,
          journalEntryId,
          createdById: user.id,
          items: {
            create: preparedItems.map((i) => ({
              variantId: i.variantId,
              quantityReturned: i.quantityReturned,
              storedQuantity: i.storedQuantity,
              unitCreditPoisha: i.unitCreditPoisha,
              lineCreditPoisha: i.lineCreditPoisha,
              inventoryCostPoisha:
                deduction.perRequestedVariant.get(i.variantId)?.totalCostPoisha ?? 0n,
            })),
          },
        },
        include: {
          supplier: { select: { name: true, code: true } },
          items: { include: { variant: { select: { sku: true, variantName: true } } } },
        },
      });

      if (totalCreditPoisha > 0n) {
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: { returnedPoisha: { increment: totalCreditPoisha } },
        });
      }

      return pr;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PURCHASE_RETURN_CREATED',
      entityType: 'PurchaseReturn',
      entityId: createdReturn.id,
      after: {
        returnNumber: createdReturn.returnNumber,
        poNumber: po.poNumber,
        totalCreditPoisha: createdReturn.totalCreditPoisha,
        totalInventoryCostPoisha: createdReturn.totalInventoryCostPoisha,
      },
    });

    return createdReturn;
  }

  /**
   * UX-2: 1-Screen Simple BD Quick Purchase:
   * Atomically resolves or creates Supplier + creates Purchase Order + auto-receives StockBatches
   * into each item's GL bucket (1200/1220/1230/1250) + posts optional immediate payment (Cash/Bank/MFS)
   * leaving any unpaid balance cleanly in Supplier Due (Baki / Account 2000).
   */
  async quickPurchase(
    user: AuthenticatedUser,
    businessId: string,
    dto: QuickPurchaseDto,
  ) {
    const [biz, defaultWh] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { id: true, invoicePrefix: true },
      }),
      this.prisma.client.warehouse.findFirst({
        where: { organizationId: user.organizationId, businessId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true },
      }),
    ]);

    if (!biz) throw new NotFoundException('Business workspace not found.');
    if (!defaultWh) throw new BadRequestException('No warehouse configured for this business.');

    const variantIds = [...new Set(dto.items.map((i) => i.variantId))];
    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        id: { in: variantIds },
      },
      include: {
        product: { select: { name: true, inventoryAccountCode: true } },
      },
    });
    const variantById = new Map(variants.map((v) => [v.id, v]));
    for (const req of dto.items) {
      if (!variantById.has(req.variantId)) {
        throw new BadRequestException(`Catalog item ${req.variantId} not found.`);
      }
    }

    const purchaseDate = dto.purchaseDate ? new Date(dto.purchaseDate) : new Date();
    const stamp = purchaseDate.toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const poNumber = `PO-${biz.invoicePrefix}-${stamp}-${suffix}`;
    const grnNumber = `GRN-${biz.invoicePrefix}-${stamp}-${suffix}`;

    const payAccountCode = ['1000', '1010', '1020'].includes(
      dto.paymentAccountCode || '',
    )
      ? dto.paymentAccountCode!
      : '1000';

    const result = await this.prisma.client.$transaction(async (tx) => {
      // 1. Resolve or auto-create Supplier
      let supplierId = dto.supplierId?.trim() || '';
      let supplierName = dto.supplierName?.trim() || 'Walk-in / Cash Supplier';

      if (supplierId) {
        const found = await tx.supplier.findFirst({
          where: { id: supplierId, organizationId: user.organizationId, businessId },
          select: { id: true, name: true },
        });
        if (!found) throw new NotFoundException('Selected supplier not found.');
        supplierName = found.name;
      } else {
        const existingByName = await tx.supplier.findFirst({
          where: {
            organizationId: user.organizationId,
            businessId,
            name: { equals: supplierName, mode: 'insensitive' },
          },
          select: { id: true, name: true },
        });
        if (existingByName) {
          supplierId = existingByName.id;
          supplierName = existingByName.name;
        } else {
          const supCode = `SUP-${randomBytes(2).toString('hex').toUpperCase()}`;
          const createdSup = await tx.supplier.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              code: supCode,
              name: supplierName,
              phone: dto.supplierPhone?.trim() || null,
              country: 'Bangladesh',
              currency: PurchaseCurrency.BDT,
              openingPayablePoisha: 0n,
            },
            select: { id: true, name: true },
          });
          supplierId = createdSup.id;
          supplierName = createdSup.name;
        }
      }

      // 2. Prepare exact integer-poisha line costs & stock quantities
      let totalGoodsPoisha = 0n;
      let totalBaseUnits = 0;
      const debitByInventoryAccount = new Map<string, bigint>();
      const prepared = dto.items.map((req) => {
        const v = variantById.get(req.variantId)!;
        const multiplier =
          req.buyInPacks && v.purchaseUnitMultiplier > 1
            ? v.purchaseUnitMultiplier
            : 1;
        const baseDisplayQty = Math.max(1, Math.round(req.quantity * multiplier));
        const storedQty = toStoredQty(baseDisplayQty, v.quantityScale);

        let unitCostPoisha: bigint;
        if (req.lineTotalBdt !== undefined && req.lineTotalBdt > 0) {
          const rawTotal = bdtToPoisha(req.lineTotalBdt);
          unitCostPoisha = rawTotal / BigInt(baseDisplayQty);
        } else {
          unitCostPoisha = bdtToPoisha(req.unitCostBdt ?? 0);
        }
        const lineTotalPoisha = unitCostPoisha * BigInt(baseDisplayQty);
        totalGoodsPoisha += lineTotalPoisha;
        totalBaseUnits += baseDisplayQty;

        const invAcct = v.product.inventoryAccountCode || '1220';
        debitByInventoryAccount.set(
          invAcct,
          (debitByInventoryAccount.get(invAcct) ?? 0n) + lineTotalPoisha,
        );

        return {
          variant: v,
          baseDisplayQty,
          storedQty,
          unitCostPoisha,
          lineTotalPoisha,
          expiresAt: req.expiresAt ? new Date(req.expiresAt) : null,
        };
      });

      const requestedPaidPoisha = bdtToPoisha(dto.paidNowBdt ?? 0);
      if (requestedPaidPoisha > totalGoodsPoisha) {
        throw new BadRequestException(
          'Paid Now amount cannot exceed the total purchase bill.',
        );
      }

      // 3. Create auto-received PO
      const po = await tx.purchaseOrder.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          poNumber,
          supplierId,
          warehouseId: defaultWh.id,
          status: PurchaseOrderStatus.RECEIVED,
          approvalStatus: ApprovalStatus.APPROVED,
          approvedById: user.id,
          approvedAt: purchaseDate,
          currency: PurchaseCurrency.BDT,
          exchangeRatePoisha: 100,
          subtotalForeignCents: Number(totalGoodsPoisha),
          subtotalBdtPoisha: totalGoodsPoisha,
          totalLandedCostPoisha: totalGoodsPoisha,
          landedPaymentAccount: '2000',
          receivedAt: purchaseDate,
          note: dto.note?.trim() || `Quick Purchase from ${supplierName}`,
          createdById: user.id,
          items: {
            create: prepared.map((p) => ({
              variantId: p.variant.id,
              quantityOrdered: p.baseDisplayQty,
              quantityReceived: p.baseDisplayQty,
              qcRejectedQuantity: 0,
              unitPriceForeignCents: Number(p.unitCostPoisha),
              unitPriceBdtPoisha: p.unitCostPoisha,
              allocatedLandedPerUnitPoisha: 0n,
              finalLandedUnitCostPoisha: p.unitCostPoisha,
              lineTotalBdtPoisha: p.lineTotalPoisha,
              expiresAt: p.expiresAt,
            })),
          },
        },
      });

      // 4. Receive StockBatches atomically
      for (const p of prepared) {
        await this.inventory.receiveBatchInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          warehouseId: defaultWh.id,
          variantId: p.variant.id,
          quantity: p.storedQty,
          unitCostPoisha: p.unitCostPoisha,
          batchCode: `${grnNumber}-${p.variant.sku}`,
          sourceType: 'PURCHASE',
          movementType: 'IN_RECEIPT',
          expiresAt: p.expiresAt,
          referenceType: 'PURCHASE_GRN',
          referenceId: po.id,
          note: `Quick Purchase ${poNumber} (${supplierName})`,
          actorUserId: user.id,
        });
      }

      const primaryInvAcct = [...debitByInventoryAccount.keys()][0] || '1220';
      const grn = await tx.goodsReceiptNote.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          grnNumber,
          purchaseOrderId: po.id,
          warehouseId: defaultWh.id,
          totalGoodsBdtPoisha: totalGoodsPoisha,
          totalLandedAddonPoisha: 0n,
          totalInventoryValPoisha: totalGoodsPoisha,
          receivedQuantity: totalBaseUnits,
          rejectedQuantity: 0,
          inventoryAccountCode: primaryInvAcct,
          receivedById: user.id,
          note: dto.note?.trim() || `Quick Purchase (${supplierName})`,
        },
      });

      // 5. Post balanced Inventory + AP journal
      if (totalGoodsPoisha > 0n) {
        const grnLines: BalancedJournalLineInput[] = [];
        for (const [acct, amt] of debitByInventoryAccount.entries()) {
          if (amt <= 0n) continue;
          grnLines.push({
            accountCode: acct,
            debitPoisha: amt,
            creditPoisha: 0n,
            description: `Purchase received (${poNumber} · ${supplierName})`,
          });
        }
        grnLines.push({
          accountCode: '2000',
          debitPoisha: 0n,
          creditPoisha: totalGoodsPoisha,
          description: `Supplier bill (${supplierName} · ${poNumber})`,
        });

        const grnJe = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          entryDate: purchaseDate,
          sourceType: JournalSourceType.PURCHASE_GRN,
          sourceId: grn.id,
          description: `Quick Purchase ${poNumber} (${supplierName})`,
          lines: grnLines,
        });

        await tx.goodsReceiptNote.update({
          where: { id: grn.id },
          data: { journalEntryId: grnJe.id },
        });
      }

      // 6. Optional immediate payment (Dr 2000 AP / Cr Cash/Bank/MFS)
      if (requestedPaidPoisha > 0n) {
        const payJe = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          entryDate: purchaseDate,
          sourceType: JournalSourceType.SUPPLIER_PAYMENT,
          sourceId: po.id,
          description: `Purchase payment to ${supplierName} (${poNumber})`,
          lines: [
            {
              accountCode: '2000',
              debitPoisha: requestedPaidPoisha,
              creditPoisha: 0n,
              description: `Paid ${supplierName} (${poNumber})`,
            },
            {
              accountCode: payAccountCode,
              debitPoisha: 0n,
              creditPoisha: requestedPaidPoisha,
              description: `Payment via ${payAccountCode}`,
            },
          ],
        });

        await tx.supplierPayment.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            supplierId,
            purchaseOrderId: po.id,
            amountPoisha: requestedPaidPoisha,
            paymentAccountCode: payAccountCode,
            paymentDate: purchaseDate,
            referenceNo: poNumber,
            note: dto.note?.trim() || `Paid at purchase (${poNumber})`,
            journalEntryId: payJe.id,
            createdById: user.id,
          },
        });
      }

      const remainingDuePoisha = totalGoodsPoisha - requestedPaidPoisha;
      return {
        po,
        grn,
        supplierId,
        supplierName,
        totalGoodsPoisha,
        paidNowPoisha: requestedPaidPoisha,
        remainingDuePoisha,
      };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'QUICK_PURCHASE_RECORDED',
      entityType: 'PurchaseOrder',
      entityId: result.po.id,
      after: {
        poNumber: result.po.poNumber,
        supplierName: result.supplierName,
        totalGoodsPoisha: result.totalGoodsPoisha,
        paidNowPoisha: result.paidNowPoisha,
        remainingDuePoisha: result.remainingDuePoisha,
      },
    });

    return result;
  }
}
