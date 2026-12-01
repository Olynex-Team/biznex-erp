import type chalk from 'chalk';
import { getLogContext } from './context';
import {
  colorizeBadge,
  colorizeDuration,
  colorizeMethod,
  colorizeService,
  colorizeStatus,
  createChalkInstance,
  formatBytes,
  formatInlineMeta,
  formatShortRequestId,
  formatTimestamp,
  type InlineMetaEntry,
  type LogBadge,
} from './palette';
import {
  redactValue,
  safeJsonStringify,
  sanitizeSingleLine,
  sanitizeUrl,
  serializeError,
} from './redact';
import type {
  ColorMode,
  DbQueryLogData,
  HttpRequestLogData,
  HttpRequestStartData,
  JobLogData,
  LogContext,
  LogFormat,
  LogLevel,
  LogMeta,
  LogWriter,
  LoggerOptions,
  OutboundHttpLogData,
  ServiceName,
} from './types';

const LEVEL_WEIGHTS: Record<LogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
  silent: 100,
};

function parseLogLevel(raw?: string): LogLevel | undefined {
  if (!raw) return undefined;
  const val = raw.trim().toLowerCase() as LogLevel;
  return val in LEVEL_WEIGHTS ? val : undefined;
}

function parseLogFormat(raw?: string): LogFormat | undefined {
  if (!raw) return undefined;
  const val = raw.trim().toLowerCase();
  if (val === 'pretty' || val === 'json') return val;
  return undefined;
}

function parseColorMode(raw?: string): ColorMode | undefined {
  if (!raw) return undefined;
  const val = raw.trim().toLowerCase();
  if (val === 'auto' || val === 'true' || val === 'false') return val;
  return undefined;
}

export interface ResolvedLoggerConfig {
  service: ServiceName;
  context?: string;
  level: LogLevel;
  format: LogFormat;
  color: ColorMode;
  timeZone: string;
  slowRequestMs: number;
  slowQueryMs: number;
  defaultMeta?: LogMeta;
  writer?: LogWriter;
}

export function resolveLoggerConfigFromEnv(
  overrides?: LoggerOptions,
): ResolvedLoggerConfig {
  const nodeEnv = process.env.NODE_ENV;
  const defaultLevel: LogLevel =
    nodeEnv === 'test' ? 'warn' : nodeEnv === 'production' ? 'info' : 'debug';
  const defaultFormat: LogFormat =
    nodeEnv === 'production' && !process.stdout?.isTTY ? 'json' : 'pretty';

  const slowReqEnv = Number(process.env.LOG_SLOW_REQUEST_MS);
  const slowQueryEnv = Number(process.env.LOG_SLOW_QUERY_MS);

  return {
    service: overrides?.service ?? 'api',
    context: overrides?.context,
    level: overrides?.level ?? parseLogLevel(process.env.LOG_LEVEL) ?? defaultLevel,
    format:
      overrides?.format ?? parseLogFormat(process.env.LOG_FORMAT) ?? defaultFormat,
    color: overrides?.color ?? parseColorMode(process.env.LOG_COLOR) ?? 'auto',
    timeZone: overrides?.timeZone ?? process.env.APP_TIMEZONE ?? 'Asia/Dhaka',
    slowRequestMs:
      overrides?.slowRequestMs ??
      (Number.isFinite(slowReqEnv) && slowReqEnv > 0 ? slowReqEnv : 1000),
    slowQueryMs:
      overrides?.slowQueryMs ??
      (Number.isFinite(slowQueryEnv) && slowQueryEnv > 0 ? slowQueryEnv : 250),
    defaultMeta: overrides?.defaultMeta,
    writer: overrides?.writer,
  };
}

