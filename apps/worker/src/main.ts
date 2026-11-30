import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from './worker.module';

async function bootstrap() {
  const logger = new Logger('BiznexWorker');
  await NestFactory.createApplicationContext(WorkerModule);
  logger.log(
    'Biznex ERP BullMQ Worker started (queues: fraud-check, courier-sync, webhook-delivery, report-export).',
  );
}

bootstrap();
