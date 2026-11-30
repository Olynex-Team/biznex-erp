import { describe, it, expect } from 'vitest';
import {
  bdtToPoisha,
  poishaToBdt,
  formatBdt,
  applyBasisPoints,
  assertBalancedJournalLines,
  calculateProfitProjection,
  normalizeBdPhone,
} from './index';

describe('Integer Poisha & Accounting Invariants', () => {
  it('converts BDT numbers and strings to exact integer poisha', () => {
    expect(bdtToPoisha(1250)).toBe(125000n);
    expect(bdtToPoisha('1,250.75')).toBe(125075n);
    expect(bdtToPoisha('-440.5')).toBe(-44050n);
    expect(poishaToBdt(125075n)).toBe(1250.75);
    expect(formatBdt(125000000n)).toBe('৳12,50,000');
  });

  it('applies basis points with half-up rounding', () => {
    // 1% COD fee on ৳74,800 = ৳748
    expect(applyBasisPoints(7480000n, 100)).toBe(74800n);
  });

  it('accepts balanced journal lines and rejects unbalanced ones', () => {
    const res = assertBalancedJournalLines([
      { accountCode: '1100', debitPoisha: 110000n, creditPoisha: 0n },
      { accountCode: '4000', debitPoisha: 0n, creditPoisha: 110000n },
    ]);
    expect(res.totalDebitPoisha).toBe(110000n);

    expect(() =>
      assertBalancedJournalLines([
        { accountCode: '1100', debitPoisha: 110000n, creditPoisha: 0n },
        { accountCode: '4000', debitPoisha: 0n, creditPoisha: 109900n },
      ]),
    ).toThrow(/Unbalanced journal entry/);
  });

  it('reproduces Master Plan profit calculator numbers in integer poisha', () => {
    const result = calculateProfitProjection({
      sellingPricePoisha: bdtToPoisha(1100),
      productCostPoisha: bdtToPoisha(440),
      rawOrders: 100,
      confirmationRatePct: 85,
      deliverySuccessRatePct: 80,
      adCpaPerRawOrderPoisha: bdtToPoisha(100),
      deliveryChargePerShippedPoisha: bdtToPoisha(100),
      extraReturnChargePerReturnPoisha: bdtToPoisha(60),
      packagingPerShippedPoisha: bdtToPoisha(25),
      codChargeBps: 100,
      operationalOverheadPerRawOrderPoisha: bdtToPoisha(40),
      callSmsPerRawOrderPoisha: bdtToPoisha(5),
      batchDamageLossPoisha: bdtToPoisha(500),
    });

    expect(result.shippedOrders).toBe(85);
    expect(result.deliveredOrders).toBe(68);
    expect(result.returnedOrders).toBe(17);
    expect(result.deliveredRevenuePoisha).toBe(bdtToPoisha(74800));
    expect(result.totalExpensesPoisha).toBe(bdtToPoisha(57313));
    expect(result.netProfitPoisha).toBe(bdtToPoisha(17487));
    expect(result.netProfitMarginPct).toBe(23.37);
  });

  it('normalizes Bangladesh phone formats including Bangla numerals', () => {
    expect(normalizeBdPhone('+880 1714-053051')).toBe('01714053051');
    expect(normalizeBdPhone('০১৭১৪০৫৩০৫১')).toBe('01714053051');
    expect(normalizeBdPhone('1714053051')).toBe('01714053051');
    expect(normalizeBdPhone('0212345678')).toBeNull();
  });
});
