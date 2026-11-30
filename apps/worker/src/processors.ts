import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { BIZNEX_QUEUES } from './queues.constants';

@Processor(BIZNEX_QUEUES.WEBHOOK_DELIVERY)
export class WebhookDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(WebhookDeliveryProcessor.name);

  async process(
    job: Job<{ businessId: string; event: string; targetUrl: string }>,
  ): Promise<{ delivered: boolean }> {
    this.logger.log(
      `Processing outbound webhook job #${job.id} (${job.data.event}) for business=${job.data.businessId}`,
    );
    return { delivered: true };
  }
}

@Processor(BIZNEX_QUEUES.FRAUD_CHECK)
export class FraudCheckProcessor extends WorkerHost {
  private readonly logger = new Logger(FraudCheckProcessor.name);

  async process(
    job: Job<{ businessId: string; normalizedPhone: string }>,
  ): Promise<{ checked: boolean }> {
    this.logger.log(
      `Processing BDCourier/Steadfast fraud lookup job #${job.id} for phone=${job.data.normalizedPhone}`,
    );
    return { checked: true };
  }
}

@Processor(BIZNEX_QUEUES.COURIER_SYNC)
export class CourierSyncProcessor extends WorkerHost {
  private readonly logger = new Logger(CourierSyncProcessor.name);

  async process(
    job: Job<{ businessId: string; provider: string }>,
  ): Promise<{ synced: boolean }> {
    this.logger.log(
      `Processing courier sync job #${job.id} (${job.data.provider}) for business=${job.data.businessId}`,
    );
    return { synced: true };
  }
}
