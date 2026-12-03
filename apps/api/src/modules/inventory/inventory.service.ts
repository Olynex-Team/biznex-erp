import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  JournalSourceType,
  Prisma,
  StockMovementType,
} from '@biznex/database';
import {
  bdtToPoisha,
  calculateScaledCostPoisha,
  convertPurchasePacksToBaseQty,
  fromStoredQty,
  toStoredQty,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import {
  AdjustStockDto,
  CreateWarehouseDto,
  CycleCountAuditDto,
  ReceiveStockDto,
  StockAdjustmentActionDto,
  TransferStockDto,
} from './inventory.dto';

export interface VariantQuantityRequest {
  variantId: string;
  quantity: number;
}

export interface DeductedVariantCost {
  variantId: string;
  quantity: number;
  totalCostPoisha: bigint;
  averageUnitCostPoisha: bigint;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
  ) {}

  async getDefaultWarehouse(
    tx: Prisma.TransactionClient | typeof this.prisma.client,
    organizationId: string,
    businessId: string,
    warehouseId?: string,
  ) {
    const wh = warehouseId
      ? await tx.warehouse.findFirst({
          where: { id: warehouseId, organizationId, businessId, isActive: true },
        })
      : await tx.warehouse.findFirst({
          where: { organizationId, businessId, isActive: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });

    if (!wh) {
      throw new NotFoundException('Active warehouse not found for this business.');
    }
    return wh;
  }

  /**
   * Explodes Virtual Bundle SKUs into their component SKUs for accurate reservation & stock deduction.
   */
  async expandToPhysicalVariants(
    tx: Prisma.TransactionClient | typeof this.prisma.client,
    businessId: string,
    items: VariantQuantityRequest[],
  ): Promise<Map<string, number>> {
    const variantIds = [...new Set(items.map((i) => i.variantId))];
    if (variantIds.length === 0) return new Map();

    const variants = await tx.productVariant.findMany({
      where: { businessId, id: { in: variantIds } },
      include: {
        product: { select: { isBundle: true, sourcingMode: true } },
        bundleComponents: true,
      },
    });
    const map = new Map(variants.map((v) => [v.id, v]));
    const totals = new Map<string, number>();

    for (const item of items) {
      const v = map.get(item.variantId);
      if (!v) continue;
      if (v.product.sourcingMode === 'SERVICE') continue;

      if (v.product.isBundle && v.bundleComponents.length > 0) {
        for (const comp of v.bundleComponents) {
          const prev = totals.get(comp.componentVariantId) ?? 0;
          totals.set(comp.componentVariantId, prev + comp.quantity * item.quantity);
        }
      } else {
        const prev = totals.get(v.id) ?? 0;
        totals.set(v.id, prev + item.quantity);
      }
    }
    return totals;
  }

  async listLevels(organizationId: string, businessId: string) {
    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId,
        businessId,
        isActive: true,
        product: { isBundle: false, sourcingMode: { not: 'SERVICE' } },
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            category: true,
            sourcingMode: true,
            trackExpiry: true,
            lowStockAlertAt: true,
          },
        },
        stockLevels: {
          include: { warehouse: { select: { id: true, name: true, code: true } } },
        },
        stockBatches: {
          where: { remainingQuantity: { gt: 0 } },
          select: { remainingQuantity: true, unitCostPoisha: true, expiresAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return variants.map((v) => {
      const quantityOnHand = v.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
      const quantityAllocated = v.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
      const quantityDamaged = v.stockLevels.reduce((s, l) => s + l.quantityDamaged, 0);
      const quantityAvailable = Math.max(0, quantityOnHand - quantityAllocated);

      let batchQty = 0;
      let batchValuation = 0n;
      let nearestExpiry: Date | null = null;
      for (const b of v.stockBatches) {
        batchQty += b.remainingQuantity;
        batchValuation += calculateScaledCostPoisha(
          b.unitCostPoisha,
          b.remainingQuantity,
          v.quantityScale,
        );
        if (b.expiresAt && (!nearestExpiry || b.expiresAt < nearestExpiry)) {
          nearestExpiry = b.expiresAt;
        }
      }

      const avgUnitCostPoisha =
        batchQty > 0
          ? (batchValuation * BigInt(Math.max(1, v.quantityScale))) / BigInt(batchQty)
          : v.defaultCostPoisha;
      const inventoryValuePoisha =
        batchQty > 0
          ? batchValuation
          : calculateScaledCostPoisha(
              v.defaultCostPoisha,
              Math.max(0, quantityOnHand),
              v.quantityScale,
            );

      const displayQtyOnHand = fromStoredQty(quantityOnHand, v.quantityScale);
      const displayQtyAvailable = fromStoredQty(quantityAvailable, v.quantityScale);

      return {
        variantId: v.id,
        sku: v.sku,
        barcode: v.barcode,
        variantName: v.variantName,
        stockUnit: v.stockUnit,
        purchaseUnit: v.purchaseUnit,
        purchaseUnitMultiplier: v.purchaseUnitMultiplier,
        quantityScale: v.quantityScale,
        product: v.product,
        retailPricePoisha: v.retailPricePoisha,
        quantityOnHand,
        quantityAllocated,
        quantityAvailable,
        displayQuantityOnHand: displayQtyOnHand,
        displayQuantityAvailable: displayQtyAvailable,
        quantityDamaged,
        avgUnitCostPoisha,
        inventoryValuePoisha,
        nearestExpiry,
        isLowStock: displayQtyAvailable <= v.product.lowStockAlertAt,
        warehouses: v.stockLevels,
      };
    });
  }

  async listMovements(
    organizationId: string,
    businessId: string,
    page = 1,
    limit = 30,
  ) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));

    const [items, total] = await Promise.all([
      this.prisma.client.stockMovement.findMany({
        where: { organizationId, businessId },
        include: {
          variant: {
            select: {
              sku: true,
              variantName: true,
              product: { select: { name: true } },
            },
          },
          warehouse: { select: { name: true, code: true } },
          batch: { select: { batchCode: true, expiresAt: true } },
          createdBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
      this.prisma.client.stockMovement.count({
        where: { organizationId, businessId },
      }),
    ]);

    return { items, total, page: safePage, limit: safeLimit };
  }

  async receiveStock(
    user: AuthenticatedUser,
    businessId: string,
    dto: ReceiveStockDto,
  ) {
    const variant = await this.prisma.client.productVariant.findFirst({
      where: {
        id: dto.variantId,
        organizationId: user.organizationId,
        businessId,
      },
      include: { product: true },
    });
    if (!variant) {
      throw new NotFoundException('Product variant not found.');
    }
    if (variant.product.isBundle || variant.product.sourcingMode === 'SERVICE') {
      throw new BadRequestException(
        'Cannot receive physical stock directly into a Virtual Bundle or Service SKU.',
      );
    }

    const displayQty =
      dto.purchasePacks && dto.purchasePacks > 0
        ? convertPurchasePacksToBaseQty(
            dto.purchasePacks,
            variant.purchaseUnitMultiplier,
          )
        : dto.quantity;
    const storedQty = toStoredQty(displayQty, variant.quantityScale);
    if (storedQty <= 0) {
      throw new BadRequestException('Quantity must be greater than zero.');
    }

    const unitCostPoisha =
      dto.totalPurchaseCostBdt && dto.totalPurchaseCostBdt > 0
        ? BigInt(
            Math.round(
              Number(bdtToPoisha(dto.totalPurchaseCostBdt)) /
                Math.max(0.0001, displayQty),
            ),
          )
        : bdtToPoisha(dto.unitCostBdt);
    const totalCostPoisha = calculateScaledCostPoisha(
      unitCostPoisha,
      storedQty,
      variant.quantityScale,
    );
    const batchCode =
      dto.batchCode?.trim() ||
      `RCV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(2).toString('hex').toUpperCase()}`;

    const result = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await this.getDefaultWarehouse(
        tx,
        user.organizationId,
        businessId,
        dto.warehouseId,
      );

      const batch = await tx.stockBatch.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchCode,
          sourceType: dto.sourceType || 'PURCHASE',
          unitCostPoisha,
          initialQuantity: storedQty,
          remainingQuantity: storedQty,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        },
      });

      const level = await tx.stockLevel.upsert({
        where: {
          warehouseId_variantId: {
            warehouseId: warehouse.id,
            variantId: variant.id,
          },
        },
        update: { quantityOnHand: { increment: storedQty } },
        create: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: variant.id,
          quantityOnHand: storedQty,
        },
      });

      const movement = await tx.stockMovement.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: variant.id,
          batchId: batch.id,
          movementType: StockMovementType.IN_RECEIPT,
          quantityDelta: storedQty,
          balanceAfter: level.quantityOnHand,
          unitCostPoisha,
          totalCostPoisha,
          referenceType: 'MANUAL_RECEIPT',
          referenceId: batch.id,
          note:
            dto.note?.trim() ||
            `Received ${displayQty} ${variant.stockUnit} (${batchCode})`,
          createdById: user.id,
        },
      });

      return { batch, level, movement };
    });

    if (unitCostPoisha > 0n) {
      await this.prisma.client.productVariant
        .update({
          where: { id: variant.id },
          data: { defaultCostPoisha: unitCostPoisha },
        })
        .catch(() => {});
    }

    // Auto-post double-entry accounting when total cost > 0
    if (totalCostPoisha > 0n) {
      const creditCode = dto.creditAccountCode || '2000'; // Default Supplier Payable (or 1000 Cash / 1010 Bank / 3000 Capital)
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.PURCHASE_GRN,
        sourceId: result.batch.id,
        description: `Stock receipt ${variant.sku} x${dto.quantity} (${batchCode})`,
        lines: [
          {
            accountCode: '1220',
            debitPoisha: totalCostPoisha,
            creditPoisha: 0n,
            description: `Finished Goods Inventory (${variant.sku})`,
          },
          {
            accountCode: creditCode,
            debitPoisha: 0n,
            creditPoisha: totalCostPoisha,
            description: `Inventory funding (${batchCode})`,
          },
        ],
      });
    }

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'STOCK_RECEIVED',
      entityType: 'StockBatch',
      entityId: result.batch.id,
      after: {
        sku: variant.sku,
        quantity: dto.quantity,
        unitCostPoisha,
        batchCode,
      },
    });

    const available = Math.max(
      0,
      result.level.quantityOnHand - result.level.quantityAllocated,
    );
    void this.webhooks.broadcast(
      user.organizationId,
      businessId,
      'stock.updated',
      {
        variantId: variant.id,
        sku: variant.sku,
        quantityAvailable: available,
        quantityOnHand: result.level.quantityOnHand,
      },
    );

    return result;
  }

  async adjustStock(
    user: AuthenticatedUser,
    businessId: string,
    dto: AdjustStockDto,
  ) {
    const variant = await this.prisma.client.productVariant.findFirst({
      where: {
        id: dto.variantId,
        organizationId: user.organizationId,
        businessId,
      },
      include: { product: true },
    });
    if (!variant) {
      throw new NotFoundException('Product variant not found.');
    }

    const isAdd = dto.action === StockAdjustmentActionDto.ADJUSTMENT_ADD;
    const isDamage = dto.action === StockAdjustmentActionDto.DAMAGE_EXPIRY;
    const storedQty = toStoredQty(dto.quantity, variant.quantityScale);
    if (storedQty <= 0) {
      throw new BadRequestException('Quantity must be greater than zero.');
    }

    const result = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await this.getDefaultWarehouse(
        tx,
        user.organizationId,
        businessId,
        dto.warehouseId,
      );

      let totalCostPoisha = 0n;
      let newBalance = 0;

      if (isAdd) {
        const batchCode = `ADJ-${Date.now().toString().slice(-6)}`;
        const unitCost = variant.defaultCostPoisha;
        totalCostPoisha = calculateScaledCostPoisha(
          unitCost,
          storedQty,
          variant.quantityScale,
        );

        const batch = await tx.stockBatch.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: variant.id,
            batchCode,
            sourceType: 'ADJUSTMENT',
            unitCostPoisha: unitCost,
            initialQuantity: storedQty,
            remainingQuantity: storedQty,
          },
        });

        const level = await tx.stockLevel.upsert({
          where: {
            warehouseId_variantId: {
              warehouseId: warehouse.id,
              variantId: variant.id,
            },
          },
          update: { quantityOnHand: { increment: storedQty } },
          create: {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: variant.id,
            quantityOnHand: storedQty,
          },
        });
        newBalance = level.quantityOnHand;

        await tx.stockMovement.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: variant.id,
            batchId: batch.id,
            movementType: StockMovementType.ADJUSTMENT_ADD,
            quantityDelta: storedQty,
            balanceAfter: newBalance,
            unitCostPoisha: unitCost,
            totalCostPoisha,
            referenceType: 'ADJUSTMENT',
            note: dto.reason,
            createdById: user.id,
          },
        });
      } else {
        const deducted = await this.consumeVariantFromBatches(tx, {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: variant.id,
          quantity: storedQty,
          movementType: isDamage
            ? StockMovementType.DAMAGE_EXPIRY
            : StockMovementType.ADJUSTMENT_SUB,
          releaseReservation: false,
          incrementDamaged: isDamage,
          referenceType: 'ADJUSTMENT',
          note: dto.reason,
          actorUserId: user.id,
        });
        totalCostPoisha = deducted.totalCostPoisha;
        newBalance = deducted.balanceAfter;
      }

      return { variantId: variant.id, sku: variant.sku, balanceAfter: newBalance, totalCostPoisha };
    });

    if (!isAdd && result.totalCostPoisha > 0n) {
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        description: `Inventory write-off (${dto.action}): ${variant.sku} x${dto.quantity} — ${dto.reason}`,
        lines: [
          {
            accountCode: '5200',
            debitPoisha: result.totalCostPoisha,
            creditPoisha: 0n,
            description: dto.reason,
          },
          {
            accountCode: '1220',
            debitPoisha: 0n,
            creditPoisha: result.totalCostPoisha,
            description: `Finished Goods write-off (${variant.sku})`,
          },
        ],
      });
    }

    void this.webhooks.broadcast(
      user.organizationId,
      businessId,
      'stock.updated',
      {
        variantId: variant.id,
        sku: variant.sku,
        quantityAvailable: Math.max(0, result.balanceAfter),
        action: dto.action,
      },
    );

    return result;
  }

  /**
   * Soft-reserves physical SKU stock when an order is CONFIRMED.
   */
  async reserveStockInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    businessId: string,
    items: VariantQuantityRequest[],
  ) {
    const physical = await this.expandToPhysicalVariants(tx, businessId, items);
    if (physical.size === 0) return;

    const warehouse = await this.getDefaultWarehouse(tx, organizationId, businessId);
    for (const [variantId, qty] of physical.entries()) {
      await tx.stockLevel.upsert({
        where: {
          warehouseId_variantId: { warehouseId: warehouse.id, variantId },
        },
        update: { quantityAllocated: { increment: qty } },
        create: {
          organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId,
          quantityOnHand: 0,
          quantityAllocated: qty,
        },
      });
    }
  }

  /**
   * Releases soft-reservation when a CONFIRMED order is CANCELLED prior to physical dispatch.
   */
  async releaseReservationInTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    businessId: string,
    items: VariantQuantityRequest[],
  ) {
    const physical = await this.expandToPhysicalVariants(tx, businessId, items);
    if (physical.size === 0) return;

    const warehouse = await this.getDefaultWarehouse(tx, organizationId, businessId);
    for (const [variantId, qty] of physical.entries()) {
      const existing = await tx.stockLevel.findUnique({
        where: {
          warehouseId_variantId: { warehouseId: warehouse.id, variantId },
        },
      });
      if (existing) {
        const nextAllocated = Math.max(0, existing.quantityAllocated - qty);
        await tx.stockLevel.update({
          where: { id: existing.id },
          data: { quantityAllocated: nextAllocated },
        });
      }
    }
  }

  /**
   * Physical Stock-Out Boundary (OUT_DISPATCH or OUT_SALE) using FEFO (for perishable) or FIFO batches.
   * Returns exact historical batch COGS per requested item (including Virtual Bundles!).
   */
  async deductPhysicalStockInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      businessId: string;
      items: VariantQuantityRequest[];
      movementType: 'OUT_DISPATCH' | 'OUT_SALE';
      wasReserved: boolean;
      referenceType: string;
      referenceId: string;
      note?: string;
      actorUserId?: string;
    },
  ): Promise<{
    totalCogsPoisha: bigint;
    perRequestedVariant: Map<string, DeductedVariantCost>;
  }> {
    const warehouse = await this.getDefaultWarehouse(
      tx,
      params.organizationId,
      params.businessId,
    );

    const perRequestedVariant = new Map<string, DeductedVariantCost>();
    let totalCogsPoisha = 0n;

    for (const req of params.items) {
      const variant = await tx.productVariant.findFirst({
        where: { id: req.variantId, businessId: params.businessId },
        include: {
          product: { select: { isBundle: true, sourcingMode: true } },
          bundleComponents: true,
        },
      });
      if (!variant || variant.product.sourcingMode === 'SERVICE') {
        perRequestedVariant.set(req.variantId, {
          variantId: req.variantId,
          quantity: req.quantity,
          totalCostPoisha: 0n,
          averageUnitCostPoisha: 0n,
        });
        continue;
      }

      let itemTotalCost = 0n;

      if (variant.product.isBundle && variant.bundleComponents.length > 0) {
        for (const comp of variant.bundleComponents) {
          const consumed = await this.consumeVariantFromBatches(tx, {
            organizationId: params.organizationId,
            businessId: params.businessId,
            warehouseId: warehouse.id,
            variantId: comp.componentVariantId,
            quantity: comp.quantity * req.quantity,
            movementType: params.movementType as StockMovementType,
            releaseReservation: params.wasReserved,
            incrementDamaged: false,
            referenceType: params.referenceType,
            referenceId: params.referenceId,
            note: params.note || `Bundle ${variant.sku} component`,
            actorUserId: params.actorUserId,
          });
          itemTotalCost += consumed.totalCostPoisha;
        }
      } else {
        const consumed = await this.consumeVariantFromBatches(tx, {
          organizationId: params.organizationId,
          businessId: params.businessId,
          warehouseId: warehouse.id,
          variantId: variant.id,
          quantity: req.quantity,
          movementType: params.movementType as StockMovementType,
          releaseReservation: params.wasReserved,
          incrementDamaged: false,
          referenceType: params.referenceType,
          referenceId: params.referenceId,
          note: params.note,
          actorUserId: params.actorUserId,
        });
        itemTotalCost += consumed.totalCostPoisha;
      }

      totalCogsPoisha += itemTotalCost;
      const existing = perRequestedVariant.get(req.variantId);
      const combinedQty = (existing?.quantity ?? 0) + req.quantity;
      const combinedCost = (existing?.totalCostPoisha ?? 0n) + itemTotalCost;
      perRequestedVariant.set(req.variantId, {
        variantId: req.variantId,
        quantity: combinedQty,
        totalCostPoisha: combinedCost,
        averageUnitCostPoisha:
          combinedQty > 0 ? combinedCost / BigInt(combinedQty) : 0n,
      });
    }

    return { totalCogsPoisha, perRequestedVariant };
  }

  /**
   * Consumes stock from StockBatches (FEFO when trackExpiry is enabled, else FIFO)
   * and writes append-only StockMovement records.
   */
  private async consumeVariantFromBatches(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      businessId: string;
      warehouseId: string;
      variantId: string;
      quantity: number;
      movementType: StockMovementType;
      releaseReservation: boolean;
      incrementDamaged: boolean;
      referenceType: string;
      referenceId?: string;
      note?: string;
      actorUserId?: string;
    },
  ): Promise<{ totalCostPoisha: bigint; balanceAfter: number }> {
    const variant = await tx.productVariant.findUniqueOrThrow({
      where: { id: params.variantId },
      include: { product: { select: { trackExpiry: true } } },
    });

    const batches = await tx.stockBatch.findMany({
      where: {
        businessId: params.businessId,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        remainingQuantity: { gt: 0 },
      },
      orderBy: variant.product.trackExpiry
        ? [{ expiresAt: 'asc' }, { receivedAt: 'asc' }]
        : [{ receivedAt: 'asc' }],
    });

    const level = await tx.stockLevel.upsert({
      where: {
        warehouseId_variantId: {
          warehouseId: params.warehouseId,
          variantId: params.variantId,
        },
      },
      update: {},
      create: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        quantityOnHand: 0,
      },
    });

    let remainingToTake = params.quantity;
    let runningBalance = level.quantityOnHand;
    let totalCostPoisha = 0n;

    for (const batch of batches) {
      if (remainingToTake <= 0) break;
      const take = Math.min(batch.remainingQuantity, remainingToTake);
      remainingToTake -= take;
      runningBalance -= take;

      const sliceCost = calculateScaledCostPoisha(
        batch.unitCostPoisha,
        take,
        variant.quantityScale,
      );
      totalCostPoisha += sliceCost;

      await tx.stockBatch.update({
        where: { id: batch.id },
        data: { remainingQuantity: { decrement: take } },
      });

      await tx.stockMovement.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          warehouseId: params.warehouseId,
          variantId: params.variantId,
          batchId: batch.id,
          movementType: params.movementType,
          quantityDelta: -take,
          balanceAfter: runningBalance,
          unitCostPoisha: batch.unitCostPoisha,
          totalCostPoisha: sliceCost,
          referenceType: params.referenceType,
          referenceId: params.referenceId ?? null,
          note: params.note ?? null,
          createdById: params.actorUserId ?? null,
        },
      });
    }

    // Backorder / untracked opening fallback using variant.defaultCostPoisha
    if (remainingToTake > 0) {
      runningBalance -= remainingToTake;
      const fallbackCost = calculateScaledCostPoisha(
        variant.defaultCostPoisha,
        remainingToTake,
        variant.quantityScale,
      );
      totalCostPoisha += fallbackCost;

      await tx.stockMovement.create({
        data: {
          organizationId: params.organizationId,
          businessId: params.businessId,
          warehouseId: params.warehouseId,
          variantId: params.variantId,
          movementType: params.movementType,
          quantityDelta: -remainingToTake,
          balanceAfter: runningBalance,
          unitCostPoisha: variant.defaultCostPoisha,
          totalCostPoisha: fallbackCost,
          referenceType: params.referenceType,
          referenceId: params.referenceId ?? null,
          note: `${params.note || ''} (unbatched fallback)`.trim(),
          createdById: params.actorUserId ?? null,
        },
      });
    }

    const nextAllocated = params.releaseReservation
      ? Math.max(0, level.quantityAllocated - params.quantity)
      : level.quantityAllocated;

    await tx.stockLevel.update({
      where: { id: level.id },
      data: {
        quantityOnHand: runningBalance,
        quantityAllocated: nextAllocated,
        ...(params.incrementDamaged
          ? { quantityDamaged: { increment: params.quantity } }
          : {}),
      },
    });

    return { totalCostPoisha, balanceAfter: runningBalance };
  }

  /**
   * Phase 2 helper: Issue raw materials / packaging / MTO consumables from batches (FEFO/FIFO)
   * inside an enclosing transaction, returning exact historical batch cost.
   */
  async issueStockInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      businessId: string;
      warehouseId: string;
      variantId: string;
      quantity: number;
      referenceType: string;
      referenceId: string;
      note?: string;
      actorUserId?: string;
    },
  ): Promise<{ totalCostPoisha: bigint; balanceAfter: number }> {
    return this.consumeVariantFromBatches(tx, {
      organizationId: params.organizationId,
      businessId: params.businessId,
      warehouseId: params.warehouseId,
      variantId: params.variantId,
      quantity: params.quantity,
      movementType: StockMovementType.PRODUCTION_ISSUE,
      releaseReservation: false,
      incrementDamaged: false,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
      note: params.note,
      actorUserId: params.actorUserId,
    });
  }

  /**
   * Phase 2 helper: Receive a batch from Procurement GRN or Production Yield inside a transaction.
   * Persists immutable historical unitCostPoisha and optional FEFO expiresAt.
   */
  async receiveBatchInTx(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      businessId: string;
      warehouseId: string;
      variantId: string;
      quantity: number;
      unitCostPoisha: bigint;
      batchCode: string;
      sourceType: 'PURCHASE' | 'PRODUCTION';
      movementType: 'IN_RECEIPT' | 'PRODUCTION_YIELD';
      manufacturedAt?: Date | null;
      expiresAt?: Date | null;
      referenceType: string;
      referenceId: string;
      note?: string;
      actorUserId?: string;
    },
  ) {
    const targetVariant = await tx.productVariant.findUnique({
      where: { id: params.variantId },
      select: { quantityScale: true },
    });
    const totalCostPoisha = calculateScaledCostPoisha(
      params.unitCostPoisha,
      params.quantity,
      targetVariant?.quantityScale ?? 1,
    );

    const batch = await tx.stockBatch.create({
      data: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        batchCode: params.batchCode,
        sourceType: params.sourceType,
        unitCostPoisha: params.unitCostPoisha,
        initialQuantity: params.quantity,
        remainingQuantity: params.quantity,
        manufacturedAt: params.manufacturedAt ?? null,
        expiresAt: params.expiresAt ?? null,
      },
    });

    const level = await tx.stockLevel.upsert({
      where: {
        warehouseId_variantId: {
          warehouseId: params.warehouseId,
          variantId: params.variantId,
        },
      },
      update: { quantityOnHand: { increment: params.quantity } },
      create: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        quantityOnHand: params.quantity,
      },
    });

    await tx.stockMovement.create({
      data: {
        organizationId: params.organizationId,
        businessId: params.businessId,
        warehouseId: params.warehouseId,
        variantId: params.variantId,
        batchId: batch.id,
        movementType: params.movementType as StockMovementType,
        quantityDelta: params.quantity,
        balanceAfter: level.quantityOnHand,
        unitCostPoisha: params.unitCostPoisha,
        totalCostPoisha,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        note: params.note ?? null,
        createdById: params.actorUserId ?? null,
      },
    });

    if (params.unitCostPoisha > 0n) {
      await tx.productVariant.update({
        where: { id: params.variantId },
        data: { defaultCostPoisha: params.unitCostPoisha },
      });
    }

    return { batch, balanceAfter: level.quantityOnHand, totalCostPoisha };
  }

  /**
   * FEFO Expiry Risk Report (<30d, 30-60d, 60-90d, and already expired batches).
   */
  async getExpiryRiskReport(organizationId: string, businessId: string) {
    const batches = await this.prisma.client.stockBatch.findMany({
      where: {
        organizationId,
        businessId,
        remainingQuantity: { gt: 0 },
        expiresAt: { not: null },
      },
      include: {
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            product: { select: { id: true, name: true, trackExpiry: true } },
          },
        },
        warehouse: { select: { id: true, name: true, code: true } },
      },
      orderBy: { expiresAt: 'asc' },
    });

    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    let expiredCount = 0;
    let critical30Count = 0;
    let warning60Count = 0;
    let watch90Count = 0;
    let expiredValuePoisha = 0n;
    let critical30ValuePoisha = 0n;
    let warning60ValuePoisha = 0n;
    let watch90ValuePoisha = 0n;

    const items = batches.map((b) => {
      const daysToExpiry = Math.ceil(
        ((b.expiresAt as Date).getTime() - nowMs) / dayMs,
      );
      const valuePoisha = BigInt(b.remainingQuantity) * b.unitCostPoisha;
      let bucket: 'EXPIRED' | 'CRITICAL_30D' | 'WARNING_60D' | 'WATCH_90D' | 'HEALTHY' =
        'HEALTHY';

      if (daysToExpiry <= 0) {
        bucket = 'EXPIRED';
        expiredCount++;
        expiredValuePoisha += valuePoisha;
      } else if (daysToExpiry <= 30) {
        bucket = 'CRITICAL_30D';
        critical30Count++;
        critical30ValuePoisha += valuePoisha;
      } else if (daysToExpiry <= 60) {
        bucket = 'WARNING_60D';
        warning60Count++;
        warning60ValuePoisha += valuePoisha;
      } else if (daysToExpiry <= 90) {
        bucket = 'WATCH_90D';
        watch90Count++;
        watch90ValuePoisha += valuePoisha;
      }

      return {
        batchId: b.id,
        batchCode: b.batchCode,
        sourceType: b.sourceType,
        variantId: b.variant.id,
        sku: b.variant.sku,
        variantName: b.variant.variantName,
        productName: b.variant.product.name,
        warehouseName: b.warehouse.name,
        remainingQuantity: b.remainingQuantity,
        unitCostPoisha: b.unitCostPoisha,
        valuePoisha,
        manufacturedAt: b.manufacturedAt,
        expiresAt: b.expiresAt,
        daysToExpiry,
        bucket,
      };
    });

    return {
      summary: {
        totalTrackedBatches: items.length,
        expiredCount,
        critical30Count,
        warning60Count,
        watch90Count,
        expiredValuePoisha,
        critical30ValuePoisha,
        warning60ValuePoisha,
        watch90ValuePoisha,
      },
      items,
    };
  }

  /**
   * List active warehouses with SKU count, total units on hand & batch valuation.
   */
  async listWarehouses(organizationId: string, businessId: string) {
    const warehouses = await this.prisma.client.warehouse.findMany({
      where: { organizationId, businessId, isActive: true },
      include: {
        stockLevels: {
          select: {
            variantId: true,
            quantityOnHand: true,
            quantityAllocated: true,
            quantityDamaged: true,
          },
        },
        stockBatches: {
          where: { remainingQuantity: { gt: 0 } },
          select: { remainingQuantity: true, unitCostPoisha: true },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });

    return warehouses.map((wh) => {
      const totalOnHand = wh.stockLevels.reduce((s, l) => s + l.quantityOnHand, 0);
      const totalAllocated = wh.stockLevels.reduce((s, l) => s + l.quantityAllocated, 0);
      const totalDamaged = wh.stockLevels.reduce((s, l) => s + l.quantityDamaged, 0);
      const skuCount = wh.stockLevels.filter((l) => l.quantityOnHand > 0).length;
      const valuationPoisha = wh.stockBatches.reduce(
        (s, b) => s + BigInt(b.remainingQuantity) * b.unitCostPoisha,
        0n,
      );
      return {
        id: wh.id,
        name: wh.name,
        code: wh.code,
        address: wh.address,
        isDefault: wh.isDefault,
        skuCount,
        totalOnHand,
        totalAllocated,
        totalAvailable: Math.max(0, totalOnHand - totalAllocated),
        totalDamaged,
        valuationPoisha,
      };
    });
  }

  async createWarehouse(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateWarehouseDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.client.warehouse.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (existing) {
      throw new ConflictException(`Warehouse code "${code}" already exists.`);
    }

    const wh = await this.prisma.client.warehouse.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        name: dto.name.trim(),
        code,
        address: dto.address?.trim() || null,
        isDefault: false,
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'WAREHOUSE_CREATED',
      entityType: 'Warehouse',
      entityId: wh.id,
      after: { name: wh.name, code: wh.code },
    });

    return wh;
  }

  /**
   * Atomic Inter-Warehouse Stock Transfer preserving weighted average batch cost.
   */
  async transferStock(
    user: AuthenticatedUser,
    businessId: string,
    dto: TransferStockDto,
  ) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException('Source and destination warehouses must be different.');
    }

    const [fromWh, toWh, variant] = await Promise.all([
      this.prisma.client.warehouse.findFirst({
        where: { id: dto.fromWarehouseId, organizationId: user.organizationId, businessId, isActive: true },
      }),
      this.prisma.client.warehouse.findFirst({
        where: { id: dto.toWarehouseId, organizationId: user.organizationId, businessId, isActive: true },
      }),
      this.prisma.client.productVariant.findFirst({
        where: { id: dto.variantId, organizationId: user.organizationId, businessId },
        include: { product: { select: { isBundle: true, sourcingMode: true } } },
      }),
    ]);

    if (!fromWh) throw new NotFoundException('Source warehouse not found.');
    if (!toWh) throw new NotFoundException('Destination warehouse not found.');
    if (!variant) throw new NotFoundException('Product variant not found.');
    if (variant.product.isBundle || variant.product.sourcingMode === 'SERVICE') {
      throw new BadRequestException('Cannot transfer virtual bundle or service SKUs.');
    }

    const sourceLevel = await this.prisma.client.stockLevel.findUnique({
      where: {
        warehouseId_variantId: {
          warehouseId: fromWh.id,
          variantId: variant.id,
        },
      },
    });
    const available = sourceLevel
      ? Math.max(0, sourceLevel.quantityOnHand - sourceLevel.quantityAllocated)
      : 0;
    if (available < dto.quantity) {
      throw new BadRequestException(
        `Insufficient available stock in ${fromWh.name} (${available} available, requested ${dto.quantity}).`,
      );
    }

    const result = await this.prisma.client.$transaction(async (tx) => {
      const noteText =
        dto.note?.trim() || `Transfer ${fromWh.code} -> ${toWh.code} (${variant.sku} x${dto.quantity})`;

      const consumed = await this.consumeVariantFromBatches(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: fromWh.id,
        variantId: variant.id,
        quantity: dto.quantity,
        movementType: StockMovementType.TRANSFER_OUT,
        releaseReservation: false,
        incrementDamaged: false,
        referenceType: 'WAREHOUSE_TRANSFER',
        note: noteText,
        actorUserId: user.id,
      });

      const unitCostPoisha =
        dto.quantity > 0 ? consumed.totalCostPoisha / BigInt(dto.quantity) : variant.defaultCostPoisha;
      const batchCode = `TRF-${toWh.code}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(2).toString('hex').toUpperCase()}`;

      const destBatch = await tx.stockBatch.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: toWh.id,
          variantId: variant.id,
          batchCode,
          sourceType: 'TRANSFER',
          unitCostPoisha,
          initialQuantity: dto.quantity,
          remainingQuantity: dto.quantity,
        },
      });

      const destLevel = await tx.stockLevel.upsert({
        where: {
          warehouseId_variantId: { warehouseId: toWh.id, variantId: variant.id },
        },
        update: { quantityOnHand: { increment: dto.quantity } },
        create: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: toWh.id,
          variantId: variant.id,
          quantityOnHand: dto.quantity,
        },
      });

      await tx.stockMovement.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          warehouseId: toWh.id,
          variantId: variant.id,
          batchId: destBatch.id,
          movementType: StockMovementType.TRANSFER_IN,
          quantityDelta: dto.quantity,
          balanceAfter: destLevel.quantityOnHand,
          unitCostPoisha,
          totalCostPoisha: consumed.totalCostPoisha,
          referenceType: 'WAREHOUSE_TRANSFER',
          referenceId: destBatch.id,
          note: noteText,
          createdById: user.id,
        },
      });

      return {
        sku: variant.sku,
        fromWarehouse: fromWh.name,
        toWarehouse: toWh.name,
        quantity: dto.quantity,
        fromBalanceAfter: consumed.balanceAfter,
        toBalanceAfter: destLevel.quantityOnHand,
        totalCostPoisha: consumed.totalCostPoisha,
      };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'STOCK_TRANSFERRED',
      entityType: 'StockMovement',
      after: result,
    });

    return result;
  }

  /**
   * Physical Cycle-Count Stock Audit: reconciles counted quantities against system StockLevel
   * and posts balanced inventory variance (5200 Shrinkage/Damage <-> 1220 Inventory) to GL.
   */
  async submitCycleCountAudit(
    user: AuthenticatedUser,
    businessId: string,
    dto: CycleCountAuditDto,
  ) {
    const warehouse = await this.getDefaultWarehouse(
      this.prisma.client,
      user.organizationId,
      businessId,
      dto.warehouseId,
    );

    const variantIds = [...new Set(dto.counts.map((c) => c.variantId))];
    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        organizationId: user.organizationId,
        businessId,
        id: { in: variantIds },
      },
      include: { product: { select: { name: true } } },
    });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const existingLevels = await this.prisma.client.stockLevel.findMany({
      where: { warehouseId: warehouse.id, variantId: { in: variantIds } },
    });
    const levelMap = new Map(existingLevels.map((l) => [l.variantId, l]));

    let adjustedSkus = 0;
    let totalSurplusQty = 0;
    let totalShortageQty = 0;
    let totalSurplusCostPoisha = 0n;
    let totalShortageCostPoisha = 0n;

    const variances: Array<{
      variantId: string;
      sku: string;
      productName: string;
      systemQty: number;
      countedQty: number;
      delta: number;
      costImpactPoisha: bigint;
    }> = [];

    await this.prisma.client.$transaction(async (tx) => {
      for (const item of dto.counts) {
        const variant = variantMap.get(item.variantId);
        if (!variant) continue;

        const currentQty = levelMap.get(item.variantId)?.quantityOnHand ?? 0;
        const delta = item.countedQuantity - currentQty;
        if (delta === 0) continue;

        adjustedSkus++;
        if (delta > 0) {
          totalSurplusQty += delta;
          const unitCost = variant.defaultCostPoisha;
          const addCost = unitCost * BigInt(delta);
          totalSurplusCostPoisha += addCost;

          const batchCode = `AUD-${warehouse.code}-${Date.now().toString().slice(-6)}`;
          const batch = await tx.stockBatch.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: variant.id,
              batchCode,
              sourceType: 'ADJUSTMENT',
              unitCostPoisha: unitCost,
              initialQuantity: delta,
              remainingQuantity: delta,
            },
          });

          const updatedLevel = await tx.stockLevel.upsert({
            where: {
              warehouseId_variantId: { warehouseId: warehouse.id, variantId: variant.id },
            },
            update: { quantityOnHand: { increment: delta } },
            create: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: variant.id,
              quantityOnHand: delta,
            },
          });

          await tx.stockMovement.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: variant.id,
              batchId: batch.id,
              movementType: StockMovementType.ADJUSTMENT_ADD,
              quantityDelta: delta,
              balanceAfter: updatedLevel.quantityOnHand,
              unitCostPoisha: unitCost,
              totalCostPoisha: addCost,
              referenceType: 'CYCLE_COUNT_AUDIT',
              note: `Cycle count surplus: ${dto.reason}`,
              createdById: user.id,
            },
          });

          variances.push({
            variantId: variant.id,
            sku: variant.sku,
            productName: variant.product.name,
            systemQty: currentQty,
            countedQty: item.countedQuantity,
            delta,
            costImpactPoisha: addCost,
          });
        } else {
          const shortage = Math.abs(delta);
          totalShortageQty += shortage;
          const deducted = await this.consumeVariantFromBatches(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: variant.id,
            quantity: shortage,
            movementType: StockMovementType.ADJUSTMENT_SUB,
            releaseReservation: false,
            incrementDamaged: false,
            referenceType: 'CYCLE_COUNT_AUDIT',
            note: `Cycle count shortage: ${dto.reason}`,
            actorUserId: user.id,
          });
          totalShortageCostPoisha += deducted.totalCostPoisha;

          variances.push({
            variantId: variant.id,
            sku: variant.sku,
            productName: variant.product.name,
            systemQty: currentQty,
            countedQty: item.countedQuantity,
            delta,
            costImpactPoisha: -deducted.totalCostPoisha,
          });
        }
      }
    });

    const netCostImpactPoisha = totalSurplusCostPoisha - totalShortageCostPoisha;
    if (netCostImpactPoisha < 0n) {
      const loss = -netCostImpactPoisha;
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        description: `Cycle Count Stock Shrinkage (${warehouse.code}): ${dto.reason}`,
        lines: [
          {
            accountCode: '5200',
            debitPoisha: loss,
            creditPoisha: 0n,
            description: `Cycle count shortage (${warehouse.code})`,
          },
          {
            accountCode: '1220',
            debitPoisha: 0n,
            creditPoisha: loss,
            description: `Finished Goods audit reduction`,
          },
        ],
      });
    } else if (netCostImpactPoisha > 0n) {
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        description: `Cycle Count Stock Surplus (${warehouse.code}): ${dto.reason}`,
        lines: [
          {
            accountCode: '1220',
            debitPoisha: netCostImpactPoisha,
            creditPoisha: 0n,
            description: `Finished Goods audit surplus`,
          },
          {
            accountCode: '5200',
            debitPoisha: 0n,
            creditPoisha: netCostImpactPoisha,
            description: `Cycle count surplus offset (${warehouse.code})`,
          },
        ],
      });
    }

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'CYCLE_COUNT_AUDIT_POSTED',
      entityType: 'Warehouse',
      entityId: warehouse.id,
      after: {
        warehouseCode: warehouse.code,
        auditedSkus: dto.counts.length,
        adjustedSkus,
        totalSurplusQty,
        totalShortageQty,
        netCostImpactPoisha,
      },
    });

    return {
      warehouseName: warehouse.name,
      auditedSkus: dto.counts.length,
      adjustedSkus,
      totalSurplusQty,
      totalShortageQty,
      netCostImpactPoisha,
      variances,
    };
  }
}
