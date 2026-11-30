import path from 'node:path';
import * as dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { createPrismaClient } from './index';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

/**
 * Bootstraps ONLY the initial Mother Organization and Super Admin account.
 * Intentionally seeds ZERO businesses so Super Admin creates each business fresh
 * from the dashboard using Business Templates.
 */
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

    console.log(
      `[biznex-seed] Bootstrapped Mother Organization "${org.name}" (${org.slug}) and Super Admin "${admin.email}".`,
    );
    console.log(
      '[biznex-seed] Zero businesses seeded — create businesses dynamically from the Mother Dashboard.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[biznex-seed] Failed:', err);
  process.exit(1);
});
