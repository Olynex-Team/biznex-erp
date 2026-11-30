export interface LandedCostLineInput {
  quantity: number;
  unitPriceForeignCents: number; // e.g., 2550 = 25.50 CNY/USD/BDT
  weightGrams: number;
}

export interface AllocatedLandedLine {
  unitPriceBdtPoisha: bigint;
  lineGoodsBdtPoisha: bigint;
  allocatedLandedTotalPoisha: bigint;
  allocatedLandedPerUnitPoisha: bigint;
  finalLandedUnitCostPoisha: bigint;
}

/**
 * Pure integer-poisha Import & Local Landed Cost Allocator.
 * Converts foreign currency (BDT/USD/CNY) using exact integer exchangeRatePoisha
 * and spreads freight, customs/CNF, and local carrying costs across line items by VALUE, WEIGHT, or QUANTITY.
 */
export function allocateLandedCosts(params: {
  items: LandedCostLineInput[];
  exchangeRatePoisha: number; // 100 = 1.00 BDT, 1750 = ৳17.50/CNY, 12200 = ৳122/USD
  totalLandedAddonPoisha: bigint;
  method: 'VALUE' | 'WEIGHT' | 'QUANTITY';
}): {
  subtotalForeignCents: bigint;
  subtotalBdtPoisha: bigint;
  totalLandedCostPoisha: bigint;
  lines: AllocatedLandedLine[];
} {
  const rate = BigInt(Math.max(1, Math.round(params.exchangeRatePoisha)));
  let subtotalForeignCents = 0n;
  let subtotalBdtPoisha = 0n;

  const baseLines = params.items.map((item) => {
    const qty = Math.max(1, Math.floor(item.quantity));
    const foreignCents = BigInt(Math.max(0, Math.round(item.unitPriceForeignCents)));
    const unitPriceBdtPoisha = (foreignCents * rate + 50n) / 100n;
    const lineGoodsBdtPoisha = unitPriceBdtPoisha * BigInt(qty);

    subtotalForeignCents += foreignCents * BigInt(qty);
    subtotalBdtPoisha += lineGoodsBdtPoisha;

    return {
      qty,
      weightGrams: Math.max(0, Math.floor(item.weightGrams || 0)),
      unitPriceBdtPoisha,
      lineGoodsBdtPoisha,
    };
  });

  // Compute proportional weights per line
  const rawWeights = baseLines.map((l) => {
    if (params.method === 'WEIGHT') {
      return BigInt(l.weightGrams) * BigInt(l.qty);
    }
    if (params.method === 'QUANTITY') {
      return BigInt(l.qty);
    }
    return l.lineGoodsBdtPoisha;
  });

  const weightSum = rawWeights.reduce((s, w) => s + w, 0n);
  const fallbackWeights =
    weightSum > 0n
      ? rawWeights
      : baseLines.map((l) => BigInt(l.qty));
  const denom = fallbackWeights.reduce((s, w) => s + w, 0n);

  const addon = params.totalLandedAddonPoisha > 0n ? params.totalLandedAddonPoisha : 0n;
  let allocatedRunning = 0n;

  const lines: AllocatedLandedLine[] = baseLines.map((l, idx) => {
    let lineAllocated = 0n;
    if (addon > 0n && denom > 0n) {
      if (idx === baseLines.length - 1) {
        lineAllocated = addon - allocatedRunning;
      } else {
        lineAllocated = (addon * fallbackWeights[idx]!) / denom;
        allocatedRunning += lineAllocated;
      }
    }

    const allocatedLandedPerUnitPoisha = lineAllocated / BigInt(l.qty);
    const finalLandedUnitCostPoisha =
      l.unitPriceBdtPoisha + allocatedLandedPerUnitPoisha;

    return {
      unitPriceBdtPoisha: l.unitPriceBdtPoisha,
      lineGoodsBdtPoisha: l.lineGoodsBdtPoisha,
      allocatedLandedTotalPoisha: lineAllocated,
      allocatedLandedPerUnitPoisha,
      finalLandedUnitCostPoisha,
    };
  });

  return {
    subtotalForeignCents,
    subtotalBdtPoisha,
    totalLandedCostPoisha: subtotalBdtPoisha + addon,
    lines,
  };
}
