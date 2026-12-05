import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { loggedFetch } from '@biznex/logger';
import { Job } from 'bullmq';
import {
  CourierProvider,
  FraudRiskStatus,
  IntegrationProvider,
  OrderStatus,
  Prisma,
  ShipmentStatus,
  WebhookDeliveryStatus,
} from '@biznex/database';
import { normalizeBdPhone } from '@biznex/shared';
import { BIZNEX_QUEUES } from './queues.constants';
import { WorkerPrismaService } from './worker-prisma.service';
import {
  decryptWorkerJson,
  decryptWorkerString,
  signHmacSha256,
} from './worker-crypto.util';
import { runLoggedJob, workerNestLogger } from './worker-logger';

const TERMINAL_STATES: ShipmentStatus[] = [
  ShipmentStatus.DELIVERED,
  ShipmentStatus.RETURNED,
  ShipmentStatus.CANCELLED,
];

function normalizeSteadfastStatus(rawStatus?: string): ShipmentStatus {
  const s = (rawStatus || '').toLowerCase().trim();
  if (s.includes('partial')) return ShipmentStatus.PARTIAL_DELIVERED;
  if (s === 'delivered' || s.includes('delivered_approval_pending')) {
    return ShipmentStatus.DELIVERED;
  }
  if (s.includes('return') && s.includes('transit')) {
    return ShipmentStatus.RETURN_IN_TRANSIT;
  }
  if (s.includes('return')) return ShipmentStatus.RETURNED;
  if (s.includes('cancel')) return ShipmentStatus.CANCELLED;
  if (
    s.includes('transit') ||
    s.includes('pickup') ||
    s.includes('picked') ||
    s.includes('assign') ||
    s.includes('hub') ||
    s.includes('hold')
  ) {
    return ShipmentStatus.IN_TRANSIT;
  }
  return ShipmentStatus.BOOKED;
}

@Processor(BIZNEX_QUEUES.WEBHOOK_DELIVERY)
export class WebhookDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookDeliveryProcessor.name);

  constructor(private readonly prisma: WorkerPrismaService) {
    super();
  }

  async process(
    job: Job<{
      organizationId?: string;
      businessId: string;
      connectorId?: string;
      event: string;
      targetUrl?: string;
      payload?: Record<string, unknown>;
    }>,
  ): Promise<{ deliveredCount: number }> {
    return runLoggedJob(BIZNEX_QUEUES.WEBHOOK_DELIVERY, job, async () => {
      const connectors = await this.prisma.client.websiteConnector.findMany({
        where: {
          businessId: job.data.businessId,
          isActive: true,
          webhookUrl: { not: null },
          ...(job.data.connectorId ? { id: job.data.connectorId } : {}),
          ...(job.data.targetUrl ? { webhookUrl: job.data.targetUrl } : {}),
        },
      });

      if (connectors.length === 0) {
        return { deliveredCount: 0 };
      }

      const envelope: Record<string, unknown> = {
        event: job.data.event,
        type: job.data.event,
        timestamp: new Date().toISOString(),
        businessId: job.data.businessId,
        ...(job.data.payload ?? {}),
      };
      const bodyJson = JSON.stringify(envelope);

      const outboundLogger = workerNestLogger
        .getLogger()
        .child('WebhookDelivery');
      let deliveredCount = 0;
      const attemptCount = (job.attemptsMade ?? 0) + 1;

      for (const conn of connectors) {
        if (!conn.webhookUrl) continue;
        let signature = '';
        if (
          conn.webhookSecretEncrypted &&
          conn.webhookSecretIv &&
          conn.webhookSecretAuthTag
        ) {
          const secret = decryptWorkerString({
            ciphertext: conn.webhookSecretEncrypted,
            iv: conn.webhookSecretIv,
            authTag: conn.webhookSecretAuthTag,
          });
          signature = signHmacSha256(secret, bodyJson);
        }

        const startedAt = Date.now();
        let httpStatus: number | null = null;
        let responseSnippet: string | null = null;
        let status: WebhookDeliveryStatus = WebhookDeliveryStatus.FAILED;
        let failureMessage: string | null = null;

        try {
          const res = await loggedFetch(
            outboundLogger,
            conn.webhookUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Biznex-Event': job.data.event,
                ...(signature ? { 'X-Biznex-Signature': signature } : {}),
              },
              body: bodyJson,
              signal: AbortSignal.timeout(8000),
            },
            {
              provider: 'WEBHOOK',
              target: conn.domain,
              propagateRequestId: true,
            },
          );
          httpStatus = res.status;
          const responseText = await res.text().catch(() => '');
          responseSnippet = (responseText || `HTTP ${res.status}`).slice(0, 500);
          if (res.ok) {
            status = WebhookDeliveryStatus.SUCCESS;
          } else {
            failureMessage = `Webhook delivery to ${conn.webhookUrl} failed with HTTP ${res.status}`;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          responseSnippet = msg.slice(0, 500);
          failureMessage = `Webhook delivery to ${conn.webhookUrl} threw: ${msg}`;
        }

        const durationMs = Math.max(0, Date.now() - startedAt);

        await this.prisma.client.webhookDeliveryLog.create({
          data: {
            organizationId: conn.organizationId,
            businessId: conn.businessId,
            connectorId: conn.id,
            eventName: job.data.event,
            targetUrl: conn.webhookUrl,
            payloadJson: envelope as Prisma.InputJsonValue,
            status,
            httpStatus,
            responseSnippet,
            durationMs,
            attemptCount,
          },
        });

        await this.prisma.client.websiteConnector.update({
          where: { id: conn.id },
          data: { lastEventAt: new Date() },
        });

        if (failureMessage) {
          throw new Error(failureMessage);
        }

        deliveredCount++;
      }

      this.logger.log(
        `Delivered webhook job #${job.id} (${job.data.event}) to ${deliveredCount} connector(s).`,
      );
      return { deliveredCount };
    });
  }
}

