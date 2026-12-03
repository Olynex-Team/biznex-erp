export const CAPEX_RECOVERY_MODES = [
  'REVENUE_PCT',
  'PROFIT_PCT',
  'SEPARATE_ONLY',
  'FIXED_DEPRECIATION',
] as const;

export type CapexRecoveryMode = (typeof CAPEX_RECOVERY_MODES)[number];

export interface CapexRecoverySummaryInput {
  totalInvestedPoisha: bigint;
  totalRecoveredPoisha: bigint;
  periodRevenuePoisha: bigint;
  periodOperatingProfitPoisha: bigint;
  monthlyDepreciationPoisha: bigint;
  mode: CapexRecoveryMode;
  ratePct: number;
}

export interface CapexRecoverySummary {
  mode: CapexRecoveryMode;
  ratePct: number;
  totalInvestedPoisha: bigint;
  totalRecoveredPoisha: bigint;
  remainingCapexPoisha: bigint;
  paybackPct: number;
  suggestedReservePoisha: bigint;
  distributableOperatingProfitPoisha: bigint;
  estimatedPaybackMonths: number | null;
}

export function computeCapexRecoverySummary(
  input: CapexRecoverySummaryInput,
): CapexRecoverySummary {
  const safeRatePct = Math.max(0, Math.min(100, Number(input.ratePct || 0)));
  const bps = BigInt(Math.round(safeRatePct * 100));

  const remainingCapexPoisha =
    input.totalInvestedPoisha > input.totalRecoveredPoisha
      ? input.totalInvestedPoisha - input.totalRecoveredPoisha
      : 0n;

  let rawReserve = 0n;
  if (input.mode === 'REVENUE_PCT') {
    rawReserve =
      input.periodRevenuePoisha > 0n
        ? (input.periodRevenuePoisha * bps) / 10000n
        : 0n;
  } else if (input.mode === 'PROFIT_PCT') {
    rawReserve =
      input.periodOperatingProfitPoisha > 0n
        ? (input.periodOperatingProfitPoisha * bps) / 10000n
        : 0n;
  } else if (input.mode === 'FIXED_DEPRECIATION') {
    rawReserve =
      input.monthlyDepreciationPoisha > 0n
        ? input.monthlyDepreciationPoisha
        : 0n;
  }

  const suggestedReservePoisha =
    input.totalInvestedPoisha > 0n &&
    (input.mode === 'REVENUE_PCT' || input.mode === 'PROFIT_PCT')
      ? rawReserve > remainingCapexPoisha
        ? remainingCapexPoisha
        : rawReserve
      : rawReserve;

  const paybackPct =
    input.totalInvestedPoisha > 0n
      ? Math.min(
          100,
          Math.round(
            Number((input.totalRecoveredPoisha * 1000n) / input.totalInvestedPoisha),
          ) / 10,
        )
      : 0;

  const estimatedPaybackMonths =
    suggestedReservePoisha > 0n && remainingCapexPoisha > 0n
      ? Math.ceil(Number(remainingCapexPoisha) / Number(suggestedReservePoisha))
      : null;

  return {
    mode: input.mode,
    ratePct: safeRatePct,
    totalInvestedPoisha: input.totalInvestedPoisha,
    totalRecoveredPoisha: input.totalRecoveredPoisha,
    remainingCapexPoisha,
    paybackPct,
    suggestedReservePoisha,
    distributableOperatingProfitPoisha:
      input.periodOperatingProfitPoisha - suggestedReservePoisha,
    estimatedPaybackMonths,
  };
}
