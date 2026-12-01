import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';

export * from '@prisma/client';

export interface CreatePrismaClientOptions {
  logQueries?: boolean;
  onQuery?: (event: { query: string; durationMs: number; target: string }) => void;
  onWarn?: (message: string) => void;
  onError?: (message: string) => void;
}

export function createPrismaClient(
  connectionString?: string,
  options?: CreatePrismaClientOptions,
): PrismaClient {
  const url = connectionString || process.env.DATABASE_URL || '';
  const adapter = new PrismaPg({ connectionString: url });

  const logDefs: Prisma.LogDefinition[] = [];
  if (options?.onWarn) {
    logDefs.push({ emit: 'event', level: 'warn' });
  }
  if (options?.onError) {
    logDefs.push({ emit: 'event', level: 'error' });
  }
  if (options?.logQueries && options?.onQuery) {
    logDefs.push({ emit: 'event', level: 'query' });
  }

  const client = new PrismaClient({
    adapter,
    ...(logDefs.length > 0 ? { log: logDefs } : {}),
  });

  if (logDefs.length > 0) {
    const emitter = client as unknown as {
      $on: (
        event: 'query' | 'warn' | 'error',
        cb: (e: {
          query?: string;
          duration?: number;
          target?: string;
          message?: string;
        }) => void,
      ) => void;
    };

    if (options?.onWarn) {
      emitter.$on('warn', (e) => {
        options.onWarn?.(e.message || 'Prisma warning');
      });
    }
    if (options?.onError) {
      emitter.$on('error', (e) => {
        options.onError?.(e.message || 'Prisma error');
      });
    }
    if (options?.logQueries && options?.onQuery) {
      emitter.$on('query', (e) => {
        options.onQuery?.({
          query: e.query || '',
          durationMs: typeof e.duration === 'number' ? e.duration : 0,
          target: e.target || 'postgres',
        });
      });
    }
  }

  return client;
}
