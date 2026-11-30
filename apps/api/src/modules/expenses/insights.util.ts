export interface BusinessHealthInput {
  deliveredCount: number;
  returnedCount: number;
  revenuePoisha: bigint;
  netProfitPoisha: bigint;
  lowStockSkus: number;
  totalSkus: number;
  overdueCodCount: number;
  pendingReturnsCount: number;
}

export interface BusinessHealthResult {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  breakdown: {
    fulfillment: number;
    profitability: number;
    inventory: number;
    cashCollection: number;
  };
}

export interface ReorderInputItem {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  availableQty: number;
  lowStockAlertAt: number;
  sold30d: number;
  hasOlderStock: boolean;
}

export interface ReorderForecastItem extends ReorderInputItem {
  dailyVelocity: number;
  daysRemaining: number | null;
  suggestedReorderQty: number;
  urgency: 'CRITICAL' | 'SOON' | 'DEAD_STOCK' | 'HEALTHY';
}

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Computes a 0-100 operational & financial Business Health Score without penalizing fresh setups.
 */
export function computeBusinessHealthScore(
  input: BusinessHealthInput,
): BusinessHealthResult {
  const completed = input.deliveredCount + input.returnedCount;
  const fulfillment =
    completed > 0
      ? clamp((input.deliveredCount / completed) * 100)
      : 85; // Neutral-positive baseline for fresh businesses

  let profitability = 80;
  if (input.revenuePoisha > 0n) {
    const marginPct =
      (Number(input.netProfitPoisha) / Number(input.revenuePoisha)) * 100;
    // Map -10%..+25% margin smoothly into 20..100
    if (marginPct >= 20) profitability = 100;
    else if (marginPct <= -15) profitability = 20;
    else profitability = clamp(55 + marginPct * 2.25);
  }

  const inventory =
    input.totalSkus > 0
      ? clamp(((input.totalSkus - input.lowStockSkus) / input.totalSkus) * 100)
      : 85;

  const cashCollection = clamp(
    100 - input.overdueCodCount * 10 - input.pendingReturnsCount * 4,
    25,
    100,
  );

  const score = clamp(
    fulfillment * 0.3 +
      profitability * 0.3 +
      inventory * 0.2 +
      cashCollection * 0.2,
  );

  const grade: BusinessHealthResult['grade'] =
    score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D';

  return {
    score,
    grade,
    breakdown: {
      fulfillment,
      profitability,
      inventory,
      cashCollection,
    },
  };
}

const URGENCY_RANK: Record<ReorderForecastItem['urgency'], number> = {
  CRITICAL: 0,
  SOON: 1,
  DEAD_STOCK: 2,
  HEALTHY: 3,
};

/**
 * Forecasts days of stock remaining from 30-day sales velocity and recommends 30-day PO reorder quantities.
 */
export function computeReorderForecast(
  items: ReorderInputItem[],
): ReorderForecastItem[] {
  return items
    .map((item) => {
      const dailyVelocity = Math.round((item.sold30d / 30) * 100) / 100;
      const daysRemaining =
        dailyVelocity > 0
          ? Math.max(0, Math.round(item.availableQty / dailyVelocity))
          : null;

      let suggestedReorderQty = 0;
      if (dailyVelocity > 0) {
        suggestedReorderQty = Math.max(
          0,
          Math.ceil(dailyVelocity * 30 - item.availableQty),
        );
      } else if (item.availableQty <= item.lowStockAlertAt) {
        suggestedReorderQty = Math.max(
          0,
          Math.max(item.lowStockAlertAt * 2, 10) - item.availableQty,
        );
      }

      let urgency: ReorderForecastItem['urgency'] = 'HEALTHY';
      if (
        item.availableQty <= 0 ||
        item.availableQty <= item.lowStockAlertAt ||
        (daysRemaining !== null && daysRemaining <= 7)
      ) {
        urgency = 'CRITICAL';
      } else if (daysRemaining !== null && daysRemaining <= 21) {
        urgency = 'SOON';
      } else if (
        item.sold30d === 0 &&
        item.availableQty > Math.max(5, item.lowStockAlertAt) &&
        item.hasOlderStock
      ) {
        urgency = 'DEAD_STOCK';
      }

      return {
        ...item,
        dailyVelocity,
        daysRemaining,
        suggestedReorderQty,
        urgency,
      };
    })
    .sort((a, b) => {
      const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
      if (rankDiff !== 0) return rankDiff;
      return b.sold30d - a.sold30d;
    });
}
