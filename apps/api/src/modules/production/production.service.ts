import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountType,
  AttendanceStatus,
  JournalSourceType,
  MtoJobStatus,
  Prisma,
  ProductionStatus,
  StockMovementType,
} from '@biznex/database';
import {
  BalancedJournalLineInput,
  bdtToPoisha,
  calculateScaledCostPoisha,
  fromStoredQty,
  toStoredQty,
} from '@biznex/shared';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../ledger/ledger.service';
import {
  CompleteProductionOrderDto,
  ConsumeMtoMaterialDto,
  CreateBomDto,
  CreateFabricationJobDto,
  CreateMtoJobDto,
  CreateProductionOrderDto,
  LogScrapDto,
  MaterialTrueUpDto,
  QuickDailyOutputDto,
  SellScrapDto,
  StartProductionOrderDto,
  UpdateMtoJobDto,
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
        include: { components: true },
      });
      if (!bom) throw new NotFoundException('BOM version not found.');
      bomVersionId = bom.id;

      const batchMultiplier = dto.plannedQuantity / Math.max(1, bom.outputBatchSize);
      consumptionInputs = bom.components.map((c) => {
        const rawNeed =
          c.quantityPerBatch * batchMultiplier * (1 + Math.max(0, c.scrapPct) / 100);
        return {
          variantId: c.componentVariantId,
          plannedQuantity: Math.max(1, Math.ceil(rawNeed)),
          isPackaging: c.isPackaging,
        };
      });
    } else if (dto.customConsumptions && dto.customConsumptions.length > 0) {
      consumptionInputs = dto.customConsumptions.map((c) => ({
        variantId: c.variantId,
        plannedQuantity: c.plannedQuantity,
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
      include: { consumptions: true },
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

    const { rawMaterialCostPoisha, packagingCostPoisha } =
      await this.prisma.client.$transaction(async (tx) => {
        let rawTotal = 0n;
        let packTotal = 0n;

        for (const comp of order.consumptions) {
          const qtyToIssue = overrideMap.has(comp.id)
            ? overrideMap.get(comp.id)!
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

          await tx.productionConsumption.update({
            where: { id: comp.id },
            data: {
              actualConsumedQty: qtyToIssue,
              totalCostPoisha: costPoisha,
            },
          });
        }

        await tx.productionOrder.update({
          where: { id: order.id },
          data: {
            status: ProductionStatus.IN_PROGRESS,
            rawMaterialCostPoisha: rawTotal,
            packagingCostPoisha: packTotal,
            startedAt: new Date(),
          },
        });

        return { rawMaterialCostPoisha: rawTotal, packagingCostPoisha: packTotal };
      });

    const totalWipPoisha = rawMaterialCostPoisha + packagingCostPoisha;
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
      if (rawMaterialCostPoisha > 0n) {
        lines.push({
          accountCode: '1200',
          debitPoisha: 0n,
          creditPoisha: rawMaterialCostPoisha,
          description: `Raw materials issued (${order.orderNumber})`,
        });
      }
      if (packagingCostPoisha > 0n) {
        lines.push({
          accountCode: '1230',
          debitPoisha: 0n,
          creditPoisha: packagingCostPoisha,
          description: `Packaging issued (${order.orderNumber})`,
        });
      }

      const journal = await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.PRODUCTION_ISSUE,
        sourceId: order.id,
        description: `Production Material Issue: ${order.orderNumber}`,
        lines,
      });
      issueJournalEntryId = journal.id;

      await this.prisma.client.productionOrder.update({
        where: { id: order.id },
        data: { issueJournalEntryId },
      });
    }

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
        outputVariant: { include: { product: { select: { trackExpiry: true } } } },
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
      const received = await this.inventory.receiveBatchInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: order.warehouseId,
        variantId: order.outputVariantId,
        quantity: goodQty,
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

    // Balanced Double-Entry Posting for Production Yield
    if (grossProductionCostPoisha > 0n) {
      const lines: BalancedJournalLineInput[] = [];
      if (totalBatchCostPoisha > 0n) {
        lines.push({
          accountCode: '1220',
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
          accountCode: '2100',
          debitPoisha: 0n,
          creditPoisha: directLabourPoisha,
          description: `Direct production labour accrued (${order.orderNumber})`,
        });
      }
      if (overheadPoisha > 0n) {
        lines.push({
          accountCode: '6100',
          debitPoisha: 0n,
          creditPoisha: overheadPoisha,
          description: `Factory electricity/overhead absorbed (${order.orderNumber})`,
        });
      }

      if (lines.length >= 2) {
        const journal = await this.ledger.postBalancedEntry({
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PRODUCTION_YIELD,
          sourceId: order.id,
          description: `Production Yield ${order.orderNumber} (${goodQty} units @ batch ${batchCode})`,
          lines,
        });
        await this.prisma.client.productionOrder.update({
          where: { id: order.id },
          data: { yieldJournalEntryId: journal.id },
        });
      }
    }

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
                product: { select: { name: true } },
              },
            },
          },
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

    const updated = await this.prisma.client.mtoJobTicket.update({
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

    // Lock real manufacturing cost onto the linked OrderItem for accurate MTO order COGS
    if (job.orderItemId && nextTotal > 0n) {
      const unitCost = nextTotal / BigInt(Math.max(1, job.quantity));
      await this.prisma.client.orderItem.update({
        where: { id: job.orderItemId },
        data: { unitCostPoisha: unitCost },
      });
    }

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

    const { usage, issuedCostPoisha, nextTotal } =
      await this.prisma.client.$transaction(async (tx) => {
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
          quantity: dto.quantity,
          referenceType: 'MTO_JOB',
          referenceId: job.id,
          note: `Consumed on MTO Job ${job.jobNumber}`,
          actorUserId: user.id,
        });

        const createdUsage = await tx.mtoMaterialUsage.create({
          data: {
            mtoJobTicketId: job.id,
            variantId: dto.variantId,
            quantityUsed: dto.quantity,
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

        return {
          usage: createdUsage,
          issuedCostPoisha: issued.totalCostPoisha,
          nextTotal: computedTotal,
        };
      });

    if (issuedCostPoisha > 0n) {
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.PRODUCTION_ISSUE,
        sourceId: job.id,
        description: `MTO Raw Material Issue (${job.jobNumber})`,
        lines: [
          {
            accountCode: '1210',
            debitPoisha: issuedCostPoisha,
            creditPoisha: 0n,
            description: `WIP material for ${job.jobNumber}`,
          },
          {
            accountCode: '1200',
            debitPoisha: 0n,
            creditPoisha: issuedCostPoisha,
            description: `Raw materials issued (${usage.variant.sku})`,
          },
        ],
      });
    }

    return { usage, totalCostPoisha: nextTotal };
  }

  private async ensureScrapRevenueAccount(
    organizationId: string,
    businessId: string,
  ) {
    await this.prisma.client.account.upsert({
      where: { businessId_code: { businessId, code: '4040' } },
      update: {},
      create: {
        organizationId,
        businessId,
        code: '4040',
        name: 'Scrap & Wastage Recovery Revenue',
        type: AccountType.REVENUE,
        subType: 'SCRAP_RECOVERY',
        isSystem: true,
      },
    });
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
      include: { product: { select: { name: true } } },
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
              components: { include: { componentVariant: true } },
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
              components: { include: { componentVariant: true } },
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

      const totalBatchCostPoisha =
        wipMaterialPoisha > 0n
          ? wipMaterialPoisha + directLabourPoisha + overheadPoisha
          : outputVariant.defaultCostPoisha * BigInt(goodQty);

      const actualUnitCostPoisha =
        goodQty > 0 ? totalBatchCostPoisha / BigInt(goodQty) : 0n;

      const received = await this.inventory.receiveBatchInTx(tx, {
        organizationId: user.organizationId,
        businessId,
        warehouseId: warehouse.id,
        variantId: dto.outputVariantId,
        quantity: goodQty,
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

      return {
        prodOrder,
        rawMaterialCostPoisha,
        packagingCostPoisha,
        directLabourPoisha,
        overheadPoisha,
        totalBatchCostPoisha,
      };
    });

    if (txResult.rawMaterialCostPoisha + txResult.packagingCostPoisha > 0n) {
      const lines: BalancedJournalLineInput[] = [
        {
          accountCode: '1220',
          debitPoisha: txResult.totalBatchCostPoisha,
          creditPoisha: 0n,
          description: `Daily production yield ${orderNumber} (${goodQty} units)`,
        },
      ];
      if (txResult.rawMaterialCostPoisha > 0n) {
        lines.push({
          accountCode: '1200',
          debitPoisha: 0n,
          creditPoisha: txResult.rawMaterialCostPoisha,
          description: `Raw materials backflushed (${orderNumber})`,
        });
      }
      if (txResult.packagingCostPoisha > 0n) {
        lines.push({
          accountCode: '1230',
          debitPoisha: 0n,
          creditPoisha: txResult.packagingCostPoisha,
          description: `Packaging backflushed (${orderNumber})`,
        });
      }
      if (txResult.directLabourPoisha > 0n) {
        lines.push({
          accountCode: '2100',
          debitPoisha: 0n,
          creditPoisha: txResult.directLabourPoisha,
          description: `Standard labour absorbed (${orderNumber})`,
        });
      }
      if (txResult.overheadPoisha > 0n) {
        lines.push({
          accountCode: '6100',
          debitPoisha: 0n,
          creditPoisha: txResult.overheadPoisha,
          description: `Factory overhead absorbed (${orderNumber})`,
        });
      }

      if (lines.length >= 2) {
        const journal = await this.ledger.postBalancedEntry({
          organizationId: user.organizationId,
          businessId,
          actorUserId: user.id,
          sourceType: JournalSourceType.PRODUCTION_YIELD,
          sourceId: txResult.prodOrder.id,
          description: `Quick Daily Output ${orderNumber} (${goodQty} units)`,
          lines,
        });
        await this.prisma.client.productionOrder.update({
          where: { id: txResult.prodOrder.id },
          data: { yieldJournalEntryId: journal.id },
        });
      }
    }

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
        } else if (deltaStored > 0) {
          const unitCost = v.defaultCostPoisha;
          const batchCode = `TUP-${v.sku}-${Date.now().toString().slice(-5)}`;
          itemVarianceCost = calculateScaledCostPoisha(
            unitCost,
            deltaStored,
            v.quantityScale,
          );
          surplusCostPoisha += itemVarianceCost;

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

      return { shortageCostPoisha, surplusCostPoisha, adjustments };
    });

    const netVariance = result.shortageCostPoisha - result.surplusCostPoisha;
    if (netVariance > 0n) {
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        description: `Month-end raw material usage variance (net shortage)`,
        lines: [
          {
            accountCode: '5200',
            debitPoisha: netVariance,
            creditPoisha: 0n,
            description: 'Material usage variance write-off',
          },
          {
            accountCode: '1200',
            debitPoisha: 0n,
            creditPoisha: netVariance,
            description: 'Raw Material inventory true-up',
          },
        ],
      });
    } else if (netVariance < 0n) {
      const creditSurplus = -netVariance;
      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.EXPENSE,
        description: `Month-end raw material usage variance (net surplus)`,
        lines: [
          {
            accountCode: '1200',
            debitPoisha: creditSurplus,
            creditPoisha: 0n,
            description: 'Raw Material inventory surplus count',
          },
          {
            accountCode: '5200',
            debitPoisha: 0n,
            creditPoisha: creditSurplus,
            description: 'Material variance recovery offset',
          },
        ],
      });
    }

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
    } | null = null;
    if (isOurStock && dto.sheetVariantId) {
      const found = await this.prisma.client.productVariant.findFirst({
        where: {
          id: dto.sheetVariantId,
          organizationId: user.organizationId,
          businessId,
        },
        select: { id: true, sku: true, stockUnit: true, quantityScale: true },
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
    const targetStatus =
      dto.status ||
      (paymentMethod === 'DUE' ? MtoJobStatus.QUEUED : MtoJobStatus.DELIVERED);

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

      const job = await tx.mtoJobTicket.create({
        data: {
          organizationId: user.organizationId,
          businessId,
          jobNumber,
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
          customerName: dto.customerName?.trim() || null,
          customerPhone: dto.customerPhone?.trim() || null,
          paymentMethod,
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

      return { job, materialCostPoisha };
    });

    if (totalRevenuePoisha > 0n) {
      const debitAccount =
        paymentMethod === 'BANK'
          ? '1010'
          : paymentMethod === 'BKASH' || paymentMethod === 'NAGAD'
            ? '1020'
            : paymentMethod === 'DUE'
              ? '1110'
              : '1000';

      const lines: BalancedJournalLineInput[] = [
        {
          accountCode: debitAccount,
          debitPoisha: totalRevenuePoisha,
          creditPoisha: 0n,
          description: `Fabrication job ${jobNumber} (${paymentMethod})`,
        },
        {
          accountCode: '4010',
          debitPoisha: 0n,
          creditPoisha: totalRevenuePoisha,
          description: `${dto.materialSource === 'CUSTOMER_SUPPLIED' ? 'Toll cutting service' : 'Sheet + cutting sale'} (${jobNumber})`,
        },
      ];
      if (created.materialCostPoisha > 0n) {
        lines.push(
          {
            accountCode: '5000',
            debitPoisha: created.materialCostPoisha,
            creditPoisha: 0n,
            description: `Sheet material COGS (${jobNumber})`,
          },
          {
            accountCode: '1200',
            debitPoisha: 0n,
            creditPoisha: created.materialCostPoisha,
            description: `Sheet stock consumed (${jobNumber})`,
          },
        );
      }

      await this.ledger.postBalancedEntry({
        organizationId: user.organizationId,
        businessId,
        actorUserId: user.id,
        sourceType: JournalSourceType.POS_SALE,
        sourceId: created.job.id,
        description: `Fabrication Job ${jobNumber}: ${dto.title.trim()}`,
        lines,
      });
    }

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
    } | null = null;

    if (dto.sourceVariantId) {
      const found = await this.prisma.client.productVariant.findFirst({
        where: {
          id: dto.sourceVariantId,
          organizationId: user.organizationId,
          businessId,
        },
        select: { id: true, sku: true, stockUnit: true, quantityScale: true },
      });
      if (!found) {
        throw new NotFoundException('Source material variant not found.');
      }
      sourceVariant = found;
    }

    const deductedDisplayQty = Number(dto.deductedDisplayQty || 0);
    let estimatedCostLostPoisha = 0n;

    if (sourceVariant && deductedDisplayQty > 0) {
      const warehouse = await this.inventory.getDefaultWarehouse(
        this.prisma.client,
        user.organizationId,
        businessId,
      );
      const storedQty = Math.max(
        1,
        toStoredQty(deductedDisplayQty, sourceVariant.quantityScale),
      );
      const issued = await this.prisma.client.$transaction((tx) =>
        this.inventory.issueStockInTx(tx, {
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
        }),
      );
      estimatedCostLostPoisha = issued.totalCostPoisha;

      if (estimatedCostLostPoisha > 0n) {
        await this.ledger.postBalancedEntry({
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
              accountCode: '1200',
              debitPoisha: 0n,
              creditPoisha: estimatedCostLostPoisha,
              description: `Wasted sheet/material stock (${sourceVariant.sku})`,
            },
          ],
        });
      }
    }

    return this.prisma.client.scrapLog.create({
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
  }

  async sellScrap(
    user: AuthenticatedUser,
    businessId: string,
    dto: SellScrapDto,
  ) {
    const saleAmountPoisha = bdtToPoisha(dto.saleAmountBdt);
    const paymentCode = dto.paymentAccountCode?.trim() || '1000';

    await this.ensureScrapRevenueAccount(user.organizationId, businessId);

    const journal = await this.ledger.postBalancedEntry({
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

    const created = await this.prisma.client.scrapSale.create({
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
}
