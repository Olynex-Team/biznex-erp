import { Injectable, LoggerService } from '@nestjs/common';
import {
  BiznexLogger,
  createLogger,
  type LogMeta,
  type LoggerOptions,
  runWithLogContext,
} from '@biznex/logger';
import type { Job } from 'bullmq';

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Error)
  );
}

function isLikelyStackTrace(value: string): boolean {
  return (
    value.includes('\n') ||
    /^\s*at\s+/m.test(value) ||
    /^[A-Za-z]*Error:/.test(value)
  );
}

function formatMessage(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message instanceof Error) return message.message || message.name;
  try {
    return JSON.stringify(message);
  } catch {
    return String(message);
  }
}

@Injectable()
export class BiznexWorkerNestLogger implements LoggerService {
  private readonly logger: BiznexLogger;

  constructor(options?: LoggerOptions) {
    this.logger = createLogger({ service: 'worker', ...options });
  }

  public getLogger(): BiznexLogger {
    return this.logger;
  }

  private resolveTarget(optionalParams: unknown[]): {
    context?: string;
    meta?: LogMeta;
    errorOrStack?: unknown;
  } {
    let context: string | undefined;
    const meta: LogMeta = {};
    let hasMeta = false;
    let errorOrStack: unknown;

    const params = [...optionalParams];
    if (params.length > 0 && typeof params[params.length - 1] === 'string') {
      const candidate = params[params.length - 1] as string;
      if (!isLikelyStackTrace(candidate)) {
        context = params.pop() as string;
      }
    }

    for (const param of params) {
      if (param === undefined || param === null) continue;
      if (param instanceof Error) {
        errorOrStack = param;
      } else if (typeof param === 'string') {
        if (isLikelyStackTrace(param)) {
          errorOrStack = param;
        } else if (!context) {
          context = param;
        } else {
          meta.detail = param;
          hasMeta = true;
        }
      } else if (isRecord(param)) {
        Object.assign(meta, param);
        hasMeta = true;
      }
    }

    return {
      context,
      meta: hasMeta ? meta : undefined,
      errorOrStack,
    };
  }

  public log(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    target.info(formatMessage(message), meta);
  }

  public warn(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    target.warn(formatMessage(message), meta);
  }

  public error(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta, errorOrStack } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    if (errorOrStack instanceof Error) {
      target.error(formatMessage(message), errorOrStack, meta);
      return;
    }
    if (typeof errorOrStack === 'string') {
      const err = new Error(formatMessage(message));
      err.stack = errorOrStack;
      target.error(formatMessage(message), err, meta);
      return;
    }
    target.error(formatMessage(message), meta);
  }

  public debug(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    target.debug(formatMessage(message), meta);
  }

  public verbose(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    target.trace(formatMessage(message), meta);
  }

  public fatal(message: unknown, ...optionalParams: unknown[]): void {
    const { context, meta, errorOrStack } = this.resolveTarget(optionalParams);
    const target = context ? this.logger.child(context) : this.logger;
    if (errorOrStack instanceof Error) {
      target.fatal(formatMessage(message), errorOrStack, meta);
      return;
    }
    target.fatal(formatMessage(message), meta);
  }
}

export const workerNestLogger = new BiznexWorkerNestLogger();

export async function runLoggedJob<T>(
  queue: string,
  job: Job<Record<string, unknown>>,
  fn: () => Promise<T>,
): Promise<T> {
  const logger = workerNestLogger.getLogger();
  const jobId = String(job.id ?? 'unknown');
  const businessId =
    typeof job.data?.businessId === 'string' ? job.data.businessId : undefined;
  const requestId =
    typeof job.data?.requestId === 'string' ? job.data.requestId : undefined;
  const attempt = (job.attemptsMade ?? 0) + 1;
  const maxAttempts =
    typeof job.opts?.attempts === 'number' ? job.opts.attempts : undefined;

  return runWithLogContext(
    {
      service: 'worker',
      queue,
      jobId,
      businessId,
      requestId,
    },
    async () => {
      logger.jobStart({
        queue,
        jobId,
        jobName: job.name,
        attempt,
        maxAttempts,
        businessId,
      });

      const startNs = process.hrtime.bigint();
      try {
        const result = await fn();
        const durationMs =
          Number(process.hrtime.bigint() - startNs) / 1_000_000;
        const resultSummary = isRecord(result)
          ? (result as LogMeta)
          : undefined;
        logger.jobComplete({
          queue,
          jobId,
          jobName: job.name,
          durationMs,
          businessId,
          resultSummary,
        });
        return result;
      } catch (err) {
        const durationMs =
          Number(process.hrtime.bigint() - startNs) / 1_000_000;
        logger.jobFailed({
          queue,
          jobId,
          jobName: job.name,
          attempt,
          maxAttempts,
          durationMs,
          businessId,
          error: err,
        });
        throw err;
      }
    },
  );
}
