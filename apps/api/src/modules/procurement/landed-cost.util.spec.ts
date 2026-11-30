import { describe, expect, it } from 'vitest';
import { allocateLandedCosts } from './landed-cost.util';

describe('allocateLandedCosts (Integer Poisha Import Landed Cost Engine)', () => {
  it('converts CNY foreign prices to BDT poisha and allocates freight+customs by VALUE', () => {
    const res = allocateLandedCosts({
      items: [
        { quantity: 100, unitPriceForeignCents: 2000, weightGrams: 500 }, // 20 CNY * 100 = 2000 CNY
        { quantity: 50, unitPriceForeignCents: 6000, weightGrams: 200 }, // 60 CNY * 50 = 3000 CNY
      ],
      exchangeRatePoisha: 1750, // ৳17.50 / CNY
      totalLandedAddonPoisha: 1_000_000n, // ৳10,000 freight+customs
      method: 'VALUE',
    });

    // Item 1: 20 CNY * ৳17.50 = ৳350 (35,000 poisha); line = ৳35,000 (40% of value)
    // Item 2: 60 CNY * ৳17.50 = ৳1,050 (105,000 poisha); line = ৳52,500 (60% of value)
    expect(res.subtotalBdtPoisha).toBe(8_750_000n); // ৳87,500
    expect(res.totalLandedCostPoisha).toBe(9_750_000n); // ৳97,500
    expect(res.lines[0]!.allocatedLandedPerUnitPoisha).toBe(4_000n); // ৳40/unit
    expect(res.lines[0]!.finalLandedUnitCostPoisha).toBe(39_000n); // ৳390/unit
    expect(res.lines[1]!.allocatedLandedPerUnitPoisha).toBe(12_000n); // ৳120/unit
    expect(res.lines[1]!.finalLandedUnitCostPoisha).toBe(117_000n); // ৳1,170/unit
  });

  it('allocates air-freight costs proportionally by WEIGHT', () => {
    const res = allocateLandedCosts({
      items: [
        { quantity: 10, unitPriceForeignCents: 1000, weightGrams: 900 }, // 9,000g (90%)
        { quantity: 10, unitPriceForeignCents: 1000, weightGrams: 100 }, // 1,000g (10%)
      ],
      exchangeRatePoisha: 12200, // ৳122 / USD
      totalLandedAddonPoisha: 1_000_000n, // ৳10,000 air cargo
      method: 'WEIGHT',
    });

    expect(res.lines[0]!.allocatedLandedTotalPoisha).toBe(900_000n); // ৳9,000
    expect(res.lines[1]!.allocatedLandedTotalPoisha).toBe(100_000n); // ৳1,000
    expect(res.lines[0]!.allocatedLandedPerUnitPoisha).toBe(90_000n); // ৳900/unit
    expect(res.lines[1]!.allocatedLandedPerUnitPoisha).toBe(10_000n); // ৳100/unit
  });

  it('handles zero landed add-ons in local BDT purchases with zero precision drift', () => {
    const res = allocateLandedCosts({
      items: [{ quantity: 25, unitPriceForeignCents: 44550, weightGrams: 0 }],
      exchangeRatePoisha: 100, // BDT
      totalLandedAddonPoisha: 0n,
      method: 'QUANTITY',
    });

    expect(res.lines[0]!.unitPriceBdtPoisha).toBe(44_550n);
    expect(res.lines[0]!.finalLandedUnitCostPoisha).toBe(44_550n);
    expect(res.totalLandedCostPoisha).toBe(1_113_750n);
  });
});
