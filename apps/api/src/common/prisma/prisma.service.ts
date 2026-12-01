import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, createPrismaClient } from '@biznex/database';
import { apiNestLogger } from '../logging/logging.module';

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  public readonly client: PrismaClient;
  private readonly hasDatabaseUrl: boolean;

  constructor(configService: ConfigService) {
    const url =
      configService.get<string>('DATABASE_URL') ||
      configService.get<string>('DIRECT_URL') ||
      process.env.DATABASE_URL ||
      process.env.DIRECT_URL;

    this.hasDatabaseUrl = Boolean(url);
    if (!url) {
      this.logger.error(
        'DATABASE_URL is not set! Add DATABASE_URL to .env.local or .env at the repository root.',
      );
    }

    const dbQueryMode = (
      configService.get<string>('LOG_DB_QUERIES') ||
      process.env.LOG_DB_QUERIES ||
      'slow'
    )
      .trim()
      .toLowerCase();
    const slowQueryThresholdMs = Number(
      configService.get<string>('LOG_SLOW_QUERY_MS') ||
        process.env.LOG_SLOW_QUERY_MS ||
        250,
    );
    const dbLogger = apiNestLogger.getLogger().child('Prisma');

    this.client = createPrismaClient(url, {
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

  async onModuleInit() {
    if (this.hasDatabaseUrl) {
      await this.client.$connect();
      this.logger.log('Connected to PostgreSQL database');
    }
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
    this.logger.log('Disconnected from PostgreSQL database');
  }
}
