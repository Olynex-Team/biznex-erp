import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';
import { workerNestLogger } from './worker-logger';

async function bootstrap() {
  const biznexLogger = workerNestLogger.getLogger();
  const logger = new Logger('BiznexWorker');

  process.on('unhandledRejection', (reason) => {
    biznexLogger.fatal('Unhandled Promise Rejection in Biznex Worker', reason);
  });
  process.on('uncaughtException', (err) => {
    biznexLogger.fatal('Uncaught Exception in Biznex Worker', err);
    process.exit(1);
  });

  await NestFactory.createApplicationContext(WorkerModule, {
    logger: workerNestLogger,
  });
  logger.log(
    'Biznex ERP BullMQ Worker started (queues: fraud-check, courier-sync, webhook-delivery, report-export).',
  );
}

bootstrap();
