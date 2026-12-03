import { describe, expect, it } from 'vitest';
import { computeCapexRecoverySummary } from './capex-recovery';

describe('capex-recovery calculator', () => {
  it('scales revenue-percentage reserve smoothly between slow and peak months', () => {
    const invested = 330000000n; // ৳33,00,000
    const slow = computeCapexRecoverySummary({
      totalInvestedPoisha: invested,
      totalRecoveredPoisha: 0n,
      periodRevenuePoisha: 5000000n, // ৳50,000
      periodOperatingProfitPoisha: 1500000n, // ৳15,000
      monthlyDepreciationPoisha: 5500000n,
      mode: 'REVENUE_PCT',
      ratePct: 10,
    });
    expect(slow.suggestedReservePoisha).toBe(500000n); // ৳5,000 (not ৳55k loss!)
    expect(slow.distributableOperatingProfitPoisha).toBe(1000000n);

    const peak = computeCapexRecoverySummary({
      totalInvestedPoisha: invested,
      totalRecoveredPoisha: 0n,
      periodRevenuePoisha: 80000000n, // ৳8,00,000
      periodOperatingProfitPoisha: 30000000n, // ৳3,00,000
      monthlyDepreciationPoisha: 5500000n,
      mode: 'REVENUE_PCT',
      ratePct: 10,
    });
    expect(peak.suggestedReservePoisha).toBe(8000000n); // ৳80,000
    expect(peak.estimatedPaybackMonths).toBe(42);
  });

  it('reserves 0 when operating profit is negative under PROFIT_PCT mode', () => {
    const res = computeCapexRecoverySummary({
      totalInvestedPoisha: 10000000n,
      totalRecoveredPoisha: 2000000n,
      periodRevenuePoisha: 4000000n,
      periodOperatingProfitPoisha: -500000n,
      monthlyDepreciationPoisha: 166666n,
      mode: 'PROFIT_PCT',
      ratePct: 20,
    });

    expect(res.suggestedReservePoisha).toBe(0n);
    expect(res.paybackPct).toBe(20);
  });

  it('caps reserve at remaining CAPEX balance once nearly paid back', () => {
    const res = computeCapexRecoverySummary({
      totalInvestedPoisha: 10000000n,
      totalRecoveredPoisha: 9800000n,
      periodRevenuePoisha: 5000000n,
      periodOperatingProfitPoisha: 2000000n,
      monthlyDepreciationPoisha: 100000n,
      mode: 'REVENUE_PCT',
      ratePct: 10,
    });

    expect(res.remainingCapexPoisha).toBe(200000n);
    expect(res.suggestedReservePoisha).toBe(200000n);
  });
});