@Processor(BIZNEX_QUEUES.FRAUD_CHECK)
export class FraudCheckProcessor extends WorkerHost {
  private readonly logger = new Logger(FraudCheckProcessor.name);

  constructor(private readonly prisma: WorkerPrismaService) {
    super();
  }

  async process(
    job: Job<{ businessId: string; normalizedPhone: string }>,
  ): Promise<{ checked: boolean; successRatePct: number | null }> {
    return runLoggedJob(BIZNEX_QUEUES.FRAUD_CHECK, job, async () => {
      const phone =
        normalizeBdPhone(job.data.normalizedPhone) || job.data.normalizedPhone;

      const business = await this.prisma.client.business.findUnique({
        where: { id: job.data.businessId },
        select: { id: true, organizationId: true },
      });
      if (!business) {
        return { checked: false, successRatePct: null };
      }

      const cred = await this.prisma.client.integrationCredential.findFirst({
        where: {
          organizationId: business.organizationId,
          businessId: business.id,
          provider: IntegrationProvider.BDCOURIER,
          isActive: true,
        },
        orderBy: { updatedAt: 'desc' },
      });

      const secrets = cred
        ? decryptWorkerJson({
            ciphertext: cred.encryptedPayload,
            iv: cred.iv,
            authTag: cred.authTag,
          })
        : {};
      const apiKey = secrets.apiKey || process.env.BDCOURIER_API_KEY;
      const baseUrl = (
        secrets.baseUrl ||
        process.env.BDCOURIER_BASE_URL ||
        'https://bdcourier.com/api'
      ).replace(/\/+$/, '');

      if (!apiKey) {
        this.logger.debug(
          `Skipping BDCourier job #${job.id}: no API key configured for business=${business.id}`,
        );
        return { checked: false, successRatePct: null };
      }

      const res = await loggedFetch(
        workerNestLogger.getLogger().child('FraudCheck'),
        `${baseUrl}/courier-check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ phone }),
          signal: AbortSignal.timeout(10_000),
        },
        { provider: 'BDCOURIER', target: 'courier-check' },
      );

      if (!res.ok) {
        throw new Error(`BDCourier returned HTTP ${res.status}`);
      }

      const json = (await res.json()) as Record<string, unknown>;
      const courierData = (json.courierData ||
        json.courier_data ||
        json.data ||
        json) as Record<string, Record<string, unknown>>;

      let totalParcels = 0;
      let totalDelivered = 0;
      let totalCancelled = 0;

      for (const name of [
        'steadfast',
        'pathao',
        'redx',
        'paperfly',
        'parceldex',
        'carrybee',
      ]) {
        const cd = courierData?.[name];
        if (!cd) continue;
        totalParcels += Number(
          cd.total_parcel ?? cd.total_parcels ?? cd.total ?? 0,
        );
        totalDelivered += Number(
          cd.success_parcel ?? cd.total_delivered ?? cd.delivered ?? cd.success ?? 0,
        );
        totalCancelled += Number(
          cd.cancelled_parcel ?? cd.total_cancelled ?? cd.cancelled ?? cd.returned ?? 0,
        );
      }

      const successRatePct =
        totalParcels > 0
          ? Math.round((totalDelivered / totalParcels) * 10000) / 100
          : null;

      await this.prisma.client.fraudScoreCache.upsert({
        where: {
          organizationId_normalizedPhone: {
            organizationId: business.organizationId,
            normalizedPhone: phone,
          },
        },
        update: {
          totalParcels,
          totalDelivered,
          totalCancelled,
          successRatePct,
          rawCourierData: courierData as Prisma.InputJsonValue,
          checkedAt: new Date(),
        },
        create: {
          organizationId: business.organizationId,
          normalizedPhone: phone,
          totalParcels,
          totalDelivered,
          totalCancelled,
          successRatePct,
          rawCourierData: courierData as Prisma.InputJsonValue,
        },
      });

      if (totalParcels >= 3 && successRatePct !== null) {
        const riskStatus =
          successRatePct < 55
            ? FraudRiskStatus.RISK
            : successRatePct < 80
              ? FraudRiskStatus.WARNING
              : FraudRiskStatus.SAFE;
        await this.prisma.client.order.updateMany({
          where: {
            businessId: business.id,
            normalizedPhone: phone,
            status: { in: [OrderStatus.PENDING, OrderStatus.FOLLOW_UP] },
            fraudStatus: { not: FraudRiskStatus.BLOCKED },
          },
          data: {
            fraudStatus: riskStatus,
            fraudSuccessRatePct: successRatePct,
            fraudTotalParcels: totalParcels,
          },
        });
      }

      this.logger.log(
        `BDCourier fraud check job #${job.id} completed (${phone}: ${successRatePct ?? 'N/A'}% across ${totalParcels} parcels)`,
      );
      return { checked: true, successRatePct };
    });
  }
}

