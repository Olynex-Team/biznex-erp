import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
  Prisma,
  ShipmentStatus,
  WebhookDeliveryStatus,
} from '@biznex/database';
import {
  calculateScaledCostPoisha,
  fromStoredQty,
  parseOperationalSettings,
} from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { QueueProducerService } from '../../common/queues/queue-producer.service';
import { WebhookDispatcherService } from '../../common/webhooks/webhook-dispatcher.service';
import { SmsService } from '../notifications/sms.service';

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly webhooks: WebhookDispatcherService,
    @Optional() private readonly smsService?: SmsService,
    @Optional() private readonly queues?: QueueProducerService,
  ) {}

  async listRuns(organizationId: string, businessId: string, limit = 30) {
    return this.prisma.client.automationRunLog.findMany({
      where: { organizationId, businessId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit)),
    });
  }

  /**
   * Nightly / On-Demand ERP Reconciliation:
   * 1) Checks Trial Balance exact equality (Dr === Cr).
   * 2) Compares physical StockBatch FIFO Valuation against GL Inventory (1200/1220/1230/1250).
   * 3) Flags overdue unsettled COD parcels (> 5 days).
   * 4) Detects & optionally auto-replays failed outbound storefront webhooks in last 24h.
   */
  async runReconciliation(params: {
    organizationId: string;
    businessId: string;
    triggeredBy?: 'CRON' | 'MANUAL';
    actorUserId?: string;
    replayFailedWebhooks?: boolean;
  }) {
    const startedAt = Date.now();
    const { organizationId, businessId } = params;
    const triggeredBy = params.triggeredBy ?? 'MANUAL';
    const overdueCutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const webhookCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [accounts, lineSums, batches, overdueCodCount, failedWebhooks] =
      await Promise.all([
        this.prisma.client.account.findMany({
          where: { organizationId, businessId, isActive: true },
          select: { id: true, code: true, subType: true },
        }),
        this.prisma.client.journalLine.groupBy({
          by: ['accountId'],
          where: { organizationId, businessId },
          _sum: { debitPoisha: true, creditPoisha: true },
        }),
        this.prisma.client.stockBatch.findMany({
          where: { organizationId, businessId, remainingQuantity: { gt: 0 } },
          select: {
            remainingQuantity: true,
            unitCostPoisha: true,
            variant: { select: { quantityScale: true } },
          },
        }),
        this.prisma.client.shipment.count({
          where: {
            organizationId,
            businessId,
            status: ShipmentStatus.DELIVERED,
            isCodSettled: false,
            deliveredAt: { lt: overdueCutoff },
          },
        }),
        this.prisma.client.webhookDeliveryLog.findMany({
          where: {
            organizationId,
            businessId,
            status: WebhookDeliveryStatus.FAILED,
            createdAt: { gte: webhookCutoff },
          },
          select: { id: true },
          take: 10,
        }),
      ]);

    const acctById = new Map(accounts.map((a) => [a.id, a]));
    let totalDebitPoisha = 0n;
    let totalCreditPoisha = 0n;
    let glWarehouseInventoryPoisha = 0n;

    for (const row of lineSums) {
      const debit = row._sum.debitPoisha ?? 0n;
      const credit = row._sum.creditPoisha ?? 0n;
      totalDebitPoisha += debit;
      totalCreditPoisha += credit;

      const acct = acctById.get(row.accountId);
      if (
        acct &&
        ['1200', '1220', '1230', '1250'].includes(acct.code)
      ) {
        glWarehouseInventoryPoisha += debit - credit;
      }
    }

    const trialBalanced = totalDebitPoisha === totalCreditPoisha;

    let physicalBatchValuationPoisha = 0n;
    for (const b of batches) {
      physicalBatchValuationPoisha += calculateScaledCostPoisha(
        b.unitCostPoisha,
        b.remainingQuantity,
        b.variant.quantityScale,
      );
    }

    const inventoryVariancePoisha =
      glWarehouseInventoryPoisha - physicalBatchValuationPoisha;
    const absInvVariance =
      inventoryVariancePoisha < 0n
        ? -inventoryVariancePoisha
        : inventoryVariancePoisha;

    let replayedWebhooks = 0;
    if (params.replayFailedWebhooks !== false && failedWebhooks.length > 0) {
      for (const wh of failedWebhooks) {
        try {
          await this.webhooks.replayDelivery(organizationId, businessId, wh.id);
          replayedWebhooks++;
        } catch {
          // keep reconciling even if storefront endpoint is temporarily unreachable
        }
      }
    }

    const hasWarnings =
      !trialBalanced ||
      absInvVariance > 100n || // > ৳1.00 rounding tolerance
      overdueCodCount > 0 ||
      failedWebhooks.length > 0;
    const status = !trialBalanced
      ? 'FAILED'
      : hasWarnings
        ? 'WARNING'
        : 'SUCCESS';

    const summaryText = !trialBalanced
      ? `CRITICAL: Trial Balance out of balance (Dr ${totalDebitPoisha} vs Cr ${totalCreditPoisha}).`
      : `Trial Balance EXACT MATCH · Inventory Variance ৳${(Number(inventoryVariancePoisha) / 100).toFixed(2)} · Overdue COD: ${overdueCodCount} · Replayed Webhooks: ${replayedWebhooks}/${failedWebhooks.length}`;

    const metrics = {
      trialBalanced,
      totalDebitPoisha: totalDebitPoisha.toString(),
      totalCreditPoisha: totalCreditPoisha.toString(),
      glWarehouseInventoryPoisha: glWarehouseInventoryPoisha.toString(),
      physicalBatchValuationPoisha: physicalBatchValuationPoisha.toString(),
      inventoryVariancePoisha: inventoryVariancePoisha.toString(),
      overdueCodCount,
      failedWebhooksFound: failedWebhooks.length,
      replayedWebhooks,
    };

    const durationMs = Math.max(1, Date.now() - startedAt);
    const log = await this.prisma.client.automationRunLog.create({
      data: {
        organizationId,
        businessId,
        jobType: 'NIGHTLY_RECONCILIATION',
        status,
        triggeredBy,
        summaryText,
        metricsJson: metrics as Prisma.InputJsonValue,
        durationMs,
      },
    });

    await this.audit.log({
      organizationId,
      businessId,
      actorUserId: params.actorUserId ?? null,
      action: 'AUTOMATION_RECONCILIATION_RUN',
      entityType: 'AutomationRunLog',
      entityId: log.id,
      after: { status, triggeredBy, overdueCodCount, replayedWebhooks },
    });

    return { log, metrics };
  }

  /**
   * Automated Low-Stock & FEFO Expiry Alert Scanner:
   * Scans scaled warehouse stock & expiring batches (<30 days), dispatches SMS digest
   * to configured autoAlertPhone (or business.phone), and writes AutomationRunLog.
   */
  async runStockAndExpiryAlerts(params: {
    organizationId: string;
    businessId: string;
    triggeredBy?: 'CRON' | 'MANUAL';
    actorUserId?: string;
  }) {
    const startedAt = Date.now();
    const { organizationId, businessId } = params;
    const triggeredBy = params.triggeredBy ?? 'MANUAL';
    const expiry30Cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [biz, levels, expiringBatches] = await Promise.all([
      this.prisma.client.business.findFirst({
        where: { id: businessId, organizationId },
        select: { id: true, name: true, phone: true, operationalSettings: true },
      }),
      this.prisma.client.stockLevel.findMany({
        where: { organizationId, businessId },
        include: {
          variant: {
            select: {
              sku: true,
              stockUnit: true,
              quantityScale: true,
              product: { select: { name: true, lowStockAlertAt: true, trackInventory: true } },
            },
          },
        },
      }),
      this.prisma.client.stockBatch.findMany({
        where: {
          organizationId,
          businessId,
          remainingQuantity: { gt: 0 },
          expiresAt: { not: null, lte: expiry30Cutoff },
        },
        include: {
          variant: {
            select: { sku: true, stockUnit: true, quantityScale: true },
          },
        },
        orderBy: { expiresAt: 'asc' },
        take: 25,
      }),
    ]);

    if (!biz) throw new NotFoundException('Business workspace not found.');
    const opSettings = parseOperationalSettings(biz.operationalSettings);

    const lowStockItems = opSettings.enableLowStockAlerts
      ? levels
          .filter((l) => l.variant.product.trackInventory)
          .map((l) => {
            const avail = fromStoredQty(
              Math.max(0, l.quantityOnHand - l.quantityAllocated),
              l.variant.quantityScale,
            );
            return {
              sku: l.variant.sku,
              name: l.variant.product.name,
              available: avail,
              unit: l.variant.stockUnit,
              threshold: l.variant.product.lowStockAlertAt,
            };
          })
          .filter((i) => i.available <= i.threshold)
      : [];

    const expiringItems = opSettings.enableFefoExpiryAlerts
      ? expiringBatches.map((b) => ({
          sku: b.variant.sku,
          batchCode: b.batchCode,
          remaining: fromStoredQty(b.remainingQuantity, b.variant.quantityScale),
          unit: b.variant.stockUnit,
          expiresAt: b.expiresAt?.toISOString().slice(0, 10) ?? null,
        }))
      : [];

    const alertPhone = (opSettings.autoAlertPhone || biz.phone || '').trim();
    let smsDispatched = false;

    if ((lowStockItems.length > 0 || expiringItems.length > 0) && alertPhone && this.smsService) {
      const topLow = lowStockItems
        .slice(0, 3)
        .map((i) => `${i.sku}:${i.available}${i.unit}`)
        .join(', ');
      const message = `[Biznex Alert - ${biz.name}] Low Stock: ${lowStockItems.length} SKU(s)${topLow ? ` (${topLow})` : ''}. Expiring <30d: ${expiringItems.length} batch(es).`;
      await this.smsService
        .sendSms({
          organizationId,
          businessId,
          phone: alertPhone,
          message,
          eventType: 'AUTOMATION_STOCK_EXPIRY_ALERT',
        })
        .then(() => {
          smsDispatched = true;
        })
        .catch((err) => {
          this.logger.warn(`Alert SMS error: ${err instanceof Error ? err.message : String(err)}`);
        });
    }

    const status =
      lowStockItems.length > 0 || expiringItems.length > 0 ? 'WARNING' : 'SUCCESS';
    const summaryText = `Low Stock SKUs: ${lowStockItems.length} · Expiring Batches (<30d): ${expiringItems.length}${smsDispatched ? ` · Alert SMS sent to ${alertPhone}` : ''}`;

    const metrics = {
      lowStockCount: lowStockItems.length,
      expiringCount: expiringItems.length,
      smsDispatched,
      alertPhone: alertPhone || null,
      lowStockPreview: lowStockItems.slice(0, 10),
      expiringPreview: expiringItems.slice(0, 10),
    };

    const log = await this.prisma.client.automationRunLog.create({
      data: {
        organizationId,
        businessId,
        jobType: 'STOCK_EXPIRY_ALERT',
        status,
        triggeredBy,
        summaryText,
        metricsJson: metrics as Prisma.InputJsonValue,
        durationMs: Math.max(1, Date.now() - startedAt),
      },
    });

    return { log, metrics };
  }

  /**
   * Triggers active courier status polling (via BullMQ worker if Redis is connected).
   */
  async triggerCourierPoll(params: {
    organizationId: string;
    businessId: string;
    triggeredBy?: 'CRON' | 'MANUAL';
  }) {
    const startedAt = Date.now();
    const { organizationId, businessId } = params;
    const triggeredBy = params.triggeredBy ?? 'MANUAL';

    const activeShipmentsCount = await this.prisma.client.shipment.count({
      where: {
        organizationId,
        businessId,
        consignmentId: { not: null },
        status: {
          notIn: [
            ShipmentStatus.DELIVERED,
            ShipmentStatus.RETURNED,
            ShipmentStatus.CANCELLED,
          ],
        },
      },
    });

    const enq = this.queues
      ? await this.queues.enqueueCourierSync({ businessId, provider: 'STEADFAST' })
      : { queued: false };

    const summaryText = enq.queued
      ? `Queued BullMQ courier sync job #${enq.jobId} for ${activeShipmentsCount} active consignment(s).`
      : `Scanned ${activeShipmentsCount} active consignment(s) (configure REDIS_URL + apps/worker for automated background polling).`;

    const log = await this.prisma.client.automationRunLog.create({
      data: {
        organizationId,
        businessId,
        jobType: 'COURIER_POLL',
        status: enq.queued || activeShipmentsCount === 0 ? 'SUCCESS' : 'WARNING',
        triggeredBy,
        summaryText,
        metricsJson: {
          activeShipmentsCount,
          queuedToWorker: enq.queued,
          jobId: enq.jobId ?? null,
        } as Prisma.InputJsonValue,
        durationMs: Math.max(1, Date.now() - startedAt),
      },
    });

    return { log, queued: enq.queued, activeShipmentsCount };
  }
}
