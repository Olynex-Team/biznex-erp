export type LogLevel =
  | 'trace'
  | 'debug'
  | 'info'
  | 'warn'
  | 'error'
  | 'fatal'
  | 'silent';

export type LogFormat = 'pretty' | 'json';

export type ColorMode = 'auto' | 'true' | 'false';

export type ServiceName = 'api' | 'worker' | 'web' | 'db' | 'sdk' | (string & {});

export interface LogContext {
  requestId?: string;
  correlationId?: string;
  service?: ServiceName;
  method?: string;
  path?: string;
  route?: string;
  ip?: string;
  userAgent?: string;
  userId?: string;
  userEmail?: string;
  organizationId?: string;
  businessId?: string;
  connectorId?: string;
  connectorDomain?: string;
  jobId?: string;
  queue?: string;
}

export type LogMeta = Record<string, unknown>;

export interface HttpRequestStartData {
  method: string;
  path: string;
  requestId?: string;
  ip?: string;
  userAgent?: string;
}

export interface HttpRequestLogData {
  method: string;
  path: string;
  route?: string;
  statusCode: number;
  durationMs: number;
  contentLength?: number | null;
  requestId?: string;
  ip?: string;
  userAgent?: string;
  userId?: string;
  userEmail?: string;
  organizationId?: string;
  businessId?: string;
  connectorId?: string;
  connectorDomain?: string;
  aborted?: boolean;
  errorSummary?: string;
  body?: unknown;
  query?: Record<string, unknown>;
}

export interface OutboundHttpLogData {
  method: string;
  url: string;
  statusCode?: number;
  durationMs: number;
  provider?: string;
  target?: string;
  ok: boolean;
  error?: string;
  meta?: LogMeta;
}

export interface JobLogData {
  queue: string;
  jobId: string;
  jobName?: string;
  attempt?: number;
  maxAttempts?: number;
  durationMs?: number;
  businessId?: string;
  resultSummary?: LogMeta;
  error?: unknown;
}

export interface DbQueryLogData {
  query: string;
  durationMs: number;
  target?: string;
  slow?: boolean;
}

export type LogWriter = (line: string, level: Exclude<LogLevel, 'silent'>) => void;

export interface LoggerOptions {
  service?: ServiceName;
  context?: string;
  level?: LogLevel;
  format?: LogFormat;
  color?: ColorMode;
  timeZone?: string;
  slowRequestMs?: number;
  slowQueryMs?: number;
  defaultMeta?: LogMeta;
  writer?: LogWriter;
}
