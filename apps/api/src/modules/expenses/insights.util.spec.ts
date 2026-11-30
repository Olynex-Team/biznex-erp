import { describe, expect, it } from 'vitest';
import {
  computeBusinessHealthScore,
  computeReorderForecast,
} from './insights.util';

describe('insights.util', () => {
  it('assigns neutral-healthy baseline to fresh businesses with 0 orders', () => {
    const res = computeBusinessHealthScore({
      deliveredCount: 0,
      returnedCount: 0,
      revenuePoisha: 0n,
      netProfitPoisha: 0n,
      lowStockSkus: 0,
      totalSkus: 0,
      overdueCodCount: 0,
      pendingReturnsCount: 0,
    });
    expect(res.score).toBeGreaterThanOrEqual(80);
    expect(['A', 'B']).toContain(res.grade);
  });

  it('penalizes low delivery rate, negative margin, and overdue COD', () => {
    const res = computeBusinessHealthScore({
      deliveredCount: 10,
      returnedCount: 10,
      revenuePoisha: 100_000n,
      netProfitPoisha: -20_000n,
      lowStockSkus: 4,
      totalSkus: 5,
      overdueCodCount: 5,
      pendingReturnsCount: 5,
    });
    expect(res.score).toBeLessThan(55);
    expect(['C', 'D']).toContain(res.grade);
  });

  it('forecasts critical stockout and dead stock correctly', () => {
    const forecast = computeReorderForecast([
      {
        variantId: 'v-fast',
        sku: 'SKU-FAST',
        productName: 'Deshi Honey',
        variantName: '500g',
        availableQty: 12,
        lowStockAlertAt: 5,
        sold30d: 90, // 3/day -> 4 days left -> need 30*3 - 12 = 78
        hasOlderStock: false,
      },
      {
        variantId: 'v-dead',
        sku: 'SKU-DEAD',
        productName: 'Old Frame',
        variantName: 'Red',
        availableQty: 40,
        lowStockAlertAt: 5,
        sold30d: 0,
        hasOlderStock: true,
      },
    ]);

    const [first, second] = forecast;
    if (!first || !second) {
      throw new Error('Expected two forecast items');
    }

    expect(first.variantId).toBe('v-fast');
    expect(first.urgency).toBe('CRITICAL');
    expect(first.daysRemaining).toBe(4);
    expect(first.suggestedReorderQty).toBe(78);

    expect(second.variantId).toBe('v-dead');
    expect(second.urgency).toBe('DEAD_STOCK');
    expect(second.suggestedReorderQty).toBe(0);
  });
});
