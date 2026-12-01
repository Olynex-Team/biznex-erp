import {
  BiznexLogger,
  type LogContext,
  redactValue,
  resolveRequestId,
  runWithLogContext,
  sanitizeUrl,
} from '@biznex/logger';
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.decorators';
import type { ConnectedWebsiteContext } from '../../modules/connect/connect.guard';

export type RequestWithObservability = Request & {
  requestId?: string;
  user?: AuthenticatedUser;
  websiteContext?: ConnectedWebsiteContext;
};

export interface HttpRequestLoggerOptions {
  ignorePaths?: string[];
  logStart?: boolean;
  logBody?: boolean;
}

const BUSINESS_PATH_REGEX = /\/businesses\/([a-zA-Z0-9_-]+)/;

function extractClientIp(req: Request): string | undefined {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff)
    ? xff[0]
    : typeof xff === 'string'
      ? xff.split(',')[0]
      : undefined;
  const ip = (raw || req.ip || req.socket?.remoteAddress || '').trim();
  if (!ip) return undefined;
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function parseIgnorePaths(explicit?: string[]): string[] {
  if (explicit) return explicit;
  const raw = process.env.LOG_IGNORE_PATHS || '';
  return raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
}

function shouldIgnorePath(pathOnly: string, ignorePaths: string[]): boolean {
  return ignorePaths.some((prefix) => pathOnly.startsWith(prefix));
}

function extractBodyForLog(req: Request): unknown {
  if (!req.body || ['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    return undefined;
  }
  if (Buffer.isBuffer(req.body)) {
    return `[Buffer(${req.body.byteLength} bytes)]`;
  }
  if (typeof req.body === 'object' && Object.keys(req.body as object).length === 0) {
    return undefined;
  }
  return redactValue(req.body);
}

export function createHttpRequestLoggerMiddleware(
  logger: BiznexLogger,
  options?: HttpRequestLoggerOptions,
) {
  const ignorePaths = parseIgnorePaths(options?.ignorePaths);
  const logStart = options?.logStart ?? process.env.LOG_HTTP_START === 'true';
  const logBody = options?.logBody ?? process.env.LOG_HTTP_BODY === 'true';

  return function httpRequestLoggerMiddleware(
    req: RequestWithObservability,
    res: Response,
    next: NextFunction,
  ): void {
    const rawUrl = req.originalUrl || req.url || '/';
    const sanitizedPath = sanitizeUrl(rawUrl);
    const pathOnly = sanitizedPath.split('?')[0] || '/';

    const requestId = resolveRequestId(
      req.headers['x-request-id'] ?? req.headers['x-correlation-id'],
    );
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const ip = extractClientIp(req);
    const userAgentHeader = req.headers['user-agent'];
    const userAgent =
      typeof userAgentHeader === 'string' ? userAgentHeader : undefined;

    const logContext: LogContext = {
      requestId,
      service: 'api',
      method: req.method.toUpperCase(),
      path: sanitizedPath,
      ip,
      userAgent,
    };

    if (shouldIgnorePath(pathOnly, ignorePaths)) {
      runWithLogContext(logContext, () => next());
      return;
    }

    const startNs = process.hrtime.bigint();
    if (logStart) {
      logger.httpStart({
        method: req.method,
        path: sanitizedPath,
        requestId,
        ip,
        userAgent,
      });
    }

    let finalized = false;
    const finalize = (aborted: boolean) => {
      if (finalized) return;
      finalized = true;

      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const contentLengthHeader = res.getHeader('content-length');
      const contentLength =
        typeof contentLengthHeader === 'number'
          ? contentLengthHeader
          : typeof contentLengthHeader === 'string'
            ? Number(contentLengthHeader)
            : null;

      const rawParamBiz = req.params?.businessId;
      const paramBusinessId =
        typeof rawParamBiz === 'string'
          ? rawParamBiz
          : Array.isArray(rawParamBiz)
            ? rawParamBiz[0]
            : undefined;
      const headerBusinessId =
        typeof req.headers['x-business-id'] === 'string'
          ? req.headers['x-business-id']
          : undefined;
      const urlBusinessMatch = pathOnly.match(BUSINESS_PATH_REGEX);
      const bodyBusinessId =
        req.body &&
        typeof req.body === 'object' &&
        typeof (req.body as Record<string, unknown>).businessId === 'string'
          ? ((req.body as Record<string, unknown>).businessId as string)
          : undefined;

      const businessId =
        logContext.businessId ||
        paramBusinessId ||
        headerBusinessId ||
        bodyBusinessId ||
        urlBusinessMatch?.[1] ||
        req.websiteContext?.businessId;

      const userId = logContext.userId || req.user?.id;
      const userEmail = logContext.userEmail || req.user?.email;
      const organizationId =
        logContext.organizationId ||
        req.user?.organizationId ||
        req.websiteContext?.organizationId;
      const connectorId =
        logContext.connectorId || req.websiteContext?.connectorId;
      const connectorDomain =
        logContext.connectorDomain || req.websiteContext?.domain;
      const routePath =
        logContext.route ||
        (typeof (req as { route?: { path?: unknown } }).route?.path === 'string'
          ? (req as { route?: { path?: string } }).route?.path
          : undefined);
      const errorSummary =
        typeof res.locals?.errorSummary === 'string'
          ? res.locals.errorSummary
          : undefined;

      const statusCode = aborted ? 499 : res.statusCode;

      runWithLogContext(logContext, () => {
        logger.http({
          method: req.method,
          path: sanitizedPath,
          route: routePath,
          statusCode,
          durationMs,
          contentLength: Number.isFinite(contentLength) ? contentLength : null,
          requestId,
          ip,
          userAgent,
          userId,
          userEmail,
          organizationId,
          businessId,
          connectorId,
          connectorDomain,
          aborted,
          errorSummary,
          ...(logBody ? { body: extractBodyForLog(req) } : {}),
        });
      });
    };

    res.on('finish', () => finalize(false));
    res.on('close', () => {
      if (!res.writableEnded) {
        finalize(true);
      }
    });

    runWithLogContext(logContext, () => next());
  };
}
