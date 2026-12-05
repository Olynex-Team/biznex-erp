export type OverviewPeriodKey =
  | 'ALL'
  | 'TODAY'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_QUARTER'
  | 'CUSTOM';

export interface ResolvedOverviewPeriod {
  periodKey: OverviewPeriodKey;
  startDate: Date | null;
  endDate: Date | null;
}

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/**
 * Resolves Asia/Dhaka (UTC+6) date bounds for dashboard P&L / operational filters.
 * Note: Balance Sheet accounts remain cumulative as-of `endDate`.
 */
export function resolveOverviewPeriod(
  period?: string,
  from?: string,
  to?: string,
): ResolvedOverviewPeriod {
  const key = (period || 'ALL').trim().toUpperCase() as OverviewPeriodKey;
  const nowDhaka = new Date(Date.now() + DHAKA_OFFSET_MS);
  const y = nowDhaka.getUTCFullYear();
  const m = nowDhaka.getUTCMonth();
  const d = nowDhaka.getUTCDate();

  if (key === 'TODAY') {
    const startDate = new Date(Date.UTC(y, m, d) - DHAKA_OFFSET_MS);
    const endDate = new Date(Date.UTC(y, m, d + 1) - DHAKA_OFFSET_MS);
    return { periodKey: 'TODAY', startDate, endDate };
  }

  if (key === 'THIS_MONTH') {
    const startDate = new Date(Date.UTC(y, m, 1) - DHAKA_OFFSET_MS);
    const endDate = new Date(Date.UTC(y, m + 1, 1) - DHAKA_OFFSET_MS);
    return { periodKey: 'THIS_MONTH', startDate, endDate };
  }

  if (key === 'LAST_MONTH') {
    const startDate = new Date(Date.UTC(y, m - 1, 1) - DHAKA_OFFSET_MS);
    const endDate = new Date(Date.UTC(y, m, 1) - DHAKA_OFFSET_MS);
    return { periodKey: 'LAST_MONTH', startDate, endDate };
  }

  if (key === 'THIS_QUARTER') {
    const qStartMonth = Math.floor(m / 3) * 3;
    const startDate = new Date(Date.UTC(y, qStartMonth, 1) - DHAKA_OFFSET_MS);
    const endDate = new Date(Date.UTC(y, qStartMonth + 3, 1) - DHAKA_OFFSET_MS);
    return { periodKey: 'THIS_QUARTER', startDate, endDate };
  }

  if (key === 'CUSTOM' || from || to) {
    let startDate: Date | null = null;
    let endDate: Date | null = null;
    if (from && !Number.isNaN(Date.parse(from))) {
      const parsed = new Date(from);
      startDate = new Date(
        Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()) -
          DHAKA_OFFSET_MS,
      );
    }
    if (to && !Number.isNaN(Date.parse(to))) {
      const parsed = new Date(to);
      endDate = new Date(
        Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate() + 1,
        ) - DHAKA_OFFSET_MS,
      );
    }
    if (startDate || endDate) {
      return { periodKey: 'CUSTOM', startDate, endDate };
    }
  }

  return { periodKey: 'ALL', startDate: null, endDate: null };
}
