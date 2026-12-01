import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, PrismaClient } from '@biznex/database';
import { workerNestLogger } from './worker-logger';

@Injectable()
export class WorkerPrismaService implements OnModuleDestroy {
  private readonly logger = new Logger(WorkerPrismaService.name);
  public readonly client: PrismaClient;

  constructor() {
    const dbQueryMode = (process.env.LOG_DB_QUERIES || 'slow')
      .trim()
      .toLowerCase();
    const slowQueryThresholdMs = Number(process.env.LOG_SLOW_QUERY_MS || 250);
    const dbLogger = workerNestLogger.getLogger().child('Prisma');

    this.client = createPrismaClient(process.env.DATABASE_URL, {
      logQueries: dbQueryMode !== 'false',
      onQuery: ({ query, durationMs, target }) => {
        const isSlow = durationMs >= slowQueryThresholdMs;
        if (dbQueryMode === 'all' || isSlow) {
          dbLogger.dbQuery({ query, durationMs, target, slow: isSlow });
        }
      },
      onWarn: (message) => this.logger.warn(message),
      onError: (message) => this.logger.error(message),
    });
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
    this.logger.log('Disconnected Worker Prisma client');
  }
}