@Processor(BIZNEX_QUEUES.COURIER_SYNC)
export class CourierSyncProcessor extends WorkerHost {
  private readonly logger = new Logger(CourierSyncProcessor.name);

  constructor(private readonly prisma: WorkerPrismaService) {
    super();
  }

  async process(
    job: Job<{ businessId: string; provider?: string }>,
  ): Promise<{ syncedCount: number }> {
    return runLoggedJob(BIZNEX_QUEUES.COURIER_SYNC, job, async () => {
      const cred = await this.prisma.client.integrationCredential.findFirst({
        where: {
          businessId: job.data.businessId,
          provider: IntegrationProvider.STEADFAST,
          isActive: true,
        },
        orderBy: { updatedAt: 'desc' },
      });

      if (!cred) {
        return { syncedCount: 0 };
      }

      const secrets = decryptWorkerJson({
        ciphertext: cred.encryptedPayload,
        iv: cred.iv,
        authTag: cred.authTag,
      });
      const baseUrl = (
        secrets.baseUrl || 'https://portal.packzy.com/api/v1'
      ).replace(/\/+$/, '');

      const activeShipments = await this.prisma.client.shipment.findMany({
        where: {
          businessId: job.data.businessId,
          provider: CourierProvider.STEADFAST,
          consignmentId: { not: null },
          status: { notIn: TERMINAL_STATES },
        },
        take: 50,
      });

      const outboundLogger = workerNestLogger.getLogger().child('CourierSync');
      let syncedCount = 0;
      for (const sh of activeShipments) {
        if (!sh.consignmentId) continue;
        try {
          const res = await loggedFetch(
            outboundLogger,
            `${baseUrl}/status_by_cid/${encodeURIComponent(sh.consignmentId)}`,
            {
              headers: {
                'Api-Key': secrets.apiKey || '',
                'Secret-Key': secrets.secretKey || '',
              },
              signal: AbortSignal.timeout(10_000),
            },
            { provider: 'STEADFAST', target: 'status_by_cid' },
          );
          if (!res.ok) continue;
          const data = (await res.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          const rawStatus = String(
            data.delivery_status || data.status || sh.providerStatus || 'in_review',
          );
          const nextStatus = normalizeSteadfastStatus(rawStatus);

          if (TERMINAL_STATES.includes(sh.status)) continue;

          await this.prisma.client.shipment.update({
            where: { id: sh.id },
            data: {
              providerStatus: rawStatus,
              status: nextStatus,
              lastSyncedAt: new Date(),
              ...(nextStatus === ShipmentStatus.DELIVERED && !sh.deliveredAt
                ? { deliveredAt: new Date() }
                : {}),
              ...(nextStatus === ShipmentStatus.RETURNED && !sh.returnedAt
                ? { returnedAt: new Date() }
                : {}),
            },
          });
          syncedCount++;
        } catch (err) {
          this.logger.warn(
            `Shipment sync warning (${sh.consignmentId}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      this.logger.log(
        `Courier sync job #${job.id} synced ${syncedCount}/${activeShipments.length} Steadfast shipment(s).`,
      );
      return { syncedCount };
    });
  }
}

@Processor(BIZNEX_QUEUES.REPORT_EXPORT)
export class ReportExportProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportExportProcessor.name);

  constructor(private readonly prisma: WorkerPrismaService) {
    super();
  }

  async process(
    job: Job<{
      organizationId: string;
      businessId: string;
      actorUserId: string;
      reportType: 'TRIAL_BALANCE' | 'PNL_SUMMARY' | 'INVENTORY_VALUATION';
      from?: string;
      to?: string;
    }>,
  ): Promise<{ reportType: string; totalDebitPoisha: string; totalCreditPoisha: string; rowCount: number }> {
    return runLoggedJob(BIZNEX_QUEUES.REPORT_EXPORT, job, async () => {
      const { organizationId, businessId, actorUserId, reportType, from, to } =
        job.data;

      let totalDebit = 0n;
      let totalCredit = 0n;
      let rowCount = 0;

      if (reportType === 'INVENTORY_VALUATION') {
        const batches = await this.prisma.client.stockBatch.findMany({
          where: { organizationId, businessId, remainingQuantity: { gt: 0 } },
          select: { remainingQuantity: true, unitCostPoisha: true },
        });
        rowCount = batches.length;
        for (const b of batches) {
          totalDebit += BigInt(b.remainingQuantity) * b.unitCostPoisha;
        }
        totalCredit = totalDebit;
      } else {
        const dateFilter: Prisma.DateTimeFilter = {};
        if (from) dateFilter.gte = new Date(from);
        if (to) dateFilter.lte = new Date(to);

        const lines = await this.prisma.client.journalLine.groupBy({
          by: ['accountId'],
          where: {
            journalEntry: {
              organizationId,
              businessId,
              ...(from || to ? { entryDate: dateFilter } : {}),
            },
          },
          _sum: { debitPoisha: true, creditPoisha: true },
        });
        rowCount = lines.length;
        for (const l of lines) {
          totalDebit += l._sum?.debitPoisha ?? 0n;
          totalCredit += l._sum?.creditPoisha ?? 0n;
        }
      }

      await this.prisma.client.auditLog.create({
        data: {
          organizationId,
          businessId,
          actorUserId,
          action: 'ASYNC_REPORT_EXPORTED',
          entityType: 'ReportExport',
          entityId: String(job.id ?? reportType),
          afterJson: {
            reportType,
            from: from ?? null,
            to: to ?? null,
            rowCount,
            totalDebitPoisha: totalDebit.toString(),
            totalCreditPoisha: totalCredit.toString(),
            balanced: totalDebit === totalCredit,
          },
        },
      });

      this.logger.log(
        `Async report export #${job.id} (${reportType}) completed: ${rowCount} rows.`,
      );
      return {
        reportType,
        totalDebitPoisha: totalDebit.toString(),
        totalCreditPoisha: totalCredit.toString(),
        rowCount,
      };
    });
  }
}
