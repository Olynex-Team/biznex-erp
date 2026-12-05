import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';

export const BIZNEX_QUEUES = {
  FRAUD_CHECK: 'biznex-fraud-check',
  COURIER_SYNC: 'biznex-courier-sync',
  WEBHOOK_DELIVERY: 'biznex-webhook-delivery',
  REPORT_EXPORT: 'biznex-report-export',
} as const;

type QueueName = (typeof BIZNEX_QUEUES)[keyof typeof BIZNEX_QUEUES];

@Injectable()
export class QueueProducerService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueProducerService.name);
  private readonly queues = new Map<QueueName, Queue>();
  private readonly enabled: boolean;

  constructor(private readonly config: ConfigService) {
    const redisUrl = (
      this.config.get<string>('REDIS_URL') ||
      process.env.REDIS_URL ||
      ''
    ).trim();

    if (!redisUrl || process.env.NODE_ENV === 'test') {
      this.enabled = false;
      return;
    }

    try {
      const parsed = new URL(redisUrl);
      const connection = {
        host: parsed.hostname,
        port: Number(parsed.port || 6379),
        password: parsed.password || undefined,
        maxRetriesPerRequest: null,
        enableOfflineQueue: false,
      };

      for (const name of Object.values(BIZNEX_QUEUES)) {
        this.queues.set(
          name,
          new Queue(name, {
            connection,
            defaultJobOptions: {
              attempts: 5,
              backoff: { type: 'exponential', delay: 2000 },
              removeOnComplete: 100,
              removeOnFail: 200,
            },
          }),
        );
      }
      this.enabled = true;
      this.logger.log(`BullMQ QueueProducer connected to ${parsed.hostname}:${connection.port}`);
    } catch (err) {
      this.enabled = false;
      this.logger.warn(
        `BullMQ QueueProducer disabled (invalid REDIS_URL): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async enqueueWebhookDelivery(data: {
    organizationId: string;
    businessId: string;
    connectorId?: string;
    event: string;
    targetUrl?: string;
    payload: Record<string, unknown>;
  }): Promise<{ queued: boolean; jobId?: string }> {
    const queue = this.queues.get(BIZNEX_QUEUES.WEBHOOK_DELIVERY);
    if (!this.enabled || !queue) return { queued: false };
    try {
      const job = await queue.add('deliver-webhook', data);
      return { queued: true, jobId: job.id ? String(job.id) : undefined };
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue webhook delivery, falling back to inline: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { queued: false };
    }
  }

  async enqueueFraudCheck(data: {
    businessId: string;
    normalizedPhone: string;
  }): Promise<{ queued: boolean; jobId?: string }> {
    const queue = this.queues.get(BIZNEX_QUEUES.FRAUD_CHECK);
    if (!this.enabled || !queue) return { queued: false };
    try {
      const job = await queue.add('fraud-check', data, {
        jobId: `fraud:${data.businessId}:${data.normalizedPhone}`,
        attempts: 3,
      });
      return { queued: true, jobId: job.id ? String(job.id) : undefined };
    } catch (err) {
      this.logger.debug(
        `Skipped enqueueFraudCheck: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { queued: false };
    }
  }

  async enqueueCourierSync(data: {
    businessId: string;
    provider?: string;
  }): Promise<{ queued: boolean; jobId?: string }> {
    const queue = this.queues.get(BIZNEX_QUEUES.COURIER_SYNC);
    if (!this.enabled || !queue) return { queued: false };
    try {
      const job = await queue.add('courier-sync', data, { attempts: 3 });
      return { queued: true, jobId: job.id ? String(job.id) : undefined };
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue courier sync: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { queued: false };
    }
  }

  async enqueueReportExport(data: {
    organizationId: string;
    businessId: string;
    actorUserId: string;
    reportType: 'TRIAL_BALANCE' | 'PNL_SUMMARY' | 'INVENTORY_VALUATION';
    from?: string;
    to?: string;
  }): Promise<{ queued: boolean; jobId?: string }> {
    const queue = this.queues.get(BIZNEX_QUEUES.REPORT_EXPORT);
    if (!this.enabled || !queue) return { queued: false };
    try {
      const job = await queue.add('report-export', data, { attempts: 3 });
      return { queued: true, jobId: job.id ? String(job.id) : undefined };
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue report export: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { queued: false };
    }
  }

  async onModuleDestroy() {
    await Promise.allSettled(
      Array.from(this.queues.values()).map((q) => q.close()),
    );
  }
}
