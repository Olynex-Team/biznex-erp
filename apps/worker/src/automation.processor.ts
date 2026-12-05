import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import {
  IntegrationProvider,
  Prisma,
  ShipmentStatus,
  SmsStatus,
  WebhookDeliveryStatus,
} from '@biznex/database';
import { loggedFetch } from '@biznex/logger';
import {
  calculateScaledCostPoisha,
  fromStoredQty,
  normalizeBdPhone,
  parseOperationalSettings,
} from '@biznex/shared';
import { Job, Queue } from 'bullmq';
import { BIZNEX_QUEUES } from './queues.constants';
import { decryptWorkerJson } from './worker-crypto.util';
import { runLoggedJob, workerNestLogger } from './worker-logger';
import { WorkerPrismaService } from './worker-prisma.service';

@Processor(BIZNEX_QUEUES.AUTOMATION)
export class AutomationProcessor extends WorkerHost {
  private readonly logger = new Logger(AutomationProcessor.name);

  constructor(
    private readonly prisma: WorkerPrismaService,
    @InjectQueue(BIZNEX_QUEUES.COURIER_SYNC)
    private readonly courierSyncQueue: Queue,
  ) {
    super();
  }

  async process(
    job: Job<{ task: 'COURIER_POLL_ALL' | 'STOCK_EXPIRY_ALERT_ALL' | 'NIGHTLY_RECONCILIATION_ALL' }>,
  ): Promise<{ processedBusinesses: number }> {
    return runLoggedJob(BIZNEX_QUEUES.AUTOMATION, job, async () => {
      const businesses = await this.prisma.client.business.findMany({
        where: { isActive: true },
        select: {
          id: true,
          organizationId: true,
          name: true,
          phone: true,
          operationalSettings: true,
        },
      });

      if (job.data.task === 'COURIER_POLL_ALL') {
        let enqueued = 0;
        for (const biz of businesses) {
          const op = parseOperationalSettings(biz.operationalSettings);
          if (!op.enableAutoCourierPolling) continue;
          const activeCount = await this.prisma.client.shipment.count({
            where: {
              businessId: biz.id,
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
          if (activeCount === 0) continue;
          await this.courierSyncQueue.add('scheduled-courier-sync', {
            businessId: biz.id,
            provider: 'STEADFAST',
          });
          enqueued++;
        }
        this.logger.log(`Scheduled courier poll enqueued ${enqueued} business(es).`);
        return { processedBusinesses: enqueued };
      }

      if (job.data.task === 'STOCK_EXPIRY_ALERT_ALL') {
        const expiry30Cutoff = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        const smsLogger = workerNestLogger.getLogger().child('AutomationAlertSms');

        for (const biz of businesses) {
          const startedAt = Date.now();
          const op = parseOperationalSettings(biz.operationalSettings);
          if (!op.enableLowStockAlerts && !op.enableFefoExpiryAlerts) continue;

          const [levels, expiringBatches] = await Promise.all([
            this.prisma.client.stockLevel.findMany({
              where: { organizationId: biz.organizationId, businessId: biz.id },
              include: {
                variant: {
                  select: {
                    sku: true,
                    stockUnit: true,
                    quantityScale: true,
                    product: { select: { lowStockAlertAt: true, trackInventory: true } },
                  },
                },
              },
            }),
            this.prisma.client.stockBatch.count({
              where: {
                organizationId: biz.organizationId,
                businessId: biz.id,
                remainingQuantity: { gt: 0 },
                expiresAt: { not: null, lte: expiry30Cutoff },
              },
            }),
          ]);

          const lowCount = op.enableLowStockAlerts
            ? levels.filter(
                (l) =>
                  l.variant.product.trackInventory &&
                  fromStoredQty(
                    Math.max(0, l.quantityOnHand - l.quantityAllocated),
                    l.variant.quantityScale,
                  ) <= l.variant.product.lowStockAlertAt,
              ).length
            : 0;
          const expCount = op.enableFefoExpiryAlerts ? expiringBatches : 0;

          const phoneRaw = (op.autoAlertPhone || biz.phone || '').trim();
          let smsSent = false;

          if ((lowCount > 0 || expCount > 0) && phoneRaw) {
            const normalizedPhone =
              normalizeBdPhone(phoneRaw) || phoneRaw.replace(/[^\d]/g, '');
            const cred = await this.prisma.client.integrationCredential.findFirst({
              where: {
                organizationId: biz.organizationId,
                businessId: biz.id,
                provider: IntegrationProvider.SMS_GATEWAY,
                isActive: true,
              },
              orderBy: { updatedAt: 'desc' },
            });
            const message = `[Biznex Daily Alert - ${biz.name}] Low Stock: ${lowCount} SKU(s), Expiring (<30d): ${expCount} batch(es).`;
            if (cred) {
              const secrets = decryptWorkerJson({
                ciphertext: cred.encryptedPayload,
                iv: cred.iv,
                authTag: cred.authTag,
              });
              const form = new URLSearchParams({
                api_key: secrets.apiKey || '',
                senderid: secrets.senderId || '',
                number: normalizedPhone,
                message,
              });
              const apiUrl = secrets.apiUrl || 'https://bulksmsbd.net/api/smsapi';
              const res = await loggedFetch(
                smsLogger,
                apiUrl,
                { method: 'POST', body: form, signal: AbortSignal.timeout(8000) },
                { provider: 'BULKSMSBD', target: 'STOCK_EXPIRY_ALERT' },
              ).catch(() => null);
              smsSent = Boolean(res?.ok);
              await this.prisma.client.smsLog.create({
                data: {
                  organizationId: biz.organizationId,
                  businessId: biz.id,
                  recipientPhone: normalizedPhone,
                  eventType: 'AUTOMATION_STOCK_EXPIRY_ALERT',
                  message,
                  provider: 'BULKSMSBD',
                  status: smsSent ? SmsStatus.SENT : SmsStatus.FAILED,
                  providerResponse: res ? `HTTP ${res.status}` : 'Network error',
                },
              });
            }
          }

          await this.prisma.client.automationRunLog.create({
            data: {
              organizationId: biz.organizationId,
              businessId: biz.id,
              jobType: 'STOCK_EXPIRY_ALERT',
              status: lowCount > 0 || expCount > 0 ? 'WARNING' : 'SUCCESS',
              triggeredBy: 'CRON',
              summaryText: `Low Stock SKUs: ${lowCount} · Expiring Batches (<30d): ${expCount}${smsSent ? ' · SMS sent' : ''}`,
              metricsJson: { lowCount, expCount, smsSent } as Prisma.InputJsonValue,
              durationMs: Math.max(1, Date.now() - startedAt),
            },
          });
        }

        return { processedBusinesses: businesses.length };
      }

      if (job.data.task === 'NIGHTLY_RECONCILIATION_ALL') {
        const overdueCutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
        const webhookCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

        for (const biz of businesses) {
          const startedAt = Date.now();
          const [accounts, lineSums, batches, overdueCodCount, failedWebhooks] =
            await Promise.all([
              this.prisma.client.account.findMany({
                where: { organizationId: biz.organizationId, businessId: biz.id, isActive: true },
                select: { id: true, code: true },
              }),
              this.prisma.client.journalLine.groupBy({
                by: ['accountId'],
                where: { organizationId: biz.organizationId, businessId: biz.id },
                _sum: { debitPoisha: true, creditPoisha: true },
              }),
              this.prisma.client.stockBatch.findMany({
                where: { organizationId: biz.organizationId, businessId: biz.id, remainingQuantity: { gt: 0 } },
                select: {
                  remainingQuantity: true,
                  unitCostPoisha: true,
                  variant: { select: { quantityScale: true } },
                },
              }),
              this.prisma.client.shipment.count({
                where: {
                  organizationId: biz.organizationId,
                  businessId: biz.id,
                  status: ShipmentStatus.DELIVERED,
                  isCodSettled: false,
                  deliveredAt: { lt: overdueCutoff },
                },
              }),
              this.prisma.client.webhookDeliveryLog.count({
                where: {
                  organizationId: biz.organizationId,
                  businessId: biz.id,
                  status: WebhookDeliveryStatus.FAILED,
                  createdAt: { gte: webhookCutoff },
                },
              }),
            ]);

          const acctMap = new Map(accounts.map((a) => [a.id, a.code]));
          let totalDebit = 0n;
          let totalCredit = 0n;
          let glInv = 0n;
          for (const r of lineSums) {
            const d = r._sum?.debitPoisha ?? 0n;
            const c = r._sum?.creditPoisha ?? 0n;
            totalDebit += d;
            totalCredit += c;
            const code = acctMap.get(r.accountId);
            if (code && ['1200', '1220', '1230', '1250'].includes(code)) {
              glInv += d - c;
            }
          }
          let physInv = 0n;
          for (const b of batches) {
            physInv += calculateScaledCostPoisha(
              b.unitCostPoisha,
              b.remainingQuantity,
              b.variant.quantityScale,
            );
          }

          const balanced = totalDebit === totalCredit;
          const variance = glInv - physInv;
          const absVar = variance < 0n ? -variance : variance;
          const status = !balanced
            ? 'FAILED'
            : absVar > 100n || overdueCodCount > 0 || failedWebhooks > 0
              ? 'WARNING'
              : 'SUCCESS';

          await this.prisma.client.automationRunLog.create({
            data: {
              organizationId: biz.organizationId,
              businessId: biz.id,
              jobType: 'NIGHTLY_RECONCILIATION',
              status,
              triggeredBy: 'CRON',
              summaryText: `Trial Balance ${balanced ? 'EXACT MATCH' : 'MISMATCH'} · Inv Variance ৳${(Number(variance) / 100).toFixed(2)} · Overdue COD: ${overdueCodCount} · Failed Webhooks: ${failedWebhooks}`,
              metricsJson: {
                balanced,
                inventoryVariancePoisha: variance.toString(),
                overdueCodCount,
                failedWebhooks,
              } as Prisma.InputJsonValue,
              durationMs: Math.max(1, Date.now() - startedAt),
            },
          });
        }

        return { processedBusinesses: businesses.length };
      }

      return { processedBusinesses: 0 };
    });
  }
}
