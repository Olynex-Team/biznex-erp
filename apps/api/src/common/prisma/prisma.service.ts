import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, createPrismaClient } from '@biznex/database';

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  public readonly client: PrismaClient;

  constructor(configService: ConfigService) {
    const url =
      configService.get<string>('DATABASE_URL') || process.env.DATABASE_URL;
    this.client = createPrismaClient(url);
  }

  async onModuleInit() {
    if (process.env.DATABASE_URL) {
      await this.client.$connect();
    }
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
