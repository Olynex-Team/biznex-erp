import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, PrismaClient, createPrismaClient } from '@biznex/database';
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

  /**
   * Executes a Prisma transaction with PostgreSQL transaction-local Row-Level Security (RLS)
   * context (`app.current_organization_id`) set via `set_config(..., true)`.
   * PgBouncer transaction-pooling safe: resets automatically on commit/rollback.
   */
  async withTenantContext<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
      return fn(tx);
    });
  }

  /**
   * Live PostgreSQL Row-Level Security (RLS) inspection against pg_tables & pg_policies.
   */
  async getRlsStatus(): Promise<{
    totalTenantTables: number;
    rlsEnabledTables: number;
    policyProtectedTables: number;
    coveragePct: number;
    unprotectedTables: string[];
  }> {
    const rows = await this.client.$queryRaw<
      Array<{
        table_name: string;
        rowsecurity: boolean;
        has_policy: boolean;
      }>
    >`
      SELECT
        c.table_name,
        COALESCE(t.rowsecurity, false) AS rowsecurity,
        EXISTS (
          SELECT 1
          FROM pg_policies p
          WHERE p.schemaname = 'public'
            AND p.tablename = c.table_name
            AND p.policyname = 'biznex_tenant_isolation'
        ) AS has_policy
      FROM information_schema.columns c
      JOIN pg_tables t
        ON t.schemaname = c.table_schema
       AND t.tablename = c.table_name
      WHERE c.table_schema = 'public'
        AND c.column_name = 'organizationId'
      ORDER BY c.table_name ASC
    `;

    const totalTenantTables = rows.length;
    const rlsEnabledTables = rows.filter((r) => r.rowsecurity).length;
    const policyProtectedTables = rows.filter((r) => r.rowsecurity && r.has_policy).length;
    const unprotectedTables = rows
      .filter((r) => !r.rowsecurity || !r.has_policy)
      .map((r) => r.table_name);
    const coveragePct =
      totalTenantTables > 0
        ? Math.round((policyProtectedTables / totalTenantTables) * 1000) / 10
        : 100;

    return {
      totalTenantTables,
      rlsEnabledTables,
      policyProtectedTables,
      coveragePct,
      unprotectedTables,
    };
  }
}
