export const STOCK_UNITS = ['pcs', 'sqft', 'kg', 'ft', 'ltr', 'm', 'sheet'] as const;

export type StockUnit = (typeof STOCK_UNITS)[number];

const FRACTIONAL_UNITS = new Set(['sqft', 'kg', 'ft', 'ltr', 'm']);

export function getDefaultQuantityScale(stockUnit: string): number {
  const normalized = stockUnit.trim().toLowerCase();
  return FRACTIONAL_UNITS.has(normalized) ? 100 : 1;
}

export function toStoredQty(displayQty: number, scale = 1): number {
  const safeScale = Math.max(1, Math.round(scale));
  return Math.round(Number(displayQty) * safeScale);
}

export function fromStoredQty(storedQty: number, scale = 1): number {
  const safeScale = Math.max(1, Math.round(scale));
  return storedQty / safeScale;
}

export function calculateScaledCostPoisha(
  unitCostPoisha: bigint,
  storedQty: number,
  scale = 1,
): bigint {
  const safeScale = BigInt(Math.max(1, Math.round(scale)));
  return (unitCostPoisha * BigInt(storedQty)) / safeScale;
}

export function convertPurchasePacksToBaseQty(
  packs: number,
  multiplier = 1,
): number {
  return Number(packs) * Math.max(0.0001, Number(multiplier || 1));
}

export function formatStockQty(
  storedQty: number,
  stockUnit = 'pcs',
  scale = 1,
  purchaseUnit?: string | null,
  multiplier = 1,
): string {
  const safeScale = Math.max(1, Math.round(scale));
  const display = fromStoredQty(storedQty, safeScale);
  const unit = stockUnit || 'pcs';
  const qtyText = safeScale > 1 ? display.toFixed(2) : String(display);

  if (purchaseUnit && multiplier > 1) {
    const packs = display / multiplier;
    const plural =
      purchaseUnit.endsWith('s') || Math.abs(packs - 1) < 0.005
        ? purchaseUnit
        : `${purchaseUnit}s`;
    return `${qtyText} ${unit} (${packs.toFixed(2)} ${plural})`;
  }

  return `${qtyText} ${unit}`;
}
