import path from 'node:path';
import * as dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { createLogger } from '@biznex/logger';
import { createPrismaClient } from './index';

dotenv.config({ path: path.resolve(__dirname, '../../../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const logger = createLogger({ service: 'db', context: 'Seed' });

async function main() {
  const prisma = createPrismaClient(
    process.env.DIRECT_URL || process.env.DATABASE_URL,
  );

  const orgName = process.env.SEED_ORG_NAME || 'Mother Holdings';
  const orgSlug = process.env.SEED_ORG_SLUG || 'mother-holdings';
  const adminEmail = (
    process.env.SEED_ADMIN_EMAIL || 'admin@biznex.local'
  ).toLowerCase();
  const adminName = process.env.SEED_ADMIN_NAME || 'Super Admin';
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'ChangeMe@2026!';

  try {
    const org = await prisma.organization.upsert({
      where: { slug: orgSlug },
      update: { name: orgName },
      create: {
        name: orgName,
        slug: orgSlug,
        currency: 'BDT',
        timezone: 'Asia/Dhaka',
      },
    });

    const passwordHash = await bcrypt.hash(adminPassword, 12);

    const admin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        fullName: adminName,
        isSuperAdmin: true,
        isActive: true,
      },
      create: {
        organizationId: org.id,
        email: adminEmail,
        fullName: adminName,
        passwordHash,
        isSuperAdmin: true,
        isActive: true,
      },
    });

    logger.info(
      `Bootstrapped Mother Organization "${org.name}" (${org.slug}) and Super Admin "${admin.email}".`,
    );
    logger.info(
      'Zero businesses seeded — create businesses dynamically from the Mother Dashboard.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  logger.fatal('Database seed failed', err);
  process.exit(1);
});
