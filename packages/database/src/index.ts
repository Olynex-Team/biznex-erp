import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

export function createPrismaClient(connectionString?: string): PrismaClient {
  const url = connectionString || process.env.DATABASE_URL || '';
  const adapter = new PrismaPg({ connectionString: url });
  return new PrismaClient({ adapter });
}
