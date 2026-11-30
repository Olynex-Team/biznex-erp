import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, createPrismaClient } from '@biznex/database';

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
    this.client = createPrismaClient(url);
  }

  async onModuleInit() {
    if (this.hasDatabaseUrl) {
      await this.client.$connect();
    }
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
