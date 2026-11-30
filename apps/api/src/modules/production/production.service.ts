import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceStatus,
  JournalSourceType,
  MtoJobStatus,
  Prisma,
  ProductionStatus,
} from '@biznex/database';
import { BalancedJournalLineInput, bdtToPoisha } from '@biznex/shared';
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
  CreateMtoJobDto,
  CreateProductionOrderDto,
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
}
