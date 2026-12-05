import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import path from 'node:path';
import { BIZNEX_QUEUES } from './queues.constants';
import { WorkerPrismaService } from './worker-prisma.service';
import {
  CourierSyncProcessor,
  FraudCheckProcessor,
  ReportExportProcessor,
  WebhookDeliveryProcessor,
} from './processors';
import { AutomationProcessor } from './automation.processor';
import { AutomationSchedulerService } from './scheduler.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(__dirname, '../../../.env.local'),
        path.resolve(__dirname, '../../../.env'),
        path.resolve(process.cwd(), '.env.local'),
        path.resolve(process.cwd(), '.env'),
      ],
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl =
          config.get<string>('REDIS_URL') ||
          process.env.REDIS_URL ||
          'redis://localhost:6379';
        const parsed = new URL(redisUrl);
        return {
          connection: {
            host: parsed.hostname,
            port: Number(parsed.port || 6379),
            password: parsed.password || undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    BullModule.registerQueue(
      { name: BIZNEX_QUEUES.FRAUD_CHECK },
      { name: BIZNEX_QUEUES.COURIER_SYNC },
      { name: BIZNEX_QUEUES.WEBHOOK_DELIVERY },
      { name: BIZNEX_QUEUES.REPORT_EXPORT },
      { name: BIZNEX_QUEUES.AUTOMATION },
    ),
  ],
  providers: [
    WorkerPrismaService,
    WebhookDeliveryProcessor,
    FraudCheckProcessor,
    CourierSyncProcessor,
    ReportExportProcessor,
    AutomationProcessor,
    AutomationSchedulerService,
  ],
})
export class WorkerModule {}
