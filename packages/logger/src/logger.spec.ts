import { describe, expect, it, vi } from 'vitest';
import {
  createLogger,
  getLogContext,
  loggedFetch,
  REDACT_PLACEHOLDER,
  redactValue,
  resolveRequestId,
  runWithLogContext,
  sanitizeUrl,
  updateLogContext,
} from './index';
import {
  createBrowserLogger,
  generateClientRequestId,
  sanitizeClientUrl,
} from './client';

describe('@biznex/logger', () => {
  it('emits chalk ANSI sequences when color is true and omits them when color is false', () => {
    const coloredLines: string[] = [];
    const colored = createLogger({
      service: 'api',
      level: 'info',
      format: 'pretty',
      color: 'true',
      writer: (line) => coloredLines.push(line),
    });
    colored.info('Boot complete');
    expect(coloredLines[0]).toContain('\u001b[');
    expect(coloredLines[0]).toContain('Boot complete');

    const plainLines: string[] = [];
    const plain = createLogger({
      service: 'api',
      level: 'info',
      format: 'pretty',
      color: 'false',
      writer: (line) => plainLines.push(line),
    });
    plain.info('Boot complete');
    expect(plainLines[0]).not.toContain('\u001b[');
    expect(plainLines[0]).toContain('API');
    expect(plainLines[0]).toContain('INFO');
    expect(plainLines[0]).toContain('Boot complete');
  });

  it('produces valid single-line NDJSON with BigInt and circular reference safety', () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'debug',
      format: 'json',
      writer: (line) => lines.push(line),
    });

    const circular: Record<string, unknown> = { amountPoisha: 125000n };
    circular.self = circular;

    logger.info('Order settled', { payload: circular });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.service).toBe('api');
    expect(parsed.level).toBe('info');
    expect(parsed.message).toBe('Order settled');
    expect((parsed.payload as Record<string, unknown>).amountPoisha).toBe('125000');
    expect((parsed.payload as Record<string, unknown>).self).toBe('[Circular]');
  });

  it('respects log level thresholds including silent', () => {
    const lines: string[] = [];
    const warnLogger = createLogger({
      level: 'warn',
      format: 'pretty',
      color: 'false',
      writer: (line) => lines.push(line),
    });
    warnLogger.debug('hidden debug');
    warnLogger.info('hidden info');
    warnLogger.warn('visible warn');
    warnLogger.error('visible error');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('visible warn');
    expect(lines[1]).toContain('visible error');

    const silentLines: string[] = [];
    const silentLogger = createLogger({
      level: 'silent',
      writer: (line) => silentLines.push(line),
    });
    silentLogger.fatal('should not emit');
    expect(silentLines).toHaveLength(0);
  });

  it('redacts sensitive fields, headers, nested secrets, and URL query parameters', () => {
    const redacted = redactValue({
      email: 'owner@biznex.local',
      password: 'my-secret-password',
      refreshToken: 'rt_12345',
      headers: {
        authorization: 'Bearer jwt-secret',
        'x-biznex-api-key': 'bzn_live_abc',
      },
      nested: {
        secretKey: 'sf-secret',
        safeField: 'visible',
      },
    }) as Record<string, unknown>;

    expect(redacted.email).toBe('owner@biznex.local');
    expect(redacted.password).toBe(REDACT_PLACEHOLDER);
    expect(redacted.refreshToken).toBe(REDACT_PLACEHOLDER);
    expect((redacted.headers as Record<string, unknown>).authorization).toBe(
      REDACT_PLACEHOLDER,
    );
    expect((redacted.headers as Record<string, unknown>)['x-biznex-api-key']).toBe(
      REDACT_PLACEHOLDER,
    );
    expect((redacted.nested as Record<string, unknown>).secretKey).toBe(
      REDACT_PLACEHOLDER,
    );
    expect((redacted.nested as Record<string, unknown>).safeField).toBe('visible');

    expect(
      sanitizeUrl('/api/v1/connect/orders?apiKey=bzn_live_secret123&page=2'),
    ).toBe('/api/v1/connect/orders?apiKey=[REDACTED]&page=2');

    expect(sanitizeUrl('https://user:pass@portal.packzy.com/api/v1?token=abc')).toBe(
      'https://[REDACTED]@portal.packzy.com/api/v1?token=[REDACTED]',
    );
  });

  it('validates inbound request IDs and blocks CRLF injection', () => {
    expect(resolveRequestId('req-client-123_abc')).toBe('req-client-123_abc');
    const injected = resolveRequestId('bad-id\r\nFAKE LOG ENTRY');
    expect(injected).not.toContain('\r');
    expect(injected).not.toContain('\n');
    expect(injected).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('propagates AsyncLocalStorage context across async boundaries and supports updates', async () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'info',
      format: 'json',
      writer: (line) => lines.push(line),
    });

    await runWithLogContext({ requestId: 'req-als-001' }, async () => {
      await Promise.resolve();
      updateLogContext({
        userId: 'usr-99',
        businessId: 'biz-42',
      });
      expect(getLogContext()?.requestId).toBe('req-als-001');
      logger.info('Inside async handler');
    });

    expect(getLogContext()).toBeUndefined();
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(parsed.requestId).toBe('req-als-001');
    expect(parsed.userId).toBe('usr-99');
    expect(parsed.businessId).toBe('biz-42');
  });

  it('formats HTTP request logs with slow, aborted, 4xx, and 5xx severity levels', () => {
    const recorded: Array<{ line: string; level: string }> = [];
    const logger = createLogger({
      service: 'api',
      level: 'info',
      format: 'pretty',
      color: 'false',
      slowRequestMs: 500,
      writer: (line, level) => recorded.push({ line, level }),
    });

    logger.http({
      method: 'GET',
      path: '/api/v1/orders',
      statusCode: 200,
      durationMs: 42,
      requestId: '11111111-2222-3333-4444-555555555555',
    });
    logger.http({
      method: 'POST',
      path: '/api/v1/orders',
      statusCode: 201,
      durationMs: 750,
    });
    logger.http({
      method: 'GET',
      path: '/api/v1/reports/export',
      statusCode: 499,
      durationMs: 120,
      aborted: true,
    });
    logger.http({
      method: 'POST',
      path: '/api/v1/auth/login',
      statusCode: 500,
      durationMs: 15,
      errorSummary: 'Database timeout',
    });

    expect(recorded[0]?.level).toBe('info');
    expect(recorded[0]?.line).toContain('11111111');
    expect(recorded[1]?.level).toBe('warn');
    expect(recorded[1]?.line).toContain('SLOW');
    expect(recorded[2]?.level).toBe('warn');
    expect(recorded[2]?.line).toContain('ABORTED');
    expect(recorded[3]?.level).toBe('error');
    expect(recorded[3]?.line).toContain('Database timeout');
  });

  it('tracks outbound fetch calls with loggedFetch without consuming body and propagates X-Request-Id when opted in', async () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'api',
      level: 'info',
      format: 'json',
      writer: (line) => lines.push(line),
    });

    const originalFetch = globalThis.fetch;
    const mockFetch = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('X-Request-Id')).toBe('req-trace-99');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    try {
      await runWithLogContext({ requestId: 'req-trace-99' }, async () => {
        const res = await loggedFetch(
          logger,
          'https://webhook.example.com/hook?apiKey=secret123',
          { method: 'POST', body: '{}' },
          { provider: 'WEBHOOK', target: 'example.com', propagateRequestId: true },
        );
        expect(await res.json()).toEqual({ ok: true });
      });

      const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
      expect(parsed.type).toBe('outbound_http');
      expect(parsed.requestId).toBe('req-trace-99');
      expect(parsed.provider).toBe('WEBHOOK');
      expect(parsed.url).toBe('https://webhook.example.com/hook?apiKey=[REDACTED]');
      expect(parsed.statusCode).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('supports browser-safe @biznex/logger/client utilities', () => {
    const id = generateClientRequestId();
    expect(id.length).toBeGreaterThan(8);
    expect(sanitizeClientUrl('/connect/orders?apiKey=abc&foo=bar')).toBe(
      '/connect/orders?apiKey=[REDACTED]&foo=bar',
    );
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const browserLog = createBrowserLogger({ service: 'web', enabled: false });
      browserLog.http({
        method: 'GET',
        path: '/orders?token=secret',
        statusCode: 500,
        durationMs: 12,
        requestId: id,
        error: 'Server error',
      });
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
