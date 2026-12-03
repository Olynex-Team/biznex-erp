import { describe, expect, it } from 'vitest';
import {
  calculateScaledCostPoisha,
  convertPurchasePacksToBaseQty,
  formatStockQty,
  fromStoredQty,
  getDefaultQuantityScale,
  toStoredQty,
} from './uom';

describe('uom fractional inventory helpers', () => {
  it('determines scale and converts purchase sheets to scaled sqft storage', () => {
    const scale = getDefaultQuantityScale('sqft');
    expect(scale).toBe(100);
    expect(getDefaultQuantityScale('pcs')).toBe(1);

    const sqftFromTenSheets = convertPurchasePacksToBaseQty(10, 32);
    expect(sqftFromTenSheets).toBe(320);

    const stored = toStoredQty(sqftFromTenSheets, scale);
    expect(stored).toBe(32000);
    expect(fromStoredQty(stored, scale)).toBe(320);
  });

  it('computes exact poisha cost for fractional sqft deductions without drift', () => {
    const scale = 100;
    const unitCostPerSqFtPoisha = 12050n; // ৳120.50 per sqft
    const storedTaken = toStoredQty(2.5, scale); // 250 = 2.50 sqft
    const cost = calculateScaledCostPoisha(unitCostPerSqFtPoisha, storedTaken, scale);

    expect(cost).toBe(30125n); // ৳301.25 exact
  });

  it('formats stock quantities with optional purchase pack equivalent', () => {
    expect(formatStockQty(31750, 'sqft', 100, 'sheet', 32)).toBe(
      '317.50 sqft (9.92 sheets)',
    );
    expect(formatStockQty(45, 'pcs', 1)).toBe('45 pcs');
  });
});
