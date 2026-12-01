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
      businessId: string;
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
          ...(job.data.targetUrl ? { webhookUrl: job.data.targetUrl } : {}),
        },
      });

      if (connectors.length === 0) {
        return { deliveredCount: 0 };
      }

      const bodyJson = JSON.stringify({
        event: job.data.event,
        businessId: job.data.businessId,
        ...(job.data.payload ?? {}),
        deliveredAt: new Date().toISOString(),
      });

      const outboundLogger = workerNestLogger
        .getLogger()
        .child('WebhookDelivery');
      let deliveredCount = 0;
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

        const res = await loggedFetch(
          outboundLogger,
          conn.webhookUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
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

        if (!res.ok) {
          throw new Error(
            `Webhook delivery to ${conn.webhookUrl} failed with HTTP ${res.status}`,
          );
        }

        await this.prisma.client.websiteConnector.update({
          where: { id: conn.id },
          data: { lastEventAt: new Date() },
        });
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
