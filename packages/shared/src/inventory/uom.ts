export const STOCK_UNITS = ['pcs', 'sqft', 'kg', 'ft', 'ltr', 'm', 'sheet'] as const;

export type StockUnit = (typeof STOCK_UNITS)[number];

export type DimensionUnit = 'inch' | 'ft';

export interface RawMaterialPreset {
  key: string;
  label: string;
  stockUnit: StockUnit;
  purchaseUnit: string;
  purchaseUnitMultiplier: number;
  category: 'Raw Material' | 'Packaging';
}

export const RAW_MATERIAL_PRESETS: readonly RawMaterialPreset[] = [
  {
    key: 'SHEET_4X8',
    label: '4×8 Sheet (32 sqft)',
    stockUnit: 'sqft',
    purchaseUnit: 'sheet',
    purchaseUnitMultiplier: 32,
    category: 'Raw Material',
  },
  {
    key: 'SHEET_4X10',
    label: '4×10 Sheet (40 sqft)',
    stockUnit: 'sqft',
    purchaseUnit: 'sheet',
    purchaseUnitMultiplier: 40,
    category: 'Raw Material',
  },
  {
    key: 'PIPE_20FT',
    label: '20ft Pipe (20 ft)',
    stockUnit: 'ft',
    purchaseUnit: 'pipe',
    purchaseUnitMultiplier: 20,
    category: 'Raw Material',
  },
  {
    key: 'WEIGHT_KG',
    label: 'Rod / Metal (kg)',
    stockUnit: 'kg',
    purchaseUnit: '',
    purchaseUnitMultiplier: 1,
    category: 'Raw Material',
  },
  {
    key: 'PACKAGING_PCS',
    label: 'Packaging / Rope (pcs)',
    stockUnit: 'pcs',
    purchaseUnit: '',
    purchaseUnitMultiplier: 1,
    category: 'Packaging',
  },
];

export function computeRectAreaSqFt(
  length: number,
  width: number,
  unit: DimensionUnit = 'inch',
): number {
  const len = Number(length);
  const wid = Number(width);
  if (!Number.isFinite(len) || !Number.isFinite(wid) || len <= 0 || wid <= 0) {
    return 0;
  }
  const sqFt = unit === 'inch' ? (len * wid) / 144 : len * wid;
  return Number(sqFt.toFixed(4));
}

export function computeBillableSqFt(
  actualSqFt: number,
  minBillableSqFt = 1,
): number {
  const actual = Number(actualSqFt);
  if (!Number.isFinite(actual) || actual <= 0) {
    return 0;
  }
  const minArea = Number.isFinite(Number(minBillableSqFt))
    ? Math.max(0, Number(minBillableSqFt))
    : 0;
  return Number(Math.max(minArea, actual).toFixed(2));
}

export function computePiecesPerSheet(
  pieceAreaSqFt: number,
  sheetAreaSqFt = 32,
): number {
  const piece = Number(pieceAreaSqFt);
  const sheet = Number(sheetAreaSqFt);
  if (!Number.isFinite(piece) || !Number.isFinite(sheet) || piece <= 0 || sheet <= 0) {
    return 0;
  }
  return Math.floor(sheet / piece);
}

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