function defaultWriter(
  line: string,
  level: Exclude<LogLevel, 'silent'>,
): void {
  if (level === 'warn' || level === 'error' || level === 'fatal') {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

function levelToBadge(level: Exclude<LogLevel, 'silent'>): LogBadge {
  switch (level) {
    case 'trace':
      return 'TRACE';
    case 'debug':
      return 'DEBUG';
    case 'info':
      return 'INFO';
    case 'warn':
      return 'WARN';
    case 'error':
      return 'ERROR';
    case 'fatal':
      return 'FATAL';
  }
}

export class BiznexLogger {
  private readonly config: ResolvedLoggerConfig;
  private readonly c: chalk.Chalk;
  private readonly writeLine: LogWriter;

  constructor(options?: LoggerOptions) {
    this.config = resolveLoggerConfigFromEnv(options);
    this.c = createChalkInstance(this.config.color);
    this.writeLine = this.config.writer ?? defaultWriter;
  }

  public isLevelEnabled(level: Exclude<LogLevel, 'silent'>): boolean {
    return LEVEL_WEIGHTS[level] >= LEVEL_WEIGHTS[this.config.level];
  }

  public child(
    contextOrOptions: string | { context?: string; meta?: LogMeta },
  ): BiznexLogger {
    const opts =
      typeof contextOrOptions === 'string'
        ? { context: contextOrOptions }
        : contextOrOptions;

    const mergedMeta =
      this.config.defaultMeta || opts.meta
        ? { ...(this.config.defaultMeta ?? {}), ...(opts.meta ?? {}) }
        : undefined;

    return new BiznexLogger({
      service: this.config.service,
      context: opts.context ?? this.config.context,
      level: this.config.level,
      format: this.config.format,
      color: this.config.color,
      timeZone: this.config.timeZone,
      slowRequestMs: this.config.slowRequestMs,
      slowQueryMs: this.config.slowQueryMs,
      defaultMeta: mergedMeta,
      writer: this.config.writer,
    });
  }

  public trace(message: string, meta?: LogMeta): void {
    this.emit('trace', message, meta);
  }

  public debug(message: string, meta?: LogMeta): void {
    this.emit('debug', message, meta);
  }

  public info(message: string, meta?: LogMeta): void {
    this.emit('info', message, meta);
  }

  public log(message: string, meta?: LogMeta): void {
    this.emit('info', message, meta);
  }

  public warn(message: string, meta?: LogMeta): void {
    this.emit('warn', message, meta);
  }

  public error(
    message: string,
    errorOrMeta?: unknown,
    meta?: LogMeta,
  ): void {
    if (errorOrMeta instanceof Error) {
      this.emit('error', message, { ...(meta ?? {}), error: errorOrMeta });
      return;
    }
    if (
      typeof errorOrMeta === 'object' &&
      errorOrMeta !== null &&
      !Array.isArray(errorOrMeta)
    ) {
      this.emit('error', message, {
        ...(errorOrMeta as LogMeta),
        ...(meta ?? {}),
      });
      return;
    }
    if (errorOrMeta !== undefined) {
      this.emit('error', message, { ...(meta ?? {}), error: errorOrMeta });
      return;
    }
    this.emit('error', message, meta);
  }

  public fatal(
    message: string,
    errorOrMeta?: unknown,
    meta?: LogMeta,
  ): void {
    if (errorOrMeta instanceof Error) {
      this.emit('fatal', message, { ...(meta ?? {}), error: errorOrMeta });
      return;
    }
    if (
      typeof errorOrMeta === 'object' &&
      errorOrMeta !== null &&
      !Array.isArray(errorOrMeta)
    ) {
      this.emit('fatal', message, {
        ...(errorOrMeta as LogMeta),
        ...(meta ?? {}),
      });
      return;
    }
    if (errorOrMeta !== undefined) {
      this.emit('fatal', message, { ...(meta ?? {}), error: errorOrMeta });
      return;
    }
    this.emit('fatal', message, meta);
  }

  public httpStart(
    data: HttpRequestStartData,
    level: 'debug' | 'info' = 'debug',
  ): void {
    if (!this.isLevelEnabled(level)) return;
    const als = getLogContext();
    const requestId = data.requestId ?? als?.requestId;
    const cleanPath = sanitizeUrl(data.path);

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level,
          type: 'http_start',
          service: als?.service ?? this.config.service,
          ...(this.config.context ? { context: this.config.context } : {}),
          requestId,
          method: data.method.toUpperCase(),
          path: cleanPath,
          ip: data.ip,
          userAgent: data.userAgent,
        }),
        level,
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, 'HTTP');
    const arrow = c.dim('-->');
    const method = colorizeMethod(c, data.method);
    const entries: InlineMetaEntry[] = [];
    if (requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(requestId),
        tone: 'req',
      });
    }
    if (data.ip) {
      entries.push({ key: 'ip', value: sanitizeSingleLine(data.ip, 64) });
    }
    const metaStr = formatInlineMeta(c, entries);
    const line = `${ts} ${svc} ${badge} ${arrow} ${method} ${c.white(cleanPath)}${metaStr ? `  ${metaStr}` : ''}`;
    this.writeLine(line, level);
  }

  public http(data: HttpRequestLogData): void {
    const als = getLogContext();
    const requestId = data.requestId ?? als?.requestId;
    const userId = data.userId ?? als?.userId;
    const userEmail = data.userEmail ?? als?.userEmail;
    const organizationId = data.organizationId ?? als?.organizationId;
    const businessId = data.businessId ?? als?.businessId;
    const connectorId = data.connectorId ?? als?.connectorId;
    const connectorDomain = data.connectorDomain ?? als?.connectorDomain;
    const cleanPath = sanitizeUrl(data.path);
    const isSlow = data.durationMs >= this.config.slowRequestMs;
    const level: Exclude<LogLevel, 'silent'> =
      data.statusCode >= 500
        ? 'error'
        : data.aborted || data.statusCode >= 400 || isSlow
          ? 'warn'
          : 'info';

    if (!this.isLevelEnabled(level)) return;

    if (this.config.format === 'json') {
      const payload: Record<string, unknown> = {
        timestamp: new Date().toISOString(),
        level,
        type: 'http',
        service: als?.service ?? this.config.service,
        ...(this.config.context ? { context: this.config.context } : {}),
        requestId,
        method: data.method.toUpperCase(),
        path: cleanPath,
        ...(data.route ? { route: data.route } : {}),
        statusCode: data.statusCode,
        durationMs: Math.round(data.durationMs * 100) / 100,
        slow: isSlow,
        ...(data.aborted ? { aborted: true } : {}),
        ...(data.contentLength !== undefined && data.contentLength !== null
          ? { contentLength: data.contentLength }
          : {}),
        ...(data.ip ? { ip: data.ip } : {}),
        ...(data.userAgent ? { userAgent: data.userAgent } : {}),
        ...(userId ? { userId } : {}),
        ...(userEmail ? { userEmail } : {}),
        ...(organizationId ? { organizationId } : {}),
        ...(businessId ? { businessId } : {}),
        ...(connectorId ? { connectorId } : {}),
        ...(connectorDomain ? { connectorDomain } : {}),
        ...(data.errorSummary ? { errorSummary: data.errorSummary } : {}),
        ...(data.query ? { query: data.query } : {}),
        ...(data.body !== undefined ? { body: data.body } : {}),
      };
      this.writeLine(safeJsonStringify(payload), level);
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(
      c,
      level === 'error' ? 'ERROR' : level === 'warn' ? 'WARN' : 'HTTP',
    );
    const arrow = c.dim('<--');
    const method = colorizeMethod(c, data.method);
    const status = colorizeStatus(c, data.statusCode, data.aborted);
    const dur = colorizeDuration(
      c,
      data.durationMs,
      this.config.slowRequestMs,
    );
    const size = c.dim(formatBytes(data.contentLength));

    const flags: string[] = [];
    if (isSlow) flags.push(c.bgYellow.black.bold(' SLOW '));
    if (data.aborted) flags.push(c.bgMagenta.white.bold(' ABORTED '));

    const entries: InlineMetaEntry[] = [];
    if (requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(requestId),
        tone: 'req',
      });
    }
    if (data.ip) {
      entries.push({ key: 'ip', value: sanitizeSingleLine(data.ip, 64) });
    }
    if (userEmail || userId) {
      entries.push({
        key: 'user',
        value: sanitizeSingleLine(userEmail ?? userId ?? '', 64),
        tone: 'accent',
      });
    } else if (connectorDomain || connectorId) {
      entries.push({
        key: 'connector',
        value: sanitizeSingleLine(connectorDomain ?? connectorId ?? '', 64),
        tone: 'accent',
      });
    }
    if (organizationId) {
      entries.push({ key: 'org', value: formatShortRequestId(organizationId) });
    }
    if (businessId) {
      entries.push({ key: 'biz', value: formatShortRequestId(businessId) });
    }
    if (data.errorSummary) {
      entries.push({
        key: 'err',
        value: `"${sanitizeSingleLine(data.errorSummary, 160)}"`,
        tone: 'err',
      });
    }

    const parts = [
      ts,
      svc,
      badge,
      arrow,
      method,
      c.white(cleanPath),
      status,
      dur,
      size,
      ...flags,
    ];
    const metaStr = formatInlineMeta(c, entries);
    let line = `${parts.join(' ')}${metaStr ? `  ${metaStr}` : ''}`;
    if (data.body !== undefined) {
      line += `\n  ${c.dim('body=')}${c.gray(safeJsonStringify(data.body))}`;
    }
    this.writeLine(line, level);
  }

  public outbound(data: OutboundHttpLogData): void {
    const level: Exclude<LogLevel, 'silent'> =
      !data.ok && (!data.statusCode || data.statusCode >= 500)
        ? 'error'
        : !data.ok
          ? 'warn'
          : 'info';
    if (!this.isLevelEnabled(level)) return;

    const als = getLogContext();
    const requestId = als?.requestId;
    const cleanUrl = sanitizeUrl(data.url);

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level,
          type: 'outbound_http',
          service: als?.service ?? this.config.service,
          ...(this.config.context ? { context: this.config.context } : {}),
          ...(requestId ? { requestId } : {}),
          method: data.method.toUpperCase(),
          url: cleanUrl,
          ...(data.statusCode !== undefined ? { statusCode: data.statusCode } : {}),
          durationMs: Math.round(data.durationMs * 100) / 100,
          ok: data.ok,
          ...(data.provider ? { provider: data.provider } : {}),
          ...(data.target ? { target: data.target } : {}),
          ...(data.error ? { error: sanitizeSingleLine(data.error, 200) } : {}),
          ...(data.meta ? { meta: data.meta } : {}),
        }),
        level,
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(
      c,
      level === 'error' ? 'ERROR' : level === 'warn' ? 'WARN' : 'OUT',
    );
    const method = colorizeMethod(c, data.method);
    const status =
      data.statusCode !== undefined
        ? colorizeStatus(c, data.statusCode)
        : c.red.bold('ERR');
    const dur = colorizeDuration(
      c,
      data.durationMs,
      this.config.slowRequestMs,
    );

    const entries: InlineMetaEntry[] = [];
    if (requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(requestId),
        tone: 'req',
      });
    }
    if (data.provider) {
      entries.push({
        key: 'provider',
        value: sanitizeSingleLine(data.provider, 48),
        tone: 'accent',
      });
    }
    if (data.target) {
      entries.push({
        key: 'target',
        value: sanitizeSingleLine(data.target, 64),
      });
    }
    if (data.error) {
      entries.push({
        key: 'err',
        value: `"${sanitizeSingleLine(data.error, 160)}"`,
        tone: 'err',
      });
    }

    const metaStr = formatInlineMeta(c, entries);
    const line = `${ts} ${svc} ${badge} ${c.dim('-->')} ${method} ${c.white(cleanUrl)} ${status} ${dur}${metaStr ? `  ${metaStr}` : ''}`;
    this.writeLine(line, level);
  }

  public jobStart(data: JobLogData): void {
    if (!this.isLevelEnabled('info')) return;
    const als = getLogContext();

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          type: 'job_start',
          service: als?.service ?? this.config.service,
          queue: data.queue,
          jobId: data.jobId,
          ...(data.jobName ? { jobName: data.jobName } : {}),
          ...(data.attempt !== undefined ? { attempt: data.attempt } : {}),
          ...(data.maxAttempts !== undefined
            ? { maxAttempts: data.maxAttempts }
            : {}),
          ...(data.businessId ?? als?.businessId
            ? { businessId: data.businessId ?? als?.businessId }
            : {}),
          ...(als?.requestId ? { requestId: als.requestId } : {}),
        }),
        'info',
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, 'JOB');
    const entries: InlineMetaEntry[] = [];
    if (als?.requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(als.requestId),
        tone: 'req',
      });
    }
    const biz = data.businessId ?? als?.businessId;
    if (biz) entries.push({ key: 'biz', value: formatShortRequestId(biz) });
    if (data.attempt !== undefined) {
      entries.push({
        key: 'attempt',
        value: data.maxAttempts
          ? `${data.attempt}/${data.maxAttempts}`
          : String(data.attempt),
      });
    }
    const metaStr = formatInlineMeta(c, entries);
    this.writeLine(
      `${ts} ${svc} ${badge} ${c.cyan('▶')} ${c.white.bold(data.queue)} ${c.dim(`#${data.jobId}`)} ${c.blue('STARTED')}${metaStr ? `  ${metaStr}` : ''}`,
      'info',
    );
  }

  public jobComplete(data: JobLogData): void {
    if (!this.isLevelEnabled('info')) return;
    const als = getLogContext();

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level: 'info',
          type: 'job_complete',
          service: als?.service ?? this.config.service,
          queue: data.queue,
          jobId: data.jobId,
          ...(data.jobName ? { jobName: data.jobName } : {}),
          ...(data.durationMs !== undefined
            ? { durationMs: Math.round(data.durationMs * 100) / 100 }
            : {}),
          ...(data.businessId ?? als?.businessId
            ? { businessId: data.businessId ?? als?.businessId }
            : {}),
          ...(als?.requestId ? { requestId: als.requestId } : {}),
          ...(data.resultSummary ? { result: data.resultSummary } : {}),
        }),
        'info',
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, 'JOB');
    const dur =
      data.durationMs !== undefined
        ? ` ${colorizeDuration(c, data.durationMs, this.config.slowRequestMs)}`
        : '';
    const entries: InlineMetaEntry[] = [];
    if (als?.requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(als.requestId),
        tone: 'req',
      });
    }
    const biz = data.businessId ?? als?.businessId;
    if (biz) entries.push({ key: 'biz', value: formatShortRequestId(biz) });
    if (data.resultSummary) {
      for (const [k, v] of Object.entries(data.resultSummary)) {
        if (v !== undefined) {
          entries.push({ key: k, value: sanitizeSingleLine(String(v), 64) });
        }
      }
    }
    const metaStr = formatInlineMeta(c, entries);
    this.writeLine(
      `${ts} ${svc} ${badge} ${c.green.bold('✔')} ${c.white.bold(data.queue)} ${c.dim(`#${data.jobId}`)} ${c.green('COMPLETED')}${dur}${metaStr ? `  ${metaStr}` : ''}`,
      'info',
    );
  }

  public jobFailed(data: JobLogData): void {
    if (!this.isLevelEnabled('error')) return;
    const als = getLogContext();
    const errObj = data.error ? serializeError(data.error) : undefined;
    const errMsg =
      typeof errObj?.message === 'string' ? errObj.message : 'Job failed';

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          type: 'job_failed',
          service: als?.service ?? this.config.service,
          queue: data.queue,
          jobId: data.jobId,
          ...(data.jobName ? { jobName: data.jobName } : {}),
          ...(data.attempt !== undefined ? { attempt: data.attempt } : {}),
          ...(data.maxAttempts !== undefined
            ? { maxAttempts: data.maxAttempts }
            : {}),
          ...(data.durationMs !== undefined
            ? { durationMs: Math.round(data.durationMs * 100) / 100 }
            : {}),
          ...(data.businessId ?? als?.businessId
            ? { businessId: data.businessId ?? als?.businessId }
            : {}),
          ...(als?.requestId ? { requestId: als.requestId } : {}),
          ...(errObj ? { error: errObj } : {}),
        }),
        'error',
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, 'ERROR');
    const dur =
      data.durationMs !== undefined
        ? ` ${colorizeDuration(c, data.durationMs, this.config.slowRequestMs)}`
        : '';
    const entries: InlineMetaEntry[] = [];
    if (als?.requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(als.requestId),
        tone: 'req',
      });
    }
    const biz = data.businessId ?? als?.businessId;
    if (biz) entries.push({ key: 'biz', value: formatShortRequestId(biz) });
    if (data.attempt !== undefined) {
      entries.push({
        key: 'attempt',
        value: data.maxAttempts
          ? `${data.attempt}/${data.maxAttempts}`
          : String(data.attempt),
      });
    }
    entries.push({
      key: 'err',
      value: `"${sanitizeSingleLine(errMsg, 180)}"`,
      tone: 'err',
    });

    const metaStr = formatInlineMeta(c, entries);
    let line = `${ts} ${svc} ${badge} ${c.red.bold('✖')} ${c.white.bold(data.queue)} ${c.dim(`#${data.jobId}`)} ${c.red.bold('FAILED')}${dur}${metaStr ? `  ${metaStr}` : ''}`;
    if (typeof errObj?.stack === 'string') {
      line += `\n${c.red.dim(errObj.stack)}`;
    }
    this.writeLine(line, 'error');
  }

  public dbQuery(data: DbQueryLogData): void {
    const isSlow = data.slow ?? data.durationMs >= this.config.slowQueryMs;
    const level: Exclude<LogLevel, 'silent'> = isSlow ? 'warn' : 'debug';
    if (!this.isLevelEnabled(level)) return;

    const als = getLogContext();
    const snippet = sanitizeSingleLine(data.query, 240);

    if (this.config.format === 'json') {
      this.writeLine(
        safeJsonStringify({
          timestamp: new Date().toISOString(),
          level,
          type: 'db_query',
          service: als?.service ?? this.config.service,
          ...(this.config.context ? { context: this.config.context } : {}),
          ...(als?.requestId ? { requestId: als.requestId } : {}),
          durationMs: Math.round(data.durationMs * 100) / 100,
          slow: isSlow,
          ...(data.target ? { target: data.target } : {}),
          query: snippet,
        }),
        level,
      );
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, isSlow ? 'WARN' : 'DB');
    const dur = colorizeDuration(c, data.durationMs, this.config.slowQueryMs);
    const entries: InlineMetaEntry[] = [];
    if (als?.requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(als.requestId),
        tone: 'req',
      });
    }
    if (data.target) {
      entries.push({ key: 'target', value: sanitizeSingleLine(data.target, 48) });
    }
    const metaStr = formatInlineMeta(c, entries);
    const slowFlag = isSlow ? ` ${c.bgYellow.black.bold(' SLOW_SQL ')}` : '';
    this.writeLine(
      `${ts} ${svc} ${badge} ${dur}${slowFlag} ${c.dim(snippet)}${metaStr ? `  ${metaStr}` : ''}`,
      level,
    );
  }

  private emit(
    level: Exclude<LogLevel, 'silent'>,
    message: string,
    meta?: LogMeta,
  ): void {
    if (!this.isLevelEnabled(level)) return;

    const als = getLogContext();
    const mergedMeta: LogMeta | undefined =
      this.config.defaultMeta || meta
        ? { ...(this.config.defaultMeta ?? {}), ...(meta ?? {}) }
        : undefined;
    const cleanMsg = sanitizeSingleLine(message, 1000);

    if (this.config.format === 'json') {
      const record: Record<string, unknown> = {
        timestamp: new Date().toISOString(),
        level,
        service: als?.service ?? this.config.service,
        ...(this.config.context ? { context: this.config.context } : {}),
        message: cleanMsg,
        ...this.extractAlsFields(als),
        ...(mergedMeta ?? {}),
      };
      this.writeLine(safeJsonStringify(record), level);
      return;
    }

    const c = this.c;
    const ts = c.gray(formatTimestamp(new Date(), this.config.timeZone));
    const svc = colorizeService(c, als?.service ?? this.config.service);
    const badge = colorizeBadge(c, levelToBadge(level));
    const ctxTag = this.config.context
      ? ` ${c.cyan(`[${sanitizeSingleLine(this.config.context, 48)}]`)}`
      : '';
    const msgColored =
      level === 'fatal' || level === 'error'
        ? c.red(cleanMsg)
        : level === 'warn'
          ? c.yellow(cleanMsg)
          : c.white(cleanMsg);

    const entries: InlineMetaEntry[] = [];
    if (als?.requestId) {
      entries.push({
        key: 'req',
        value: formatShortRequestId(als.requestId),
        tone: 'req',
      });
    }
    if (als?.queue && als?.jobId) {
      entries.push({ key: 'job', value: `${als.queue}#${als.jobId}` });
    }
    if (als?.businessId) {
      entries.push({ key: 'biz', value: formatShortRequestId(als.businessId) });
    }

    let stackTrace: string | undefined;
    if (mergedMeta) {
      for (const [key, val] of Object.entries(mergedMeta)) {
        if (val === undefined) continue;
        if (key === 'error') {
          const errInfo = serializeError(val);
          if (typeof errInfo.message === 'string') {
            entries.push({
              key: 'err',
              value: `"${sanitizeSingleLine(errInfo.message, 180)}"`,
              tone: 'err',
            });
          }
          if (typeof errInfo.stack === 'string') {
            stackTrace = errInfo.stack;
          }
          continue;
        }
        const safe = redactValue(val);
        const formatted =
          typeof safe === 'string'
            ? sanitizeSingleLine(safe, 120)
            : safeJsonStringify(safe);
        entries.push({ key, value: formatted });
      }
    }

    const metaStr = formatInlineMeta(c, entries);
    let line = `${ts} ${svc} ${badge}${ctxTag} ${msgColored}${metaStr ? `  ${metaStr}` : ''}`;
    if (stackTrace) {
      line += `\n${c.red.dim(stackTrace)}`;
    }
    this.writeLine(line, level);
  }

  private extractAlsFields(als?: LogContext): Record<string, unknown> {
    if (!als) return {};
    const fields: Record<string, unknown> = {};
    if (als.requestId) fields.requestId = als.requestId;
    if (als.correlationId) fields.correlationId = als.correlationId;
    if (als.userId) fields.userId = als.userId;
    if (als.userEmail) fields.userEmail = als.userEmail;
    if (als.organizationId) fields.organizationId = als.organizationId;
    if (als.businessId) fields.businessId = als.businessId;
    if (als.connectorId) fields.connectorId = als.connectorId;
    if (als.queue) fields.queue = als.queue;
    if (als.jobId) fields.jobId = als.jobId;
    return fields;
  }
}

export function createLogger(options?: LoggerOptions): BiznexLogger {
  return new BiznexLogger(options);
}
