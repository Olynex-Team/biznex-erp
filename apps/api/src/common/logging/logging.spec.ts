import { EventEmitter } from 'node:events';
import {
  BadRequestException,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { createLogger, getLogContext } from '@biznex/logger';
import { describe, expect, it } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { BiznexNestLogger } from './biznex-nest.logger';
import {
  createHttpRequestLoggerMiddleware,
  type RequestWithObservability,
} from './http-request-logger.middleware';
import type { Response } from 'express';

function createMockResponse() {
  const emitter = new EventEmitter();
  const headers: Record<string, string> = {};
  let jsonBody: unknown;
  const res = Object.assign(emitter, {
    statusCode: 200,
    writableEnded: false,
    locals: {} as Record<string, unknown>,
    headersSent: false,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      res.headersSent = true;
      return res;
    },
    getWrittenJson() {
      return jsonBody;
    },
    getHeadersMap() {
      return headers;
    },
  });
  return res;
}

describe('API Logging Middleware, Filter & Nest Logger', () => {
  it('generates X-Request-Id, redacts sensitive query params, and logs completed requests', async () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'debug',
      format: 'json',
      writer: (line) => lines.push(line),
    });

    const middleware = createHttpRequestLoggerMiddleware(logger);
    const req = {
      method: 'POST',
      originalUrl: '/api/v1/connect/orders?apiKey=bzn_live_secret123',
      url: '/api/v1/connect/orders?apiKey=bzn_live_secret123',
      headers: {
        'x-forwarded-for': '203.0.113.10, 10.0.0.1',
        'user-agent': 'vitest-agent',
      },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as RequestWithObservability;

    const res = createMockResponse();
    let capturedRequestId: string | undefined;

    await new Promise<void>((resolve) => {
      middleware(req, res as unknown as Response, () => {
        capturedRequestId = getLogContext()?.requestId;
        req.user = {
          id: 'usr-1',
          organizationId: 'org-1',
          email: 'owner@biznex.local',
          fullName: 'Owner',
          isSuperAdmin: true,
          memberships: [],
        };
        res.statusCode = 201;
        res.setHeader('content-length', '128');
        res.writableEnded = true;
        res.emit('finish');
        resolve();
      });
    });

    expect(capturedRequestId).toBeDefined();
    expect(res.getHeadersMap()['x-request-id']).toBe(capturedRequestId);
    expect(lines).toHaveLength(1);

    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.type).toBe('http');
    expect(parsed.requestId).toBe(capturedRequestId);
    expect(parsed.path).toBe('/api/v1/connect/orders?apiKey=[REDACTED]');
    expect(parsed.statusCode).toBe(201);
    expect(parsed.ip).toBe('203.0.113.10');
    expect(parsed.userEmail).toBe('owner@biznex.local');
    expect(parsed.organizationId).toBe('org-1');
  });

  it('tracks client-aborted requests as status 499 ABORTED and preserves safe client X-Request-Id', () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'info',
      format: 'json',
      writer: (line) => lines.push(line),
    });
    const middleware = createHttpRequestLoggerMiddleware(logger);

    const req = {
      method: 'GET',
      originalUrl: '/api/v1/businesses/biz-99/reports/export/financials.xlsx',
      url: '/api/v1/businesses/biz-99/reports/export/financials.xlsx',
      headers: {
        'x-request-id': 'client-req-abc123',
      },
      ip: '::ffff:192.168.1.50',
      socket: { remoteAddress: '::ffff:192.168.1.50' },
    } as unknown as RequestWithObservability;

    const res = createMockResponse();
    middleware(req, res as unknown as Response, () => {
      res.writableEnded = false;
      res.emit('close');
    });

    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.requestId).toBe('client-req-abc123');
    expect(parsed.statusCode).toBe(499);
    expect(parsed.aborted).toBe(true);
    expect(parsed.businessId).toBe('biz-99');
    expect(parsed.ip).toBe('192.168.1.50');
  });

  it('formats HttpException cleanly with requestId and masks unknown 500 internal errors', () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'info',
      format: 'json',
      writer: (line) => lines.push(line),
    });
    const filter = new AllExceptionsFilter(logger);

    const makeHost = (req: Partial<RequestWithObservability>, res: ReturnType<typeof createMockResponse>) =>
      ({
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => res,
        }),
      }) as unknown as ArgumentsHost;

    // 1) HttpException (400 BadRequest)
    const res400 = createMockResponse();
    filter.catch(
      new BadRequestException(['email must be an email']),
      makeHost(
        { method: 'POST', originalUrl: '/api/v1/auth/login', requestId: 'req-400' },
        res400,
      ),
    );
    expect(res400.statusCode).toBe(400);
    expect(res400.getWrittenJson()).toMatchObject({
      statusCode: 400,
      message: ['email must be an email'],
      requestId: 'req-400',
    });
    expect(res400.locals.errorSummary).toBe('email must be an email');
    expect(lines).toHaveLength(0); // 4xx is recorded on HTTP summary line, not duplicated

    // 2) Unknown internal Error (500)
    const res500 = createMockResponse();
    filter.catch(
      new Error('SENSITIVE_DB_CONNECTION_STRING_ERROR'),
      makeHost(
        { method: 'GET', originalUrl: '/api/v1/orders', requestId: 'req-500' },
        res500,
      ),
    );
    expect(res500.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(res500.getWrittenJson()).toMatchObject({
      statusCode: 500,
      message: 'Internal server error',
      requestId: 'req-500',
    });
    expect(JSON.stringify(res500.getWrittenJson())).not.toContain(
      'SENSITIVE_DB_CONNECTION_STRING_ERROR',
    );
    expect(lines).toHaveLength(1);
    const errLog = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(errLog.level).toBe('error');
    expect(errLog.context).toBe('ExceptionsFilter');
  });

  it('routes NestJS LoggerService calls cleanly into BiznexLogger', () => {
    const lines: string[] = [];
    const nestLogger = new BiznexNestLogger({
      level: 'trace',
      format: 'json',
      writer: (line) => lines.push(line),
    });

    nestLogger.log('Listening on port 4000', 'BiznexAPI');
    nestLogger.warn('Slow threshold exceeded', 'OrdersService');
    nestLogger.error('Crash', new Error('Boom').stack, 'AuthService');
    nestLogger.debug('Debug detail', 'Bootstrap');
    nestLogger.verbose('Trace detail', 'Bootstrap');

    expect(lines).toHaveLength(5);
    const parsed0 = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed0.context).toBe('BiznexAPI');
    expect(parsed0.level).toBe('info');

    const parsed2 = JSON.parse(lines[2]!) as Record<string, unknown>;
    expect(parsed2.context).toBe('AuthService');
    expect(parsed2.level).toBe('error');
  });
});
