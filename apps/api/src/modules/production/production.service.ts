import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceStatus,
  CustomerMaterialMoveType,
  CustomerMaterialStatus,
  JournalSourceType,
  MtoJobStatus,
  Prisma,
  ProductionStatus,
  SheetRemnantStatus,
  StockMovementType,
} from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  calculateScaledCostPoisha,
  fromStoredQty,
  normalizeBdPhone,
  toStoredQty,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { resolveOverviewPeriod } from '../../common/utils/date-period.util';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  CompleteProductionOrderDto,
  ConsumeMtoMaterialDto,
  CreateBomDto,
  CreateCustomerMaterialLotDto,
  CreateFabricationJobDto,
  CreateMtoJobDto,
  CreateProductionOrderDto,
  CreateSheetRemnantDto,
  LogScrapDto,
  MaterialTrueUpDto,
  MoveCustomerMaterialDto,
  QuickDailyOutputDto,
  RecordMtoJobPaymentDto,
  SellScrapDto,
  StartProductionOrderDto,
  UpdateMtoJobDto,
  UpdateSheetRemnantStatusDto,
} from './production.dto';

function getDhakaTodayString(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  // ==========================================================================
  // VERSIONED BILL OF MATERIALS (BOM)
  // ==========================================================================

  async listBoms(organizationId: string, businessId: string) {
    return this.prisma.client.bomVersion.findMany({
      where: { organizationId, businessId },
      include: {
        outputVariant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            retailPricePoisha: true,
            defaultCostPoisha: true,
            product: { select: { id: true, name: true, trackExpiry: true } },
          },
        },
        components: {
          include: {
            componentVariant: {
              select: {
                id: true,
                sku: true,
                variantName: true,
                defaultCostPoisha: true,
                product: { select: { name: true } },
                stockLevels: { select: { quantityOnHand: true, quantityAllocated: true } },
              },
            },
          },
        },
        _count: { select: { productionOrders: true } },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async createBom(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateBomDto,
  ) {
    const outputVariant = await this.prisma.client.productVariant.findFirst({
      where: {
        id: dto.outputVariantId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!outputVariant) {
      throw new NotFoundException('Output product variant not found.');
    }

    const compIds = [...new Set(dto.components.map((c) => c.componentVariantId))];
    const foundComps = await this.prisma.client.productVariant.findMany({
      where: {
        id: { in: compIds },
        organizationId: user.organizationId,
        businessId,
      },
      select: { id: true },
    });
    if (foundComps.length !== compIds.length) {
      throw new BadRequestException('One or more BOM component variants were not found.');
    }
    if (compIds.includes(dto.outputVariantId)) {
      throw new BadRequestException('A product variant cannot include itself as a BOM component.');
    }

    const versionCode = (dto.versionCode || 'v1.0').trim();
    const existing = await this.prisma.client.bomVersion.findUnique({
      where: {
        businessId_outputVariantId_versionCode: {
          businessId,
          outputVariantId: dto.outputVariantId,
          versionCode,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        `BOM version "${versionCode}" already exists for this variant.`,
      );
    }

    const created = await this.prisma.client.bomVersion.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        outputVariantId: dto.outputVariantId,
        versionCode,
        title: dto.title.trim(),
        outputBatchSize: dto.outputBatchSize ?? 1,
        defaultLabourPerUnitPoisha: bdtToPoisha(dto.defaultLabourPerUnitBdt ?? 0),
        defaultOverheadPerUnitPoisha: bdtToPoisha(dto.defaultOverheadPerUnitBdt ?? 0),
        defaultShelfLifeDays: dto.defaultShelfLifeDays ?? null,
        note: dto.note?.trim() || null,
        components: {
          create: dto.components.map((c) => ({
            componentVariantId: c.componentVariantId,
            quantityPerBatch: c.quantityPerBatch,
            unitLabel: c.unitLabel?.trim() || 'pcs',
            scrapPct: c.scrapPct ?? 0,
            isPackaging: Boolean(c.isPackaging),
          })),
        },
      },
      include: {
        outputVariant: { select: { sku: true, variantName: true } },
        components: {
          include: {
            componentVariant: { select: { sku: true, variantName: true } },
          },
        },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'BOM_VERSION_CREATED',
      entityType: 'BomVersion',
      entityId: created.id,
      after: { versionCode: created.versionCode, title: created.title },
    });

    return created;
  }

  async toggleBomActive(
    user: AuthenticatedUser,
    businessId: string,
    bomId: string,
  ) {
    const bom = await this.prisma.client.bomVersion.findFirst({
      where: { id: bomId, organizationId: user.organizationId, businessId },
    });
    if (!bom) throw new NotFoundException('BOM version not found.');

    return this.prisma.client.bomVersion.update({
      where: { id: bom.id },
      data: { isActive: !bom.isActive },
    });
  }

  // ==========================================================================
  // BATCH MAKE-TO-STOCK (MTS) PRODUCTION ORDERS & DYNAMIC ACTUAL COSTING
  // ==========================================================================

  async listProductionOrders(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.productionOrder.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL' ? { status: status as ProductionStatus } : {}),
      },
      include: {
        bomVersion: {
          select: {
            id: true,
            versionCode: true,
            title: true,
            defaultLabourPerUnitPoisha: true,
            defaultOverheadPerUnitPoisha: true,
            defaultShelfLifeDays: true,
          },
        },
        outputVariant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            product: { select: { name: true, trackExpiry: true } },
          },
        },
        warehouse: { select: { id: true, name: true, code: true } },
        outputBatch: {
          select: { id: true, batchCode: true, unitCostPoisha: true, expiresAt: true },
        },
        assignedEmployee: {
          select: { id: true, employeeCode: true, fullName: true, pieceRatePoisha: true },
        },
        consumptions: {
          include: {
            variant: {
              select: {
                id: true,
                sku: true,
                variantName: true,
                product: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createProductionOrder(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateProductionOrderDto,
  ) {
    const [biz, outputVariant, warehouse] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { invoicePrefix: true },
      }),
      this.prisma.client.productVariant.findFirst({
        where: {
          id: dto.outputVariantId,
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
    if (!outputVariant) throw new NotFoundException('Output variant not found.');

    let consumptionInputs: Array<{
      variantId: string;
      plannedQuantity: number;
      isPackaging: boolean;
    }> = [];

    let bomVersionId: string | null = null;
    if (dto.bomVersionId) {
      const bom = await this.prisma.client.bomVersion.findFirst({
        where: {
          id: dto.bomVersionId,
          organizationId: user.organizationId,
          businessId,
        },
        include: {
          components: {
            include: { componentVariant: { select: { quantityScale: true } } },
          },
        },
      });
      if (!bom) throw new NotFoundException('BOM version not found.');
      bomVersionId = bom.id;

      const batchMultiplier = dto.plannedQuantity / Math.max(1, bom.outputBatchSize);
      consumptionInputs = bom.components.map((c) => {
        const rawNeed =
          c.quantityPerBatch * batchMultiplier * (1 + Math.max(0, c.scrapPct) / 100);
        return {
          variantId: c.componentVariantId,
          plannedQuantity: Math.max(
            1,
            toStoredQty(rawNeed, c.componentVariant.quantityScale),
          ),
          isPackaging: c.isPackaging,
        };
      });
    } else if (dto.customConsumptions && dto.customConsumptions.length > 0) {
      const customIds = [...new Set(dto.customConsumptions.map((c) => c.variantId))];
      const customVariants = await this.prisma.client.productVariant.findMany({
        where: {
          id: { in: customIds },
          organizationId: user.organizationId,
          businessId,
        },
        select: { id: true, quantityScale: true },
      });
      const scaleMap = new Map(customVariants.map((v) => [v.id, v.quantityScale]));
      consumptionInputs = dto.customConsumptions.map((c) => ({
        variantId: c.variantId,
        plannedQuantity: Math.max(
          1,
          toStoredQty(c.plannedQuantity, scaleMap.get(c.variantId) ?? 1),
        ),
        isPackaging: Boolean(c.isPackaging),
      }));
    }

    let pieceRatePoisha = bdtToPoisha(dto.pieceRateBdt ?? 0);
    if (dto.assignedEmployeeId) {
      const emp = await this.prisma.client.employee.findFirst({
        where: {
          id: dto.assignedEmployeeId,
          organizationId: user.organizationId,
          businessId,
        },
      });
      if (!emp) throw new NotFoundException('Assigned employee not found.');
      if (pieceRatePoisha === 0n && emp.pieceRatePoisha > 0n) {
        pieceRatePoisha = emp.pieceRatePoisha;
      }
    }

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const orderNumber = `PRD-${biz.invoicePrefix}-${stamp}-${suffix}`;

    return this.prisma.client.productionOrder.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        orderNumber,
        bomVersionId,
        outputVariantId: outputVariant.id,
        warehouseId: warehouse.id,
        status: ProductionStatus.PLANNED,
        plannedQuantity: dto.plannedQuantity,
        assignedEmployeeId: dto.assignedEmployeeId || null,
        pieceRatePoisha,
        createdById: user.id,
        note: dto.note?.trim() || null,
        consumptions: {
          create: consumptionInputs,
        },
      },
      include: {
        outputVariant: { select: { sku: true, variantName: true } },
        consumptions: {
          include: { variant: { select: { sku: true, variantName: true } } },
        },
      },
    });
  }

  /**
   * Starts a PLANNED production run:
   * Issues raw materials & packaging via FEFO/FIFO (`PRODUCTION_ISSUE`) and posts Dr 1210 WIP / Cr 1200 & 1230.
   */
  async startProductionOrder(
    user: AuthenticatedUser,
    businessId: string,
    productionOrderId: string,
    dto: StartProductionOrderDto,
  ) {
    const order = await this.prisma.client.productionOrder.findFirst({
      where: {
        id: productionOrderId,
        organizationId: user.organizationId,
        businessId,
      },
      include: {
        consumptions: {
          include: {
            variant: {
              select: {
                quantityScale: true,
                product: { select: { inventoryAccountCode: true } },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Production order not found.');
    if (order.status !== ProductionStatus.PLANNED) {
      throw new BadRequestException(
        `Production order is already ${order.status}. Only PLANNED orders can be started.`,
      );
    }

    const overrideMap = new Map(
      (dto.consumptions || []).map((c) => [c.consumptionId, c.actualConsumedQty]),
    );

    await this.prisma.client.$transaction(async (tx) => {
      let rawTotal = 0n;
      let packTotal = 0n;
      const creditByAccount = new Map<string, bigint>();

      for (const comp of order.consumptions) {
        const qtyToIssue = overrideMap.has(comp.id)
          ? Math.round(overrideMap.get(comp.id)!)
          : comp.plannedQuantity;

        let costPoisha = 0n;
        if (qtyToIssue > 0) {
          const issued = await this.inventory.issueStockInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: order.warehouseId,
            variantId: comp.variantId,
            quantity: qtyToIssue,
            referenceType: 'PRODUCTION_ORDER',
            referenceId: order.id,
            note: `Issued to ${order.orderNumber}`,
            actorUserId: user.id,
          });
          costPoisha = issued.totalCostPoisha;
        }

        if (comp.isPackaging) packTotal += costPoisha;
        else rawTotal += costPoisha;

        if (costPoisha > 0n) {
          const creditAcct = comp.isPackaging
            ? '1230'
            : comp.variant.product.inventoryAccountCode || '1200';
          creditByAccount.set(
            creditAcct,
            (creditByAccount.get(creditAcct) ?? 0n) + costPoisha,
          );
        }

        await tx.productionConsumption.update({
          where: { id: comp.id },
          data: {
            actualConsumedQty: qtyToIssue,
            totalCostPoisha: costPoisha,
          },
        });
      }

      const totalWipPoisha = rawTotal + packTotal;
      let issueJournalEntryId: string | null = null;
      if (totalWipPoisha > 0n) {
        const lines: BalancedJournalLineInput[] = [
          {
            accountCode: '1210',
            debitPoisha: totalWipPoisha,
            creditPoisha: 0n,
            description: `WIP material issue (${order.orderNumber})`,
          },
        ];
        for (const [acctCode, creditPoisha] of creditByAccount.entries()) {
          if (creditPoisha <= 0n) continue;
          lines.push({
            accountCode: acctCode,
            debitPoisha: 0n,
            creditPoisha,
            description: `Materials issued to production (${order.orderNumber})`,
          });
        }

        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PRODUCTION_ISSUE,
          sourceId: order.id,
          description: `Production Material Issue: ${order.orderNumber}`,
          lines,
        });
        issueJournalEntryId = journal.id;
      }

      await tx.productionOrder.update({
        where: { id: order.id },
        data: {
          status: ProductionStatus.IN_PROGRESS,
          rawMaterialCostPoisha: rawTotal,
          packagingCostPoisha: packTotal,
          issueJournalEntryId,
          startedAt: new Date(),
        },
      });
    });

    return this.prisma.client.productionOrder.findUnique({
      where: { id: order.id },
      include: {
        outputVariant: { select: { sku: true, variantName: true } },
        consumptions: { include: { variant: { select: { sku: true, variantName: true } } } },
      },
    });
  }

  /**
   * Completes an IN_PROGRESS production run:
   * 1. Computes Dynamic Actual Batch Cost = Raw Material + Packaging + Direct Labour + Factory Overhead
   * 2. Stamps immutable actualUnitCostPoisha + optional FEFO expiresAt onto finished StockBatch (`PRODUCTION_YIELD`)
   * 3. Posts balanced double-entry journal (Dr 1220 Finished Goods [+ 5200 abnormal scrap] / Cr 1210 WIP + 2100 Salary Payable + 6100 Overhead Absorption)
   * 4. Logs piece-rate units to assigned employee's daily AttendanceRecord if linked
   */
  async completeProductionOrder(
    user: AuthenticatedUser,
    businessId: string,
    productionOrderId: string,
    dto: CompleteProductionOrderDto,
  ) {
    const order = await this.prisma.client.productionOrder.findFirst({
      where: {
        id: productionOrderId,
        organizationId: user.organizationId,
        businessId,
      },
      include: {
        bomVersion: true,
        outputVariant: {
          include: {
            product: { select: { trackExpiry: true, inventoryAccountCode: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Production order not found.');
    if (order.status !== ProductionStatus.IN_PROGRESS) {
      throw new BadRequestException(
        `Production order is ${order.status}. Start the run first so raw materials are issued.`,
      );
    }

    const goodQty = dto.goodYieldQuantity;
    const scrapQty = dto.scrapQuantity ?? 0;

    const directLabourPoisha =
      dto.directLabourBdt !== undefined
        ? bdtToPoisha(dto.directLabourBdt)
        : order.pieceRatePoisha > 0n
          ? order.pieceRatePoisha * BigInt(goodQty)
          : (order.bomVersion?.defaultLabourPerUnitPoisha ?? 0n) * BigInt(goodQty);

    const overheadPoisha =
      dto.overheadBdt !== undefined
        ? bdtToPoisha(dto.overheadBdt)
        : (order.bomVersion?.defaultOverheadPerUnitPoisha ?? 0n) * BigInt(goodQty);

    const wipMaterialPoisha = order.rawMaterialCostPoisha + order.packagingCostPoisha;
    const grossProductionCostPoisha =
      wipMaterialPoisha + directLabourPoisha + overheadPoisha;

    const requestedScrapWriteOff =
      dto.abnormalScrapWriteOffBdt !== undefined
        ? bdtToPoisha(dto.abnormalScrapWriteOffBdt)
        : 0n;
    const scrapLossPoisha =
      requestedScrapWriteOff > grossProductionCostPoisha
        ? grossProductionCostPoisha
        : requestedScrapWriteOff;

    const totalBatchCostPoisha = grossProductionCostPoisha - scrapLossPoisha;
    const actualUnitCostPoisha =
      goodQty > 0 ? totalBatchCostPoisha / BigInt(goodQty) : 0n;

    const manufacturedAt = dto.manufacturedAt ? new Date(dto.manufacturedAt) : new Date();
    let expiresAt: Date | null = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (!expiresAt && order.bomVersion?.defaultShelfLifeDays) {
      expiresAt = new Date(
        manufacturedAt.getTime() +
          order.bomVersion.defaultShelfLifeDays * 24 * 60 * 60 * 1000,
      );
    }

    const batchCode =
      dto.batchCode?.trim() ||
      `LOT-${order.orderNumber.replace(/^PRD-/, '')}`;

    const completed = await this.prisma.client.$transaction(async (tx) => {
      const receivedStoredQty = toStoredQty(
        goodQty,
        order.outputVariant.quantityScale,
      );
      const received = await this.inventory.receiveBatchInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: order.warehouseId,
        variantId: order.outputVariantId,
        quantity: receivedStoredQty,
        unitCostPoisha: actualUnitCostPoisha,
        batchCode,
        sourceType: 'PRODUCTION',
        movementType: 'PRODUCTION_YIELD',
        manufacturedAt,
        expiresAt,
        referenceType: 'PRODUCTION_ORDER',
        referenceId: order.id,
        note: `Yield from ${order.orderNumber} (Good: ${goodQty}, Scrap: ${scrapQty})`,
        actorUserId: user.id,
      });

      // Sync piece count to assigned factory worker's attendance record for Piece-Rate Payroll
      if (order.assignedEmployeeId) {
        const workDate = getDhakaTodayString();
        await tx.attendanceRecord.upsert({
          where: {
            employeeId_workDate: {
              employeeId: order.assignedEmployeeId,
              workDate,
            },
          },
          update: {
            pieceCount: { increment: goodQty },
          },
          create: {
            organizationId: user.organizationId,
            businessId,
            employeeId: order.assignedEmployeeId,
            workDate,
            status: AttendanceStatus.PRESENT,
            pieceCount: goodQty,
            note: `Auto-logged from ${order.orderNumber}`,
          },
        });
      }

      // Atomic Double-Entry Posting for Production Yield inside the same transaction
      // Uses Contra-Expense Absorption Accounts (6290 Labour Absorbed, 6190 Overhead Absorbed)
      // so monthly Payroll (6200) and Rent/Utilities (6100) are NEVER double-counted!
      let yieldJournalEntryId: string | null = null;
      if (grossProductionCostPoisha > 0n) {
        const outputInvAccount =
          order.outputVariant.product.inventoryAccountCode || '1220';
        const lines: BalancedJournalLineInput[] = [];
        if (totalBatchCostPoisha > 0n) {
          lines.push({
            accountCode: outputInvAccount,
            debitPoisha: totalBatchCostPoisha,
            creditPoisha: 0n,
            description: `Finished Goods batch ${batchCode} (${goodQty} units)`,
          });
        }
        if (scrapLossPoisha > 0n) {
          lines.push({
            accountCode: '5200',
            debitPoisha: scrapLossPoisha,
            creditPoisha: 0n,
            description: `Production scrap write-off (${order.orderNumber})`,
          });
        }
        if (wipMaterialPoisha > 0n) {
          lines.push({
            accountCode: '1210',
            debitPoisha: 0n,
            creditPoisha: wipMaterialPoisha,
            description: `WIP cleared (${order.orderNumber})`,
          });
        }
        if (directLabourPoisha > 0n) {
          lines.push({
            accountCode: '6290',
            debitPoisha: 0n,
            creditPoisha: directLabourPoisha,
            description: `Factory direct labour absorbed (${order.orderNumber})`,
          });
        }
        if (overheadPoisha > 0n) {
          lines.push({
            accountCode: '6190',
            debitPoisha: 0n,
            creditPoisha: overheadPoisha,
            description: `Factory overhead absorbed (${order.orderNumber})`,
          });
        }

        if (lines.length >= 2) {
          const journal = await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.PRODUCTION_YIELD,
            sourceId: order.id,
            description: `Production Yield ${order.orderNumber} (${goodQty} units @ batch ${batchCode})`,
            lines,
          });
          yieldJournalEntryId = journal.id;
        }
      }

      return tx.productionOrder.update({
        where: { id: order.id },
        data: {
          status: ProductionStatus.COMPLETED,
          goodYieldQuantity: goodQty,
          scrapQuantity: scrapQty,
          directLabourPoisha,
          overheadPoisha,
          scrapLossPoisha,
          totalBatchCostPoisha,
          actualUnitCostPoisha,
          outputBatchId: received.batch.id,
          yieldJournalEntryId,
          manufacturedAt,
          expiresAt,
          completedAt: new Date(),
          note: dto.note?.trim() || order.note,
        },
        include: {
          outputBatch: true,
          outputVariant: { select: { sku: true, variantName: true } },
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'PRODUCTION_ORDER_COMPLETED',
      entityType: 'ProductionOrder',
      entityId: order.id,
      after: {
        orderNumber: order.orderNumber,
        goodYieldQuantity: goodQty,
        scrapQuantity: scrapQty,
        actualUnitCostPoisha,
        batchCode,
      },
    });

    return completed;
  }

  async cancelProductionOrder(
    user: AuthenticatedUser,
    businessId: string,
    productionOrderId: string,
  ) {
    const order = await this.prisma.client.productionOrder.findFirst({
      where: {
        id: productionOrderId,
        organizationId: user.organizationId,
        businessId,
      },
    });
    if (!order) throw new NotFoundException('Production order not found.');
    if (order.status !== ProductionStatus.PLANNED) {
      throw new BadRequestException(
        'Only PLANNED production orders can be cancelled before materials are issued.',
      );
    }

    return this.prisma.client.productionOrder.update({
      where: { id: order.id },
      data: { status: ProductionStatus.CANCELLED },
    });
  }

  // ==========================================================================
  // CUSTOM MAKE-TO-ORDER (MTO) JOB TICKETS (e.g. CUTNEX CUSTOM FABRICATION)
  // ==========================================================================

  async listMtoJobs(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.mtoJobTicket.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL' ? { status: status as MtoJobStatus } : {}),
      },
      include: {
        order: {
          select: {
            id: true,
            orderNumber: true,
            customerName: true,
            customerPhone: true,
            status: true,
          },
        },
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            product: { select: { name: true } },
          },
        },
        assignedEmployee: {
          select: { id: true, employeeCode: true, fullName: true },
        },
        materialUsages: {
          include: {
            variant: {
              select: {
                id: true,
                sku: true,
                variantName: true,
                stockUnit: true,
                quantityScale: true,
                product: { select: { name: true } },
              },
            },
          },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    });
  }

  async createMtoJob(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateMtoJobDto,
  ) {
    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { invoicePrefix: true },
    });
    if (!biz) throw new NotFoundException('Business not found.');

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const jobNumber = `MTO-${biz.invoicePrefix}-${stamp}-${suffix}`;

    return this.prisma.client.mtoJobTicket.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        jobNumber,
        orderId: dto.orderId || null,
        variantId: dto.variantId || null,
        title: dto.title.trim(),
        quantity: dto.quantity ?? 1,
        specsJson: dto.specsJson
          ? (dto.specsJson as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        artworkUrl: dto.artworkUrl?.trim() || null,
        assignedEmployeeId: dto.assignedEmployeeId || null,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        createdById: user.id,
        note: dto.note?.trim() || null,
      },
      include: {
        order: { select: { orderNumber: true, customerName: true } },
        assignedEmployee: { select: { fullName: true } },
      },
    });
  }

  async updateMtoJob(
    user: AuthenticatedUser,
    businessId: string,
    jobId: string,
    dto: UpdateMtoJobDto,
  ) {
    const job = await this.prisma.client.mtoJobTicket.findFirst({
      where: { id: jobId, organizationId: user.organizationId, businessId },
    });
    if (!job) throw new NotFoundException('MTO job ticket not found.');

    const nextLabour =
      dto.labourCostBdt !== undefined
        ? bdtToPoisha(dto.labourCostBdt)
        : job.labourCostPoisha;
    const nextOverhead =
      dto.overheadCostBdt !== undefined
        ? bdtToPoisha(dto.overheadCostBdt)
        : job.overheadPoisha;
    const nextTotal = job.materialCostPoisha + nextLabour + nextOverhead;

    const updated = await this.prisma.client.$transaction(async (tx) => {
      const saved = await tx.mtoJobTicket.update({
        where: { id: job.id },
        data: {
          ...(dto.status ? { status: dto.status } : {}),
          ...(dto.assignedEmployeeId !== undefined
            ? { assignedEmployeeId: dto.assignedEmployeeId || null }
            : {}),
          ...(dto.artworkUrl !== undefined
            ? { artworkUrl: dto.artworkUrl?.trim() || null }
            : {}),
          ...(dto.specsJson !== undefined
            ? { specsJson: dto.specsJson as Prisma.InputJsonValue }
            : {}),
          ...(dto.machineMinutes !== undefined
            ? { machineMinutes: dto.machineMinutes }
            : {}),
          ...(dto.gasConsumedUnits !== undefined
            ? { gasConsumedUnits: dto.gasConsumedUnits }
            : {}),
          ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
          labourCostPoisha: nextLabour,
          overheadPoisha: nextOverhead,
          totalCostPoisha: nextTotal,
          ...(dto.status === MtoJobStatus.READY_TO_SHIP ||
          dto.status === MtoJobStatus.DELIVERED
            ? { completedAt: job.completedAt ?? new Date() }
            : {}),
        },
      });

      // Lock real manufacturing cost onto linked OrderItem for accurate MTO order COGS
      if (job.orderItemId && nextTotal > 0n) {
        const unitCost = nextTotal / BigInt(Math.max(1, job.quantity));
        await tx.orderItem.update({
          where: { id: job.orderItemId },
          data: { unitCostPoisha: unitCost },
        });
      }

      // Clear 1210 WIP & recognize deferred fabrication revenue when a standalone job transitions to DELIVERED
      const transitionedToDelivered =
        dto.status === MtoJobStatus.DELIVERED &&
        job.status !== MtoJobStatus.DELIVERED;

      if (transitionedToDelivered && !job.orderId) {
        const lines: BalancedJournalLineInput[] = [];
        const totalFabRevPoisha =
          job.materialChargePoisha + job.cuttingChargePoisha;

        if (totalFabRevPoisha > 0n) {
          const advanceClearedPoisha =
            job.paidPoisha > totalFabRevPoisha
              ? totalFabRevPoisha
              : job.paidPoisha;
          const remainingReceivablePoisha =
            totalFabRevPoisha - advanceClearedPoisha;

          if (advanceClearedPoisha > 0n) {
            lines.push({
              accountCode: '2200',
              debitPoisha: advanceClearedPoisha,
              creditPoisha: 0n,
              description: `Customer advance earned on delivery (${job.jobNumber})`,
            });
          }
          if (remainingReceivablePoisha > 0n) {
            lines.push({
              accountCode: '1110',
              debitPoisha: remainingReceivablePoisha,
              creditPoisha: 0n,
              description: `Customer receivable on delivery (${job.jobNumber})`,
            });
          }
          if (job.materialChargePoisha > 0n) {
            lines.push({
              accountCode: '4015',
              debitPoisha: 0n,
              creditPoisha: job.materialChargePoisha,
              description: `Sheet & material direct sales (${job.jobNumber})`,
            });
          }
          if (job.cuttingChargePoisha > 0n) {
            lines.push({
              accountCode: '4050',
              debitPoisha: 0n,
              creditPoisha: job.cuttingChargePoisha,
              description: `Laser cutting & fabrication service (${job.jobNumber})`,
            });
          }
        }

        if (job.materialCostPoisha > 0n) {
          lines.push(
            {
              accountCode: '5000',
              debitPoisha: job.materialCostPoisha,
              creditPoisha: 0n,
              description: `MTO job material COGS (${job.jobNumber})`,
            },
            {
              accountCode: '1210',
              debitPoisha: 0n,
              creditPoisha: job.materialCostPoisha,
              description: `WIP cleared on standalone MTO delivery (${job.jobNumber})`,
            },
          );
        }

        if (lines.length >= 2) {
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.POS_SALE,
            sourceId: job.id,
            description: `Standalone MTO / Fabrication Delivery (${job.jobNumber})`,
            lines,
          });
        }
      }

      return saved;
    });

    return updated;
  }

  /**
   * Consumes raw material sheets/consumables for an MTO job ticket (FEFO/FIFO),
   * posting Dr 1210 WIP / Cr 1200 Raw Materials and updating the job & order item cost.
   */
  async consumeMtoMaterial(
    user: AuthenticatedUser,
    businessId: string,
    jobId: string,
    dto: ConsumeMtoMaterialDto,
  ) {
    const job = await this.prisma.client.mtoJobTicket.findFirst({
      where: { id: jobId, organizationId: user.organizationId, businessId },
    });
    if (!job) throw new NotFoundException('MTO job ticket not found.');

    const { usage, nextTotal } = await this.prisma.client.$transaction(
      async (tx) => {
        const variant = await tx.productVariant.findFirst({
          where: {
            id: dto.variantId,
            organizationId: user.organizationId,
            businessId,
          },
          include: { product: { select: { inventoryAccountCode: true } } },
        });
        if (!variant) {
          throw new NotFoundException('Material variant not found.');
        }

        const storedQty = Math.max(
          1,
          toStoredQty(dto.quantity, variant.quantityScale),
        );

        const warehouse = await this.inventory.getDefaultWarehouse(
          tx,
          user.organizationId,
          businessId,
        );
        const issued = await this.inventory.issueStockInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: dto.variantId,
          quantity: storedQty,
          referenceType: 'MTO_JOB',
          referenceId: job.id,
          note: `Consumed on MTO Job ${job.jobNumber} (${dto.quantity} ${variant.stockUnit})`,
          actorUserId: user.id,
        });

        const createdUsage = await tx.mtoMaterialUsage.create({
          data: {
            mtoJobTicketId: job.id,
            variantId: dto.variantId,
            quantityUsed: storedQty,
            totalCostPoisha: issued.totalCostPoisha,
          },
          include: { variant: { select: { sku: true, variantName: true } } },
        });

        const nextMaterialCost = job.materialCostPoisha + issued.totalCostPoisha;
        const computedTotal =
          nextMaterialCost + job.labourCostPoisha + job.overheadPoisha;

        await tx.mtoJobTicket.update({
          where: { id: job.id },
          data: {
            materialCostPoisha: nextMaterialCost,
            totalCostPoisha: computedTotal,
            ...(job.status === MtoJobStatus.QUEUED
              ? { status: MtoJobStatus.FABRICATING }
              : {}),
          },
        });

        if (job.orderItemId && computedTotal > 0n) {
          await tx.orderItem.update({
            where: { id: job.orderItemId },
            data: {
              unitCostPoisha: computedTotal / BigInt(Math.max(1, job.quantity)),
            },
          });
        }

        if (issued.totalCostPoisha > 0n) {
          const sourceInvAccount =
            variant.product.inventoryAccountCode || '1200';
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.PRODUCTION_ISSUE,
            sourceId: job.id,
            description: `MTO Raw Material Issue (${job.jobNumber})`,
            lines: [
              {
                accountCode: '1210',
                debitPoisha: issued.totalCostPoisha,
                creditPoisha: 0n,
                description: `WIP material for ${job.jobNumber}`,
              },
              {
                accountCode: sourceInvAccount,
                debitPoisha: 0n,
                creditPoisha: issued.totalCostPoisha,
                description: `Raw materials issued (${createdUsage.variant.sku})`,
              },
            ],
          });
        }

        return {
          usage: createdUsage,
          nextTotal: computedTotal,
        };
      },
    );

    return { usage, totalCostPoisha: nextTotal };
  }

  /**
   * 1-Click Daily Factory Output Backflush (e.g. Khamari Agro "Made 48 Smart Nirani today").
   * Auto-consumes active BOM raw materials & packaging (using fallback if unstocked),
   * mints Finished Goods stock batch, posts balanced WIP/FG journal, and logs piece-rate attendance.
   */
  async quickDailyOutput(
    user: AuthenticatedUser,
    businessId: string,
    dto: QuickDailyOutputDto,
  ) {
    const outputVariant = await this.prisma.client.productVariant.findFirst({
      where: {
        id: dto.outputVariantId,
        organizationId: user.organizationId,
        businessId,
      },
      include: { product: { select: { name: true, inventoryAccountCode: true } } },
    });
    if (!outputVariant) {
      throw new NotFoundException('Output product variant not found.');
    }

    const [business, bom] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId: user.organizationId },
        select: { invoicePrefix: true },
      }),
      dto.bomVersionId
        ? this.prisma.client.bomVersion.findFirst({
            where: {
              id: dto.bomVersionId,
              organizationId: user.organizationId,
              businessId,
            },
            include: {
              components: {
                include: {
                  componentVariant: {
                    include: { product: { select: { inventoryAccountCode: true } } },
                  },
                },
              },
            },
          })
        : this.prisma.client.bomVersion.findFirst({
            where: {
              organizationId: user.organizationId,
              businessId,
              outputVariantId: dto.outputVariantId,
              isActive: true,
            },
            include: {
              components: {
                include: {
                  componentVariant: {
                    include: { product: { select: { inventoryAccountCode: true } } },
                  },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          }),
    ]);

    const stamp = getDhakaTodayString().replace(/-/g, '');
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    const orderNumber = `PRD-${business?.invoicePrefix || 'MFG'}-${stamp}-${suffix}`;
    const batchCode = `LOT-${stamp}-${suffix}`;
    const goodQty = dto.goodQuantity;
    const scrapQty = dto.scrapQuantity ?? 0;

    const txResult = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await this.inventory.getDefaultWarehouse(
        tx,
        user.organizationId,
        businessId,
      );

      let rawMaterialCostPoisha = 0n;
      let packagingCostPoisha = 0n;
      const creditByAccount = new Map<string, bigint>();
      const consumptionCreates: Array<{
        variantId: string;
        plannedQuantity: number;
        actualConsumedQty: number;
        scrapQuantity: number;
        isPackaging: boolean;
        totalCostPoisha: bigint;
      }> = [];

      if (bom && bom.components.length > 0) {
        const multiplier = goodQty / Math.max(1, bom.outputBatchSize);
        for (const comp of bom.components) {
          const displayQty =
            comp.quantityPerBatch * multiplier * (1 + (comp.scrapPct || 0) / 100);
          const storedQty = Math.max(
            1,
            toStoredQty(displayQty, comp.componentVariant.quantityScale),
          );

          const issued = await this.inventory.issueStockInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: comp.componentVariantId,
            quantity: storedQty,
            referenceType: 'QUICK_PRODUCTION',
            referenceId: orderNumber,
            note: `Backflush for ${orderNumber} (${goodQty} units)`,
            actorUserId: user.id,
          });

          if (comp.isPackaging) packagingCostPoisha += issued.totalCostPoisha;
          else rawMaterialCostPoisha += issued.totalCostPoisha;

          if (issued.totalCostPoisha > 0n) {
            const creditAcct = comp.isPackaging
              ? '1230'
              : comp.componentVariant.product.inventoryAccountCode || '1200';
            creditByAccount.set(
              creditAcct,
              (creditByAccount.get(creditAcct) ?? 0n) + issued.totalCostPoisha,
            );
          }

          consumptionCreates.push({
            variantId: comp.componentVariantId,
            plannedQuantity: storedQty,
            actualConsumedQty: storedQty,
            scrapQuantity: 0,
            isPackaging: comp.isPackaging,
            totalCostPoisha: issued.totalCostPoisha,
          });
        }
      }

      const wipMaterialPoisha = rawMaterialCostPoisha + packagingCostPoisha;
      const directLabourPoisha = bom
        ? bom.defaultLabourPerUnitPoisha * BigInt(goodQty)
        : 0n;
      const overheadPoisha = bom
        ? bom.defaultOverheadPerUnitPoisha * BigInt(goodQty)
        : 0n;

      const accountedCostPoisha =
        wipMaterialPoisha + directLabourPoisha + overheadPoisha;
      const totalBatchCostPoisha =
        accountedCostPoisha > 0n
          ? accountedCostPoisha
          : outputVariant.defaultCostPoisha * BigInt(goodQty);

      const actualUnitCostPoisha =
        goodQty > 0 ? totalBatchCostPoisha / BigInt(goodQty) : 0n;

      const receivedStoredQty = toStoredQty(goodQty, outputVariant.quantityScale);
      const received = await this.inventory.receiveBatchInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: warehouse.id,
        variantId: dto.outputVariantId,
        quantity: receivedStoredQty,
        unitCostPoisha: actualUnitCostPoisha,
        batchCode,
        sourceType: 'PRODUCTION',
        movementType: 'PRODUCTION_YIELD',
        manufacturedAt: new Date(),
        referenceType: 'QUICK_PRODUCTION',
        referenceId: orderNumber,
        note: dto.note?.trim() || `Daily output log (${goodQty} units)`,
        actorUserId: user.id,
      });

      if (dto.assignedEmployeeId) {
        const workDate = getDhakaTodayString();
        await tx.attendanceRecord.upsert({
          where: {
            employeeId_workDate: {
              employeeId: dto.assignedEmployeeId,
              workDate,
            },
          },
          update: { pieceCount: { increment: goodQty } },
          create: {
            organizationId: user.organizationId,
            businessId,
            employeeId: dto.assignedEmployeeId,
            workDate,
            status: AttendanceStatus.PRESENT,
            pieceCount: goodQty,
            note: `Quick output ${orderNumber}`,
          },
        });
      }

      const prodOrder = await tx.productionOrder.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          orderNumber,
          bomVersionId: bom?.id ?? null,
          outputVariantId: dto.outputVariantId,
          warehouseId: warehouse.id,
          status: ProductionStatus.COMPLETED,
          plannedQuantity: goodQty,
          goodYieldQuantity: goodQty,
          scrapQuantity: scrapQty,
          rawMaterialCostPoisha,
          packagingCostPoisha,
          directLabourPoisha,
          overheadPoisha,
          scrapLossPoisha: 0n,
          totalBatchCostPoisha,
          actualUnitCostPoisha,
          assignedEmployeeId: dto.assignedEmployeeId || null,
          outputBatchId: received.batch.id,
          manufacturedAt: new Date(),
          startedAt: new Date(),
          completedAt: new Date(),
          createdById: user.id,
          note: dto.note?.trim() || null,
          ...(consumptionCreates.length > 0
            ? { consumptions: { create: consumptionCreates } }
            : {}),
        },
        include: {
          outputVariant: { select: { sku: true, variantName: true } },
          consumptions: true,
        },
      });

      if (accountedCostPoisha > 0n) {
        const outputInvAccount =
          outputVariant.product.inventoryAccountCode || '1220';
        const lines: BalancedJournalLineInput[] = [
          {
            accountCode: outputInvAccount,
            debitPoisha: accountedCostPoisha,
            creditPoisha: 0n,
            description: `Daily production yield ${orderNumber} (${goodQty} units)`,
          },
        ];
        for (const [acctCode, creditPoisha] of creditByAccount.entries()) {
          if (creditPoisha <= 0n) continue;
          lines.push({
            accountCode: acctCode,
            debitPoisha: 0n,
            creditPoisha,
            description: `Materials backflushed (${orderNumber})`,
          });
        }
        if (directLabourPoisha > 0n) {
          lines.push({
            accountCode: '6290',
            debitPoisha: 0n,
            creditPoisha: directLabourPoisha,
            description: `Factory direct labour absorbed (${orderNumber})`,
          });
        }
        if (overheadPoisha > 0n) {
          lines.push({
            accountCode: '6190',
            debitPoisha: 0n,
            creditPoisha: overheadPoisha,
            description: `Factory overhead absorbed (${orderNumber})`,
          });
        }

        if (lines.length >= 2) {
          const journal = await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.PRODUCTION_YIELD,
            sourceId: prodOrder.id,
            description: `Quick Daily Output ${orderNumber} (${goodQty} units)`,
            lines,
          });
          await tx.productionOrder.update({
            where: { id: prodOrder.id },
            data: { yieldJournalEntryId: journal.id },
          });
        }
      }

      return {
        prodOrder,
        totalBatchCostPoisha,
      };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'QUICK_DAILY_OUTPUT_LOGGED',
      entityType: 'ProductionOrder',
      entityId: txResult.prodOrder.id,
      after: {
        orderNumber,
        goodQuantity: goodQty,
        totalBatchCostPoisha: txResult.totalBatchCostPoisha,
      },
    });

    return txResult.prodOrder;
  }

  /**
   * Month-End Raw Material Physical Stock True-Up:
   * Reconciles estimated BOM backflush balances against physical warehouse counts.
   */
  async materialTrueUp(
    user: AuthenticatedUser,
    businessId: string,
    dto: MaterialTrueUpDto,
  ) {
    const variantIds = [...new Set(dto.items.map((i) => i.variantId))];
    const variants = await this.prisma.client.productVariant.findMany({
      where: {
        id: { in: variantIds },
        organizationId: user.organizationId,
        businessId,
      },
      include: { product: { select: { inventoryAccountCode: true } } },
    });
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const result = await this.prisma.client.$transaction(async (tx) => {
      const warehouse = await this.inventory.getDefaultWarehouse(
        tx,
        user.organizationId,
        businessId,
      );

      let shortageCostPoisha = 0n;
      let surplusCostPoisha = 0n;
      const netDeltaByAccount = new Map<string, bigint>();
      const adjustments: Array<{
        variantId: string;
        sku: string;
        stockUnit: string;
        bookDisplayQty: number;
        physicalDisplayQty: number;
        varianceDisplayQty: number;
        varianceCostPoisha: bigint;
      }> = [];

      for (const item of dto.items) {
        const v = variantMap.get(item.variantId);
        if (!v) {
          throw new NotFoundException(`Variant "${item.variantId}" not found.`);
        }
        const invAcct = v.product.inventoryAccountCode || '1200';

        const level = await tx.stockLevel.findUnique({
          where: {
            warehouseId_variantId: {
              warehouseId: warehouse.id,
              variantId: v.id,
            },
          },
        });
        const currentStored = level?.quantityOnHand ?? 0;
        const physicalStored = toStoredQty(item.physicalDisplayQty, v.quantityScale);
        const deltaStored = physicalStored - currentStored;

        let itemVarianceCost = 0n;
        if (deltaStored < 0) {
          const consumed = await this.inventory.issueStockInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            warehouseId: warehouse.id,
            variantId: v.id,
            quantity: -deltaStored,
            referenceType: 'MATERIAL_TRUE_UP',
            referenceId: v.sku,
            note:
              item.note?.trim() ||
              `Month-end material variance (${fromStoredQty(deltaStored, v.quantityScale)} ${v.stockUnit})`,
            actorUserId: user.id,
          });
          itemVarianceCost = consumed.totalCostPoisha;
          shortageCostPoisha += consumed.totalCostPoisha;
          netDeltaByAccount.set(
            invAcct,
            (netDeltaByAccount.get(invAcct) ?? 0n) - consumed.totalCostPoisha,
          );
        } else if (deltaStored > 0) {
          const unitCost = v.defaultCostPoisha;
          const batchCode = `TUP-${v.sku}-${Date.now().toString().slice(-5)}`;
          itemVarianceCost = calculateScaledCostPoisha(
            unitCost,
            deltaStored,
            v.quantityScale,
          );
          surplusCostPoisha += itemVarianceCost;
          netDeltaByAccount.set(
            invAcct,
            (netDeltaByAccount.get(invAcct) ?? 0n) + itemVarianceCost,
          );

          const batch = await tx.stockBatch.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: v.id,
              batchCode,
              sourceType: 'ADJUSTMENT',
              unitCostPoisha: unitCost,
              initialQuantity: deltaStored,
              remainingQuantity: deltaStored,
            },
          });

          const nextLevel = await tx.stockLevel.upsert({
            where: {
              warehouseId_variantId: {
                warehouseId: warehouse.id,
                variantId: v.id,
              },
            },
            update: { quantityOnHand: { increment: deltaStored } },
            create: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: v.id,
              quantityOnHand: deltaStored,
            },
          });

          await tx.stockMovement.create({
            data: {
              organizationId: user.organizationId,
              businessId,
              warehouseId: warehouse.id,
              variantId: v.id,
              batchId: batch.id,
              movementType: StockMovementType.ADJUSTMENT_ADD,
              quantityDelta: deltaStored,
              balanceAfter: nextLevel.quantityOnHand,
              unitCostPoisha: unitCost,
              totalCostPoisha: itemVarianceCost,
              referenceType: 'MATERIAL_TRUE_UP',
              note:
                item.note?.trim() ||
                `Month-end surplus count (+${fromStoredQty(deltaStored, v.quantityScale)} ${v.stockUnit})`,
              createdById: user.id,
            },
          });
        }

        adjustments.push({
          variantId: v.id,
          sku: v.sku,
          stockUnit: v.stockUnit,
          bookDisplayQty: fromStoredQty(currentStored, v.quantityScale),
          physicalDisplayQty: fromStoredQty(physicalStored, v.quantityScale),
          varianceDisplayQty: fromStoredQty(deltaStored, v.quantityScale),
          varianceCostPoisha: itemVarianceCost,
        });
      }

      const lines: BalancedJournalLineInput[] = [];
      let totalInventoryDelta = 0n;
      for (const [acctCode, delta] of netDeltaByAccount.entries()) {
        if (delta === 0n) continue;
        totalInventoryDelta += delta;
        if (delta > 0n) {
          lines.push({
            accountCode: acctCode,
            debitPoisha: delta,
            creditPoisha: 0n,
            description: 'Material inventory true-up surplus',
          });
        } else {
          lines.push({
            accountCode: acctCode,
            debitPoisha: 0n,
            creditPoisha: -delta,
            description: 'Material inventory true-up shortage',
          });
        }
      }
      if (totalInventoryDelta < 0n) {
        lines.push({
          accountCode: '5200',
          debitPoisha: -totalInventoryDelta,
          creditPoisha: 0n,
          description: 'Material usage variance write-off',
        });
      } else if (totalInventoryDelta > 0n) {
        lines.push({
          accountCode: '5200',
          debitPoisha: 0n,
          creditPoisha: totalInventoryDelta,
          description: 'Material variance recovery offset',
        });
      }

      if (lines.length >= 2) {
        await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.EXPENSE,
          description: `Month-end raw material usage variance`,
          lines,
        });
      }

      return { shortageCostPoisha, surplusCostPoisha, adjustments };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'MATERIAL_TRUE_UP_COMPLETED',
      entityType: 'StockLevel',
      after: {
        itemsChecked: result.adjustments.length,
        shortageCostPoisha: result.shortageCostPoisha,
        surplusCostPoisha: result.surplusCostPoisha,
      },
    });

    return result;
  }

  /**
   * Cutnex / Laser Fabrication Job Counter:
   * Supports BOTH "Our Sheet (sq.ft. auto-deducted)" AND "Customer's Own Sheet (Cutting Only, zero inventory impact)".
   */
  async createFabricationJob(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateFabricationJobDto,
  ) {
    const isOurStock = dto.materialSource === 'OUR_STOCK';
    const areaSqFt = Number(dto.areaSqFt || 0);

    let sheetVariant: {
      id: string;
      sku: string;
      stockUnit: string;
      quantityScale: number;
      product: { inventoryAccountCode: string };
    } | null = null;
    if (isOurStock && dto.sheetVariantId) {
      const found = await this.prisma.client.productVariant.findFirst({
        where: {
          id: dto.sheetVariantId,
          organizationId: user.organizationId,
          businessId,
        },
        select: {
          id: true,
          sku: true,
          stockUnit: true,
          quantityScale: true,
          product: { select: { inventoryAccountCode: true } },
        },
      });
      if (!found) {
        throw new NotFoundException('Selected metal sheet variant not found.');
      }
      sheetVariant = found;
    }

    const materialChargePoisha = isOurStock
      ? bdtToPoisha(dto.materialChargeBdt ?? 0)
      : 0n;
    const cuttingChargePoisha = bdtToPoisha(dto.cuttingChargeBdt);
    const gasConsumableCostPoisha = bdtToPoisha(dto.gasConsumableCostBdt ?? 0);
    const totalRevenuePoisha = materialChargePoisha + cuttingChargePoisha;

    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { invoicePrefix: true },
    });
    const stamp = getDhakaTodayString().replace(/-/g, '');
    const jobNumber = `JOB-${business?.invoicePrefix || 'FAB'}-${stamp}-${randomBytes(2).toString('hex').toUpperCase()}`;

    const paymentMethod = dto.paymentMethod || 'CASH';
    const targetStatus = dto.status || MtoJobStatus.DELIVERED;

    const created = await this.prisma.client.$transaction(async (tx) => {
      let materialCostPoisha = 0n;

      if (isOurStock && sheetVariant && areaSqFt > 0) {
        const warehouse = await this.inventory.getDefaultWarehouse(
          tx,
          user.organizationId,
          businessId,
        );
        const storedToIssue = Math.max(
          1,
          toStoredQty(areaSqFt, sheetVariant.quantityScale),
        );
        const issued = await this.inventory.issueStockInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: sheetVariant.id,
          quantity: storedToIssue,
          referenceType: 'FABRICATION_JOB',
          referenceId: jobNumber,
          note: `${dto.title.trim()} — ${areaSqFt} ${sheetVariant.stockUnit}`,
          actorUserId: user.id,
        });
        materialCostPoisha = issued.totalCostPoisha;
      }

      const totalCostPoisha = materialCostPoisha + gasConsumableCostPoisha;
      const specsJson =
        dto.dimensionsLabel ||
        dto.billableAreaSqFt !== undefined ||
        areaSqFt > 0
          ? {
              ...(dto.dimensionsLabel
                ? { dimensionsLabel: dto.dimensionsLabel.trim() }
                : {}),
              actualAreaSqFt: areaSqFt,
              billableAreaSqFt: dto.billableAreaSqFt ?? areaSqFt,
            }
          : undefined;

      let linkedCustomerId: string | null = null;
      const trimmedPhone = dto.customerPhone?.trim();
      if (trimmedPhone) {
        const normalizedPhone =
          normalizeBdPhone(trimmedPhone) || trimmedPhone.replace(/[^\d]/g, '');
        if (normalizedPhone && normalizedPhone !== '01000000000') {
          const cust = await tx.customer.upsert({
            where: {
              businessId_normalizedPhone: { businessId, normalizedPhone },
            },
            update: {
              ...(dto.customerName?.trim()
                ? { name: dto.customerName.trim() }
                : {}),
              phone: trimmedPhone,
            },
            create: {
              organizationId: user.organizationId,
              businessId,
              normalizedPhone,
              name: dto.customerName?.trim() || 'Fabrication Client',
              phone: trimmedPhone,
            },
            select: { id: true },
          });
          linkedCustomerId = cust.id;
        }
      }

      const initialPaidPoisha =
        paymentMethod !== 'DUE' ? totalRevenuePoisha : 0n;

      const job = await tx.mtoJobTicket.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          jobNumber,
          customerId: linkedCustomerId,
          variantId: sheetVariant?.id ?? null,
          title: dto.title.trim(),
          quantity: 1,
          status: targetStatus,
          ...(specsJson ? { specsJson } : {}),
          materialSource: isOurStock ? 'OUR_STOCK' : 'CUSTOMER_SUPPLIED',
          sheetVariantId: sheetVariant?.id ?? null,
          areaSqFt: areaSqFt > 0 ? areaSqFt : null,
          materialChargePoisha,
          cuttingChargePoisha,
          gasConsumableCostPoisha,
          machineMinutes: dto.machineMinutes ?? 0,
          gasConsumedUnits: dto.gasConsumedUnits ?? null,
          customerName: dto.customerName?.trim() || null,
          customerPhone: trimmedPhone || null,
          paymentMethod,
          paidPoisha: initialPaidPoisha,
          assignedEmployeeId: dto.assignedEmployeeId || null,
          materialCostPoisha,
          overheadPoisha: gasConsumableCostPoisha,
          totalCostPoisha,
          completedAt:
            targetStatus === MtoJobStatus.DELIVERED ? new Date() : null,
          createdById: user.id,
          note: dto.note?.trim() || null,
          ...(sheetVariant && isOurStock && areaSqFt > 0
            ? {
                materialUsages: {
                  create: {
                    variantId: sheetVariant.id,
                    quantityUsed: toStoredQty(
                      areaSqFt,
                      sheetVariant.quantityScale,
                    ),
                    totalCostPoisha: materialCostPoisha,
                  },
                },
              }
            : {}),
        },
        include: {
          variant: { select: { sku: true, variantName: true } },
          assignedEmployee: { select: { fullName: true } },
        },
      });

      // Atomic Double-Entry Posting:
      // - If DELIVERED now: recognize 4015 Material Sales vs 4050 Cutting Service + COGS
      // - If QUEUED/FABRICATING: defer revenue (2200 Advance if prepaid) & move sheet cost to 1210 WIP
      const payAccount =
        paymentMethod === 'BANK'
          ? '1010'
          : paymentMethod === 'BKASH' || paymentMethod === 'NAGAD'
            ? '1020'
            : paymentMethod === 'DUE'
              ? '1110'
              : '1000';
      const sheetInvAccount =
        sheetVariant?.product.inventoryAccountCode || '1200';
      const lines: BalancedJournalLineInput[] = [];

      if (targetStatus === MtoJobStatus.DELIVERED) {
        if (totalRevenuePoisha > 0n) {
          lines.push({
            accountCode: payAccount,
            debitPoisha: totalRevenuePoisha,
            creditPoisha: 0n,
            description: `Fabrication job ${jobNumber} (${paymentMethod})`,
          });
          if (materialChargePoisha > 0n) {
            lines.push({
              accountCode: '4015',
              debitPoisha: 0n,
              creditPoisha: materialChargePoisha,
              description: `Sheet & raw material sale (${jobNumber})`,
            });
          }
          if (cuttingChargePoisha > 0n) {
            lines.push({
              accountCode: '4050',
              debitPoisha: 0n,
              creditPoisha: cuttingChargePoisha,
              description: `Laser cutting & fabrication service (${jobNumber})`,
            });
          }
        }
        if (materialCostPoisha > 0n) {
          lines.push(
            {
              accountCode: '5000',
              debitPoisha: materialCostPoisha,
              creditPoisha: 0n,
              description: `Sheet material COGS (${jobNumber})`,
            },
            {
              accountCode: sheetInvAccount,
              debitPoisha: 0n,
              creditPoisha: materialCostPoisha,
              description: `Sheet stock consumed (${jobNumber})`,
            },
          );
        }
      } else {
        // Queued / In-Progress job: defer revenue until delivery!
        if (totalRevenuePoisha > 0n && paymentMethod !== 'DUE') {
          lines.push(
            {
              accountCode: payAccount,
              debitPoisha: totalRevenuePoisha,
              creditPoisha: 0n,
              description: `Prepaid fabrication deposit (${jobNumber})`,
            },
            {
              accountCode: '2200',
              debitPoisha: 0n,
              creditPoisha: totalRevenuePoisha,
              description: `Unearned Customer Advance for queued job (${jobNumber})`,
            },
          );
        }
        if (materialCostPoisha > 0n) {
          lines.push(
            {
              accountCode: '1210',
              debitPoisha: materialCostPoisha,
              creditPoisha: 0n,
              description: `WIP sheet material allocated (${jobNumber})`,
            },
            {
              accountCode: sheetInvAccount,
              debitPoisha: 0n,
              creditPoisha: materialCostPoisha,
              description: `Sheet stock issued to WIP (${jobNumber})`,
            },
          );
        }
      }

      let postedJournalId: string | null = null;
      if (lines.length >= 2) {
        const journal = await this.ledger.postBalancedEntryInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType:
            targetStatus === MtoJobStatus.DELIVERED
              ? JournalSourceType.POS_SALE
              : JournalSourceType.PRODUCTION_ISSUE,
          sourceId: job.id,
          description: `Fabrication Job ${jobNumber}: ${dto.title.trim()}`,
          lines,
        });
        postedJournalId = journal.id;
      }

      if (initialPaidPoisha > 0n) {
        await tx.mtoJobPayment.create({
          data: {
            organizationId: user.organizationId,
            businessId,
            mtoJobTicketId: job.id,
            amountPoisha: initialPaidPoisha,
            paymentAccountCode: payAccount,
            referenceNo: jobNumber,
            note: `Initial counter payment (${paymentMethod})`,
            journalEntryId: postedJournalId,
            createdById: user.id,
          },
        });
      }

      return { job, materialCostPoisha };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'FABRICATION_JOB_CREATED',
      entityType: 'MtoJobTicket',
      entityId: created.job.id,
      after: {
        jobNumber,
        materialSource: dto.materialSource,
        areaSqFt,
        totalRevenuePoisha,
      },
    });

    return created.job;
  }

  // ==========================================================================
  // DAILY WASTAGE LOGGING & SELLABLE SCRAP RECOVERY (Cutnex Offcuts / Factory)
  // ==========================================================================

  async getScrapSummary(organizationId: string, businessId: string) {
    const [logs, sales] = await Promise.all([
      this.prisma.client.scrapLog.findMany({
        where: { organizationId, businessId },
        include: {
          sourceVariant: {
            select: { sku: true, variantName: true, stockUnit: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.client.scrapSale.findMany({
        where: { organizationId, businessId },
        orderBy: { soldAt: 'desc' },
        take: 40,
      }),
    ]);

    const pileMap = new Map<
      string,
      { materialType: string; loggedKg: number; soldKg: number; availableKg: number }
    >();
    let totalScrapRevenuePoisha = 0n;
    let totalWastageCostPoisha = 0n;

    for (const l of logs) {
      totalWastageCostPoisha += l.estimatedCostLostPoisha;
      const cur = pileMap.get(l.materialType) || {
        materialType: l.materialType,
        loggedKg: 0,
        soldKg: 0,
        availableKg: 0,
      };
      cur.loggedKg += l.scrapWeightKg;
      cur.availableKg = Math.max(0, cur.loggedKg - cur.soldKg);
      pileMap.set(l.materialType, cur);
    }

    for (const s of sales) {
      totalScrapRevenuePoisha += s.saleAmountPoisha;
      const cur = pileMap.get(s.materialType) || {
        materialType: s.materialType,
        loggedKg: 0,
        soldKg: 0,
        availableKg: 0,
      };
      cur.soldKg += s.weightKgSold;
      cur.availableKg = Math.max(0, cur.loggedKg - cur.soldKg);
      pileMap.set(s.materialType, cur);
    }

    const totalAvailableKg = [...pileMap.values()].reduce(
      (s, p) => s + p.availableKg,
      0,
    );

    return {
      totalAvailableKg: Math.round(totalAvailableKg * 100) / 100,
      totalScrapRevenuePoisha,
      totalWastageCostPoisha,
      piles: [...pileMap.values()],
      logs,
      sales,
    };
  }

  async logScrapWastage(
    user: AuthenticatedUser,
    businessId: string,
    dto: LogScrapDto,
  ) {
    let sourceVariant: {
      id: string;
      sku: string;
      stockUnit: string;
      quantityScale: number;
      product: { inventoryAccountCode: string };
    } | null = null;

    if (dto.sourceVariantId) {
      const found = await this.prisma.client.productVariant.findFirst({
        where: {
          id: dto.sourceVariantId,
          organizationId: user.organizationId,
          businessId,
        },
        select: {
          id: true,
          sku: true,
          stockUnit: true,
          quantityScale: true,
          product: { select: { inventoryAccountCode: true } },
        },
      });
      if (!found) {
        throw new NotFoundException('Source material variant not found.');
      }
      sourceVariant = found;
    }

    const deductedDisplayQty = Number(dto.deductedDisplayQty || 0);

    return this.prisma.client.$transaction(async (tx) => {
      let estimatedCostLostPoisha = 0n;

      if (sourceVariant && deductedDisplayQty > 0) {
        const warehouse = await this.inventory.getDefaultWarehouse(
          tx,
          user.organizationId,
          businessId,
        );
        const storedQty = Math.max(
          1,
          toStoredQty(deductedDisplayQty, sourceVariant.quantityScale),
        );
        const issued = await this.inventory.issueStockInTx(tx, {
          organizationId: user.organizationId,
          businessId,
          warehouseId: warehouse.id,
          variantId: sourceVariant.id,
          quantity: storedQty,
          referenceType: 'SCRAP_LOG',
          referenceId: dto.materialType.trim(),
          note:
            dto.note?.trim() ||
            `Scrap wastage ${deductedDisplayQty} ${sourceVariant.stockUnit} (${dto.scrapWeightKg} kg)`,
          actorUserId: user.id,
        });
        estimatedCostLostPoisha = issued.totalCostPoisha;

        if (estimatedCostLostPoisha > 0n) {
          const sourceInvAccount =
            sourceVariant.product.inventoryAccountCode || '1200';
          await this.ledger.postBalancedEntryInTx(tx, {
            organizationId: user.organizationId,
            businessId,
            actorUserId: user.id,
            sourceType: JournalSourceType.EXPENSE,
            description: `Scrap wastage write-off (${sourceVariant.sku} · ${dto.scrapWeightKg} kg)`,
            lines: [
              {
                accountCode: '5200',
                debitPoisha: estimatedCostLostPoisha,
                creditPoisha: 0n,
                description: `Material wastage (${dto.materialType.trim()})`,
              },
              {
                accountCode: sourceInvAccount,
                debitPoisha: 0n,
                creditPoisha: estimatedCostLostPoisha,
                description: `Wasted sheet/material stock (${sourceVariant.sku})`,
              },
            ],
          });
        }
      }

      return tx.scrapLog.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          sourceVariantId: sourceVariant?.id ?? null,
          materialType: dto.materialType.trim(),
          deductedDisplayQty,
          scrapWeightKg: dto.scrapWeightKg,
          estimatedCostLostPoisha,
          note: dto.note?.trim() || null,
          loggedById: user.id,
        },
        include: {
          sourceVariant: {
            select: { sku: true, variantName: true, stockUnit: true },
          },
        },
      });
    });
  }

  async sellScrap(
    user: AuthenticatedUser,
    businessId: string,
    dto: SellScrapDto,
  ) {
    const saleAmountPoisha = bdtToPoisha(dto.saleAmountBdt);
    const paymentCode = dto.paymentAccountCode?.trim() || '1000';

    const created = await this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.POS_SALE,
        description: `Scrap Sale: ${dto.materialType.trim()} (${dto.weightKgSold} kg)${dto.buyerName ? ` to ${dto.buyerName}` : ''}`,
        lines: [
          {
            accountCode: paymentCode,
            debitPoisha: saleAmountPoisha,
            creditPoisha: 0n,
            description: `Scrap sale proceeds (${dto.weightKgSold} kg)`,
          },
          {
            accountCode: '4040',
            debitPoisha: 0n,
            creditPoisha: saleAmountPoisha,
            description: `Scrap & wastage recovery (${dto.materialType.trim()})`,
          },
        ],
      });

      return tx.scrapSale.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          materialType: dto.materialType.trim(),
          weightKgSold: dto.weightKgSold,
          saleAmountPoisha,
          buyerName: dto.buyerName?.trim() || null,
          paymentAccountCode: paymentCode,
          journalEntryId: journal.id,
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
      });
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'SCRAP_SOLD',
      entityType: 'ScrapSale',
      entityId: created.id,
      after: {
        materialType: created.materialType,
        weightKgSold: created.weightKgSold,
        saleAmountPoisha,
      },
    });

    return created;
  }

  // ==========================================================================
  // CUTNEX SHEET REMNANTS RACK (USABLE RECTANGULAR OFFCUTS)
  // ==========================================================================

  async listSheetRemnants(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.sheetRemnant.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL'
          ? { status: status as SheetRemnantStatus }
          : {}),
      },
      include: {
        sourceVariant: {
          select: { id: true, sku: true, variantName: true, stockUnit: true },
        },
        consumedByJob: {
          select: { id: true, jobNumber: true, title: true },
        },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 150,
    });
  }

  async createSheetRemnant(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateSheetRemnantDto,
  ) {
    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { invoicePrefix: true },
    });
    if (!biz) throw new NotFoundException('Business workspace not found.');

    const areaSqFt =
      Math.round(((dto.widthInch * dto.heightInch) / 144) * 100) / 100;
    const stamp = getDhakaTodayString().replace(/-/g, '');
    const remnantCode = `REM-${biz.invoicePrefix}-${stamp}-${randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await this.prisma.client.sheetRemnant.create({
      data: {
        organizationId: user.organizationId,
        businessId,
        sourceVariantId: dto.sourceVariantId || null,
        remnantCode,
        materialLabel: dto.materialLabel.trim(),
        thicknessMm: dto.thicknessMm ?? null,
        widthInch: dto.widthInch,
        heightInch: dto.heightInch,
        areaSqFt,
        estimatedCostPoisha: bdtToPoisha(dto.estimatedCostBdt ?? 0),
        status: SheetRemnantStatus.AVAILABLE,
        note: dto.note?.trim() || null,
      },
      include: {
        sourceVariant: { select: { sku: true, variantName: true } },
      },
    });

    await this.audit.log({
      organizationId: user.organizationId,
      businessId,
      actorUserId: user.id,
      action: 'SHEET_REMNANT_REGISTERED',
      entityType: 'SheetRemnant',
      entityId: created.id,
      after: {
        remnantCode,
        dimensions: `${dto.widthInch}x${dto.heightInch}in`,
        areaSqFt,
      },
    });

    return created;
  }

  async updateSheetRemnantStatus(
    user: AuthenticatedUser,
    businessId: string,
    remnantId: string,
    dto: UpdateSheetRemnantStatusDto,
  ) {
    const existing = await this.prisma.client.sheetRemnant.findFirst({
      where: { id: remnantId, organizationId: user.organizationId, businessId },
    });
    if (!existing) throw new NotFoundException('Sheet remnant not found.');

    return this.prisma.client.sheetRemnant.update({
      where: { id: existing.id },
      data: {
        status: dto.status as SheetRemnantStatus,
        ...(dto.consumedByJobId !== undefined
          ? { consumedByJobId: dto.consumedByJobId || null }
          : {}),
        ...(dto.note !== undefined ? { note: dto.note.trim() || null } : {}),
      },
    });
  }

  // ==========================================================================
  // CUTNEX CUSTOMER-SUPPLIED MATERIAL CUSTODY (OFF-BALANCE-SHEET)
  // ==========================================================================

  async listCustomerMaterialLots(
    organizationId: string,
    businessId: string,
    status?: string,
  ) {
    return this.prisma.client.customerMaterialLot.findMany({
      where: {
        organizationId,
        businessId,
        ...(status && status !== 'ALL'
          ? { status: status as CustomerMaterialStatus }
          : {}),
      },
      include: {
        movements: {
          include: {
            mtoJobTicket: { select: { jobNumber: true, title: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createCustomerMaterialLot(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateCustomerMaterialLotDto,
  ) {
    const biz = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId: user.organizationId },
      select: { invoicePrefix: true },
    });
    if (!biz) throw new NotFoundException('Business workspace not found.');

    const normalizedPhone =
      normalizeBdPhone(dto.customerPhone) ||
      dto.customerPhone.replace(/[^\d]/g, '');
    const stamp = getDhakaTodayString().replace(/-/g, '');
    const lotCode = `CML-${biz.invoicePrefix}-${stamp}-${randomBytes(2).toString('hex').toUpperCase()}`;

    return this.prisma.client.$transaction(async (tx) => {
      let customerId: string | null = null;
      if (normalizedPhone && normalizedPhone !== '01000000000') {
        const customer = await tx.customer.upsert({
          where: {
            businessId_normalizedPhone: { businessId, normalizedPhone },
          },
          update: {
            name: dto.customerName.trim(),
            phone: dto.customerPhone.trim(),
          },
          create: {
            organizationId: user.organizationId,
            businessId,
            normalizedPhone,
            name: dto.customerName.trim(),
            phone: dto.customerPhone.trim(),
          },
          select: { id: true },
        });
        customerId = customer.id;
      }

      return tx.customerMaterialLot.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          customerId,
          customerName: dto.customerName.trim(),
          customerPhone: dto.customerPhone.trim(),
          lotCode,
          materialDescription: dto.materialDescription.trim(),
          thicknessMm: dto.thicknessMm ?? null,
          sheetCount: dto.sheetCount ?? 1,
          totalAreaSqFt: dto.totalAreaSqFt,
          remainingAreaSqFt: dto.totalAreaSqFt,
          status: CustomerMaterialStatus.IN_CUSTODY,
          note: dto.note?.trim() || null,
          movements: {
            create: {
              type: CustomerMaterialMoveType.IN_RECEIPT,
              areaSqFt: dto.totalAreaSqFt,
              note: `Initial customer sheet receipt (${dto.sheetCount ?? 1} sheet(s))`,
              createdById: user.id,
            },
          },
        },
        include: { movements: true },
      });
    });
  }

  async moveCustomerMaterial(
    user: AuthenticatedUser,
    businessId: string,
    lotId: string,
    dto: MoveCustomerMaterialDto,
  ) {
    const lot = await this.prisma.client.customerMaterialLot.findFirst({
      where: { id: lotId, organizationId: user.organizationId, businessId },
    });
    if (!lot) throw new NotFoundException('Customer material custody lot not found.');

    const moveType = dto.type as CustomerMaterialMoveType;
    const isAddition = moveType === CustomerMaterialMoveType.IN_RECEIPT;

    if (!isAddition && dto.areaSqFt > lot.remainingAreaSqFt + 0.001) {
      throw new BadRequestException(
        `Requested area (${dto.areaSqFt} sq.ft) exceeds remaining customer material in custody (${lot.remainingAreaSqFt.toFixed(2)} sq.ft).`,
      );
    }

    const nextRemaining = isAddition
      ? Math.round((lot.remainingAreaSqFt + dto.areaSqFt) * 100) / 100
      : Math.max(
          0,
          Math.round((lot.remainingAreaSqFt - dto.areaSqFt) * 100) / 100,
        );
    const nextTotal = isAddition
      ? Math.round((lot.totalAreaSqFt + dto.areaSqFt) * 100) / 100
      : lot.totalAreaSqFt;

    let nextStatus: CustomerMaterialStatus = lot.status;
    if (nextRemaining <= 0.001) {
      nextStatus =
        moveType === CustomerMaterialMoveType.OUT_RETURN
          ? CustomerMaterialStatus.RETURNED
          : CustomerMaterialStatus.CONSUMED;
    } else if (nextRemaining < nextTotal) {
      nextStatus = CustomerMaterialStatus.PARTIAL_USED;
    } else {
      nextStatus = CustomerMaterialStatus.IN_CUSTODY;
    }

    return this.prisma.client.$transaction(async (tx) => {
      await tx.customerMaterialMovement.create({
        data: {
          lotId: lot.id,
          type: moveType,
          areaSqFt: dto.areaSqFt,
          mtoJobTicketId: dto.mtoJobTicketId || null,
          note: dto.note?.trim() || null,
          createdById: user.id,
        },
      });

      return tx.customerMaterialLot.update({
        where: { id: lot.id },
        data: {
          totalAreaSqFt: nextTotal,
          remainingAreaSqFt: nextRemaining,
          status: nextStatus,
        },
        include: {
          movements: {
            include: { mtoJobTicket: { select: { jobNumber: true, title: true } } },
            orderBy: { createdAt: 'desc' },
            take: 15,
          },
        },
      });
    });
  }

  // ==========================================================================
  // CUTNEX MTO JOB DUE COLLECTION & PRINTABLE JOB INVOICE
  // ==========================================================================

  async recordMtoJobPayment(
    user: AuthenticatedUser,
    businessId: string,
    jobId: string,
    dto: RecordMtoJobPaymentDto,
  ) {
    const job = await this.prisma.client.mtoJobTicket.findFirst({
      where: { id: jobId, organizationId: user.organizationId, businessId },
    });
    if (!job) throw new NotFoundException('MTO / Fabrication job not found.');

    const totalBilledPoisha = job.materialChargePoisha + job.cuttingChargePoisha;
    const duePoisha =
      totalBilledPoisha > job.paidPoisha
        ? totalBilledPoisha - job.paidPoisha
        : 0n;
    const amountPoisha = bdtToPoisha(dto.amountBdt);

    if (amountPoisha <= 0n) {
      throw new BadRequestException('Payment amount must be greater than zero.');
    }
    if (totalBilledPoisha > 0n && amountPoisha > duePoisha) {
      throw new BadRequestException(
        `Payment exceeds remaining balance due (${Number(duePoisha) / 100} BDT) on job ${job.jobNumber}.`,
      );
    }

    const payCode = dto.paymentAccountCode?.trim() || '1000';
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
    const creditAccount =
      job.status === MtoJobStatus.DELIVERED ? '1110' : '2200';

    return this.prisma.client.$transaction(async (tx) => {
      const journal = await this.ledger.postBalancedEntryInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.POS_SALE,
        sourceId: job.id,
        entryDate: paymentDate,
        description: `Fabrication Job Payment (${job.jobNumber})${dto.referenceNo ? ` · ${dto.referenceNo}` : ''}`,
        lines: [
          {
            accountCode: payCode,
            debitPoisha: amountPoisha,
            creditPoisha: 0n,
            description: `Payment collected via ${payCode} (${job.jobNumber})`,
          },
          {
            accountCode: creditAccount,
            debitPoisha: 0n,
            creditPoisha: amountPoisha,
            description:
              creditAccount === '1110'
                ? `Customer receivable settled (${job.jobNumber})`
                : `Advance deposit received for queued job (${job.jobNumber})`,
          },
        ],
      });

      const payment = await tx.mtoJobPayment.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          mtoJobTicketId: job.id,
          paymentDate,
          amountPoisha,
          paymentAccountCode: payCode,
          referenceNo: dto.referenceNo?.trim() || null,
          note: dto.note?.trim() || null,
          journalEntryId: journal.id,
          createdById: user.id,
        },
      });

      const updatedJob = await tx.mtoJobTicket.update({
        where: { id: job.id },
        data: { paidPoisha: { increment: amountPoisha } },
      });

      return {
        payment,
        paidPoisha: updatedJob.paidPoisha,
        duePoisha:
          totalBilledPoisha > updatedJob.paidPoisha
            ? totalBilledPoisha - updatedJob.paidPoisha
            : 0n,
      };
    });
  }

  async getMtoJobInvoice(
    organizationId: string,
    businessId: string,
    jobId: string,
  ) {
    const [business, job] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId },
        select: {
          name: true,
          phone: true,
          email: true,
          address: true,
          buildingInfo: true,
          invoicePrefix: true,
        },
      }),
      this.prisma.client.mtoJobTicket.findFirst({
        where: { id: jobId, organizationId, businessId },
        include: {
          assignedEmployee: { select: { fullName: true, employeeCode: true } },
          payments: { orderBy: { paymentDate: 'asc' } },
          materialUsages: {
            include: {
              variant: {
                select: {
                  sku: true,
                  variantName: true,
                  stockUnit: true,
                  quantityScale: true,
                  product: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    if (!business) throw new NotFoundException('Business workspace not found.');
    if (!job) throw new NotFoundException('Fabrication job not found.');

    const totalBilledPoisha = job.materialChargePoisha + job.cuttingChargePoisha;
    const duePoisha =
      totalBilledPoisha > job.paidPoisha
        ? totalBilledPoisha - job.paidPoisha
        : 0n;

    return {
      business,
      invoiceNumber: `INV-${job.jobNumber}`,
      issuedAt: job.createdAt,
      customer: {
        name: job.customerName || 'Walk-in Client',
        phone: job.customerPhone || '—',
        address: null,
      },
      job,
      payments: job.payments,
      financials: {
        sheetChargePoisha: job.materialChargePoisha,
        cuttingChargePoisha: job.cuttingChargePoisha,
        billedTotalPoisha: totalBilledPoisha,
        paidPoisha: job.paidPoisha,
        duePoisha,
      },
      summary: {
        materialChargePoisha: job.materialChargePoisha,
        cuttingChargePoisha: job.cuttingChargePoisha,
        totalBilledPoisha,
        paidPoisha: job.paidPoisha,
        duePoisha,
      },
    };
  }

  /**
   * P2 Management Cost Analytics:
   * 1) Manufacturing Loaded Unit Economics (Khamari Agro):
   *    Compares Variable Manufacturing Cost/Unit (Materials + Absorbed Labour + Absorbed Overhead)
   *    against Full Loaded Cost/Unit (adding pro-rata unabsorbed factory rent, ads, logistics, OpEx).
   * 2) Fabrication & Laser Machine-Hour Analytics (Cutnex):
   *    Tracks Revenue, Cutting Service, Gas Consumables, Machine Maintenance, and Net Contribution per Machine Hour.
   */
  async getCostAnalytics(
    organizationId: string,
    businessId: string,
    filter?: { period?: string; from?: string; to?: string },
  ) {
    const resolvedPeriod = resolveOverviewPeriod(
      filter?.period || 'THIS_MONTH',
      filter?.from,
      filter?.to,
    );
    const hasRange = Boolean(resolvedPeriod.startDate || resolvedPeriod.endDate);
    const rangeFilter: { gte?: Date; lt?: Date } = {};
    if (resolvedPeriod.startDate) rangeFilter.gte = resolvedPeriod.startDate;
    if (resolvedPeriod.endDate) rangeFilter.lt = resolvedPeriod.endDate;

    const [
      completedOrders,
      deliveredOrderItems,
      accounts,
      glLines,
      mtoJobs,
      maintenanceAgg,
      scrapSalesAgg,
    ] = await Promise.all([
      this.prisma.client.productionOrder.findMany({
        where: {
          organizationId,
          businessId,
          status: ProductionStatus.COMPLETED,
          ...(hasRange ? { completedAt: rangeFilter } : {}),
        },
        include: {
          outputVariant: {
            select: {
              id: true,
              sku: true,
              variantName: true,
              retailPricePoisha: true,
              product: { select: { id: true, name: true } },
            },
          },
        },
      }),
      this.prisma.client.orderItem.findMany({
        where: {
          organizationId,
          businessId,
          order: {
            status: { in: ['DELIVERED', 'PARTIAL_DELIVERED'] },
            ...(hasRange ? { deliveredAt: rangeFilter } : {}),
          },
        },
        select: {
          variantId: true,
          quantity: true,
          deliveredQuantity: true,
          unitPricePoisha: true,
          lineTotalPoisha: true,
        },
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
          ...(hasRange ? { journalEntry: { entryDate: rangeFilter } } : {}),
        },
        _sum: { debitPoisha: true, creditPoisha: true },
      }),
      this.prisma.client.mtoJobTicket.findMany({
        where: {
          organizationId,
          businessId,
          status: { not: MtoJobStatus.CANCELLED },
          ...(hasRange ? { createdAt: rangeFilter } : {}),
        },
        select: {
          id: true,
          status: true,
          areaSqFt: true,
          machineMinutes: true,
          gasConsumedUnits: true,
          materialChargePoisha: true,
          cuttingChargePoisha: true,
          materialCostPoisha: true,
          gasConsumableCostPoisha: true,
          labourCostPoisha: true,
          overheadPoisha: true,
        },
      }),
      this.prisma.client.assetMaintenanceLog.aggregate({
        where: {
          organizationId,
          businessId,
          ...(hasRange ? { maintenanceDate: rangeFilter } : {}),
        },
        _sum: { costPoisha: true },
      }),
      this.prisma.client.scrapSale.aggregate({
        where: {
          organizationId,
          businessId,
          ...(hasRange ? { soldAt: rangeFilter } : {}),
        },
        _sum: { saleAmountPoisha: true },
      }),
    ]);

    // Net period unabsorbed OpEx (excluding 6600 depreciation) + 5100 delivery fees
    const acctById = new Map(accounts.map((a) => [a.id, a]));
    let periodOperatingOverheadPoisha = 0n;
    let periodDeliveryLogisticsPoisha = 0n;
    let periodMarketingAdsPoisha = 0n;
    for (const row of glLines) {
      const acct = acctById.get(row.accountId);
      if (!acct) continue;
      const net = (row._sum.debitPoisha ?? 0n) - (row._sum.creditPoisha ?? 0n);
      if (acct.code === '5100') {
        periodDeliveryLogisticsPoisha += net;
      } else if (acct.code === '6000') {
        periodMarketingAdsPoisha += net;
      } else if (acct.type === 'EXPENSE' && acct.code !== '6600') {
        // Includes 6190/6290 negative contra balances automatically so ZERO double-counting!
        periodOperatingOverheadPoisha += net;
      }
    }
    const totalPeriodIndirectPoolPoisha =
      (periodOperatingOverheadPoisha > 0n ? periodOperatingOverheadPoisha : 0n) +
      (periodMarketingAdsPoisha > 0n ? periodMarketingAdsPoisha : 0n) +
      (periodDeliveryLogisticsPoisha > 0n ? periodDeliveryLogisticsPoisha : 0n);

    // Aggregate sold stats per variantId
    const salesByVariant = new Map<
      string,
      { unitsSold: number; revenuePoisha: bigint }
    >();
    for (const oi of deliveredOrderItems) {
      if (!oi.variantId) continue;
      const qty = oi.deliveredQuantity ?? oi.quantity;
      if (qty <= 0) continue;
      const prev = salesByVariant.get(oi.variantId) ?? {
        unitsSold: 0,
        revenuePoisha: 0n,
      };
      prev.unitsSold += qty;
      prev.revenuePoisha += oi.unitPricePoisha * BigInt(qty);
      salesByVariant.set(oi.variantId, prev);
    }

    // Aggregate manufactured unit economics per output variant
    const mfgMap = new Map<
      string,
      {
        variantId: string;
        sku: string;
        productName: string;
        variantName: string;
        retailPricePoisha: bigint;
        unitsProduced: number;
        totalMaterialPoisha: bigint;
        totalLabourPoisha: bigint;
        totalOverheadPoisha: bigint;
      }
    >();

    let grandTotalUnitsProduced = 0;
    for (const po of completedOrders) {
      const produced = Math.max(0, po.goodYieldQuantity || 0);
      if (produced <= 0) continue;
      grandTotalUnitsProduced += produced;
      const v = po.outputVariant;
      const existing = mfgMap.get(v.id) ?? {
        variantId: v.id,
        sku: v.sku,
        productName: v.product.name,
        variantName: v.variantName,
        retailPricePoisha: v.retailPricePoisha,
        unitsProduced: 0,
        totalMaterialPoisha: 0n,
        totalLabourPoisha: 0n,
        totalOverheadPoisha: 0n,
      };
      existing.unitsProduced += produced;
      existing.totalMaterialPoisha +=
        po.rawMaterialCostPoisha + po.packagingCostPoisha;
      existing.totalLabourPoisha += po.directLabourPoisha;
      existing.totalOverheadPoisha += po.overheadPoisha;
      mfgMap.set(v.id, existing);
    }

    const totalSoldVolume = Array.from(salesByVariant.values()).reduce(
      (s, v) => s + v.unitsSold,
      0,
    );
    const allocationBasisUnits = Math.max(
      1,
      grandTotalUnitsProduced > 0 ? grandTotalUnitsProduced : totalSoldVolume,
    );
    const overheadPerUnitPoisha =
      totalPeriodIndirectPoolPoisha / BigInt(allocationBasisUnits);

    const manufacturingUnits = Array.from(mfgMap.values()).map((m) => {
      const denom = BigInt(Math.max(1, m.unitsProduced));
      const directMaterialPerUnitPoisha = m.totalMaterialPoisha / denom;
      const directLabourPerUnitPoisha = m.totalLabourPoisha / denom;
      const factoryOverheadPerUnitPoisha = m.totalOverheadPoisha / denom;
      const variableUnitCostPoisha =
        directMaterialPerUnitPoisha +
        directLabourPerUnitPoisha +
        factoryOverheadPerUnitPoisha;
      const fullLoadedUnitCostPoisha =
        variableUnitCostPoisha + overheadPerUnitPoisha;

      const sales = salesByVariant.get(m.variantId);
      const avgSellingPricePoisha =
        sales && sales.unitsSold > 0
          ? sales.revenuePoisha / BigInt(sales.unitsSold)
          : m.retailPricePoisha;

      const variableMarginPerUnitPoisha =
        avgSellingPricePoisha - variableUnitCostPoisha;
      const loadedNetMarginPerUnitPoisha =
        avgSellingPricePoisha - fullLoadedUnitCostPoisha;
      const loadedMarginPct =
        avgSellingPricePoisha > 0n
          ? Number((loadedNetMarginPerUnitPoisha * 10000n) / avgSellingPricePoisha) /
            100
          : 0;

      return {
        variantId: m.variantId,
        sku: m.sku,
        productName: m.productName,
        variantName: m.variantName,
        unitsProduced: m.unitsProduced,
        unitsSold: sales?.unitsSold ?? 0,
        directMaterialPerUnitPoisha,
        directLabourPerUnitPoisha,
        factoryOverheadPerUnitPoisha,
        variableUnitCostPoisha,
        allocatedIndirectPerUnitPoisha: overheadPerUnitPoisha,
        fullLoadedUnitCostPoisha,
        avgSellingPricePoisha,
        variableMarginPerUnitPoisha,
        loadedNetMarginPerUnitPoisha,
        loadedMarginPct,
      };
    });

    // Cutnex Laser / Machine-Hour Economics
    let totalMachineMinutes = 0;
    let totalAreaSqFt = 0;
    let totalGasUnits = 0;
    let deliveredJobs = 0;
    let sheetMaterialRevenuePoisha = 0n;
    let cuttingServiceRevenuePoisha = 0n;
    let sheetMaterialCostPoisha = 0n;
    let gasConsumableCostPoisha = 0n;

    for (const job of mtoJobs) {
      totalMachineMinutes += job.machineMinutes || 0;
      totalAreaSqFt += job.areaSqFt || 0;
      totalGasUnits += job.gasConsumedUnits || 0;
      if (job.status === MtoJobStatus.DELIVERED) {
        deliveredJobs++;
      }
      sheetMaterialRevenuePoisha += job.materialChargePoisha;
      cuttingServiceRevenuePoisha += job.cuttingChargePoisha;
      sheetMaterialCostPoisha += job.materialCostPoisha;
      gasConsumableCostPoisha += job.gasConsumableCostPoisha;
    }

    const totalBilledRevenuePoisha =
      sheetMaterialRevenuePoisha + cuttingServiceRevenuePoisha;
    const maintenanceCostPoisha = maintenanceAgg._sum.costPoisha ?? 0n;
    const scrapRecoveredPoisha = scrapSalesAgg._sum.saleAmountPoisha ?? 0n;
    const netContributionPoisha =
      totalBilledRevenuePoisha +
      scrapRecoveredPoisha -
      sheetMaterialCostPoisha -
      gasConsumableCostPoisha -
      maintenanceCostPoisha;

    const totalMachineHours = Math.round((totalMachineMinutes / 60) * 100) / 100;
    const perHour = (poisha: bigint): bigint =>
      totalMachineMinutes > 0
        ? (poisha * 60n) / BigInt(totalMachineMinutes)
        : 0n;

    const avgPricePerSqFtPoisha =
      totalAreaSqFt > 0
        ? BigInt(Math.round(Number(totalBilledRevenuePoisha) / totalAreaSqFt))
        : 0n;

    return {
      period: {
        key: resolvedPeriod.periodKey,
        from: resolvedPeriod.startDate?.toISOString() ?? null,
        to: resolvedPeriod.endDate?.toISOString() ?? null,
      },
      manufacturing: {
        totalUnitsProduced: grandTotalUnitsProduced,
        periodUnabsorbedOpexPoisha: periodOperatingOverheadPoisha,
        periodMarketingAdsPoisha,
        periodDeliveryLogisticsPoisha,
        totalIndirectPoolPoisha: totalPeriodIndirectPoolPoisha,
        allocatedIndirectPerUnitPoisha: overheadPerUnitPoisha,
        products: manufacturingUnits,
      },
      machineHours: {
        totalJobs: mtoJobs.length,
        deliveredJobs,
        totalAreaSqFt: Math.round(totalAreaSqFt * 100) / 100,
        totalMachineMinutes,
        totalMachineHours,
        totalGasUnits: Math.round(totalGasUnits * 100) / 100,
        sheetMaterialRevenuePoisha,
        cuttingServiceRevenuePoisha,
        totalBilledRevenuePoisha,
        sheetMaterialCostPoisha,
        gasConsumableCostPoisha,
        maintenanceCostPoisha,
        scrapRecoveredPoisha,
        netContributionPoisha,
        revenuePerMachineHourPoisha: perHour(totalBilledRevenuePoisha),
        cuttingRevenuePerMachineHourPoisha: perHour(cuttingServiceRevenuePoisha),
        gasCostPerMachineHourPoisha: perHour(gasConsumableCostPoisha),
        maintenanceCostPerMachineHourPoisha: perHour(maintenanceCostPoisha),
        netContributionPerMachineHourPoisha: perHour(netContributionPoisha),
        avgPricePerSqFtPoisha,
      },
    };
  }
}
