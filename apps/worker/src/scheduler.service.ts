import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import { BIZNEX_QUEUES } from './queues.constants';

@Injectable()
export class AutomationSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(AutomationSchedulerService.name);

  constructor(
    @InjectQueue(BIZNEX_QUEUES.AUTOMATION)
    private readonly automationQueue: Queue,
  ) {}

  async onModuleInit() {
    if (process.env.DISABLE_AUTOMATION_SCHEDULER === 'true') {
      return;
    }

    try {
      // 1) Auto Courier Status Polling: every 30 minutes
      await this.automationQueue.add(
        'cron-courier-poll',
        { task: 'COURIER_POLL_ALL' },
        {
          jobId: 'repeat:cron-courier-poll',
          repeat: { pattern: '*/30 * * * *' },
          removeOnComplete: 50,
          removeOnFail: 50,
        },
      );

      // 2) Low-Stock & FEFO Expiry Alert Digest: daily at 09:00 Asia/Dhaka (03:00 UTC)
      await this.automationQueue.add(
        'cron-stock-expiry-alerts',
        { task: 'STOCK_EXPIRY_ALERT_ALL' },
        {
          jobId: 'repeat:cron-stock-expiry-alerts',
          repeat: { pattern: '0 3 * * *' },
          removeOnComplete: 50,
          removeOnFail: 50,
        },
      );

      // 3) Nightly Ledger & Storefront Reconciliation: daily at 02:00 Asia/Dhaka (20:00 UTC)
      await this.automationQueue.add(
        'cron-nightly-reconciliation',
        { task: 'NIGHTLY_RECONCILIATION_ALL' },
        {
          jobId: 'repeat:cron-nightly-reconciliation',
          repeat: { pattern: '0 20 * * *' },
          removeOnComplete: 50,
          removeOnFail: 50,
        },
      );

      this.logger.log(
        'Registered 3 BullMQ repeatable cron jobs: Courier Poll (30m), Stock/FEFO Alerts (09:00 BDT), Nightly Reconciliation (02:00 BDT).',
      );
    } catch (err) {
      this.logger.warn(
        `Failed to register repeatable schedules: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
