import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, PrismaClient } from '@biznex/database';

@Injectable()
export class WorkerPrismaService implements OnModuleDestroy {
  public readonly client: PrismaClient;

  constructor() {
    this.client = createPrismaClient(process.env.DATABASE_URL);
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
