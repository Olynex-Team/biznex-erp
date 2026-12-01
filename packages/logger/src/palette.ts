import chalk from 'chalk';
import { sanitizeSingleLine } from './redact';
import type { ColorMode } from './types';

/**
 * Creates a Chalk v4 instance tuned for TTY, CI, NO_COLOR, FORCE_COLOR, and Turborepo piped streams.
 */
export function createChalkInstance(colorMode: ColorMode = 'auto'): chalk.Chalk {
  if (colorMode === 'false') {
    return new chalk.Instance({ level: 0 });
  }
  if (colorMode === 'true') {
    return new chalk.Instance({ level: 3 });
  }

  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') {
    return new chalk.Instance({ level: 0 });
  }

  if (process.env.FORCE_COLOR !== undefined) {
    const fc = process.env.FORCE_COLOR.trim().toLowerCase();
    if (fc === '0' || fc === 'false') {
      return new chalk.Instance({ level: 0 });
    }
    if (fc === '1') {
      return new chalk.Instance({ level: 1 });
    }
    if (fc === '2') {
      return new chalk.Instance({ level: 2 });
    }
    return new chalk.Instance({ level: 3 });
  }

  if (chalk.level > 0) {
    return new chalk.Instance({ level: chalk.level });
  }

  // Keep chalk colors vibrant under Turborepo piped dev streams when not in production/CI
  if (process.env.NODE_ENV !== 'production' && !process.env.CI) {
    return new chalk.Instance({ level: 2 });
  }

  return new chalk.Instance({ level: 0 });
}

export function formatTimestamp(date: Date, timeZone?: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      ...(timeZone ? { timeZone } : {}),
    });
    return formatter.format(date);
  } catch {
    return date.toISOString().slice(11, 23);
  }
}

export function formatBytes(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes) || bytes < 0) {
    return '-';
  }
  if (bytes < 1024) return `${Math.round(bytes)}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  if (ms < 10) return `${ms.toFixed(1)}ms`;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function formatShortRequestId(requestId: string): string {
  const clean = sanitizeSingleLine(requestId, 64);
  if (
    clean.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)
  ) {
    return clean.slice(0, 8);
  }
  return clean.length > 24 ? clean.slice(0, 24) : clean;
}

export function colorizeService(c: chalk.Chalk, service: string): string {
  const label = service.toUpperCase().padEnd(6, ' ');
  switch (service.toLowerCase()) {
    case 'api':
      return c.cyan.bold(label);
    case 'worker':
      return c.magenta.bold(label);
    case 'web':
      return c.blue.bold(label);
    case 'db':
      return c.yellow.bold(label);
    case 'sdk':
      return c.green.bold(label);
    default:
      return c.white.bold(label);
  }
}

export type LogBadge =
  | 'TRACE'
  | 'DEBUG'
  | 'INFO'
  | 'HTTP'
  | 'OUT'
  | 'JOB'
  | 'DB'
  | 'WARN'
  | 'ERROR'
  | 'FATAL';

export function colorizeBadge(c: chalk.Chalk, badge: LogBadge): string {
  const padded = badge.padEnd(5, ' ');
  switch (badge) {
    case 'TRACE':
      return c.gray(padded);
    case 'DEBUG':
      return c.blue(padded);
    case 'INFO':
      return c.green.bold(padded);
    case 'HTTP':
      return c.cyan.bold(padded);
    case 'OUT':
      return c.blueBright.bold(padded);
    case 'JOB':
      return c.magentaBright.bold(padded);
    case 'DB':
      return c.yellow.bold(padded);
    case 'WARN':
      return c.yellow.bold(padded);
    case 'ERROR':
      return c.red.bold(padded);
    case 'FATAL':
      return c.bgRed.white.bold(` ${badge} `);
  }
}

export function colorizeMethod(c: chalk.Chalk, method: string): string {
  const upper = method.toUpperCase().padEnd(6, ' ');
  switch (method.toUpperCase()) {
    case 'GET':
      return c.cyan.bold(upper);
    case 'POST':
      return c.green.bold(upper);
    case 'PUT':
    case 'PATCH':
      return c.yellow.bold(upper);
    case 'DELETE':
      return c.red.bold(upper);
    default:
      return c.gray(upper);
  }
}

export function colorizeStatus(
  c: chalk.Chalk,
  statusCode: number,
  aborted?: boolean,
): string {
  if (aborted || statusCode === 499) {
    return c.magenta.bold(String(statusCode));
  }
  if (statusCode >= 500) {
    return c.bgRed.white.bold(` ${statusCode} `);
  }
  if (statusCode >= 400) {
    return c.yellow.bold(String(statusCode));
  }
  if (statusCode >= 300) {
    return c.cyan.bold(String(statusCode));
  }
  if (statusCode >= 200) {
    return c.green.bold(String(statusCode));
  }
  return c.white(String(statusCode));
}

export function colorizeDuration(
  c: chalk.Chalk,
  durationMs: number,
  slowThresholdMs: number,
): string {
  const text = formatDuration(durationMs);
  if (durationMs >= slowThresholdMs) {
    return c.red.bold(text);
  }
  if (durationMs >= Math.min(250, slowThresholdMs * 0.5)) {
    return c.yellow(text);
  }
  return c.dim(text);
}

export interface InlineMetaEntry {
  key: string;
  value: string;
  tone?: 'req' | 'err' | 'accent' | 'default';
}

export function formatInlineMeta(
  c: chalk.Chalk,
  entries: InlineMetaEntry[],
): string {
  if (entries.length === 0) return '';
  return entries
    .map(({ key, value, tone }) => {
      const k = c.dim(`${key}=`);
      switch (tone) {
        case 'req':
          return `${k}${c.magenta(value)}`;
        case 'err':
          return `${k}${c.red(value)}`;
        case 'accent':
          return `${k}${c.cyan(value)}`;
        default:
          return `${k}${c.white(value)}`;
      }
    })
    .join('  ');
}
