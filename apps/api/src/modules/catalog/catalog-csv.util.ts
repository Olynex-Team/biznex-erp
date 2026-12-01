export interface ParsedCatalogCsvRow {
  rowNumber: number;
  productName: string;
  category?: string;
  sourcingMode?: 'PURCHASED' | 'MANUFACTURED' | 'HYBRID' | 'MAKE_TO_ORDER' | 'SERVICE';
  sku: string;
  variantName: string;
  attributes?: Record<string, string>;
  retailPriceBdt: number;
  compareAtPriceBdt?: number;
  posPriceBdt?: number;
  wholesalePriceBdt?: number;
  defaultCostBdt?: number;
  weightGrams?: number;
  openingStockQty?: number;
  barcode?: string;
  imageUrl?: string;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function numOrUndefined(raw?: string): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/[৳,\s]/g, '');
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Parses a product/variant catalog CSV with flexible column aliases (supports Khamari, Axvoro & generic exports).
 */
export function parseCatalogCsv(csvText: string): {
  rows: ParsedCatalogCsvRow[];
  skipped: Array<{ rowNumber: number; reason: string }>;
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      rows: [],
      skipped: [{ rowNumber: 1, reason: 'CSV must include a header row and at least one data row.' }],
    };
  }

  const headers = splitCsvLine(lines[0]!).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );

  const findCol = (...candidates: string[]) =>
    headers.findIndex((h) => candidates.includes(h));

  const idxName = findCol('productname', 'name', 'title', 'product');
  const idxCat = findCol('category', 'cat');
  const idxMode = findCol('sourcingmode', 'mode');
  const idxSku = findCol('sku', 'variantsku', 'code');
  const idxVar = findCol('variantname', 'variant', 'label');
  const idxColor = findCol('color', 'colour');
  const idxSize = findCol('size');
  const idxRetail = findCol('retailpricebdt', 'retailprice', 'price', 'onlineprice', 'sellingprice');
  const idxMrp = findCol('compareatpricebdt', 'compareatprice', 'originalprice', 'mrp');
  const idxPos = findCol('pospricebdt', 'posprice');
  const idxB2b = findCol('wholesalepricebdt', 'wholesaleprice', 'b2bprice');
  const idxCost = findCol('defaultcostbdt', 'costprice', 'cost', 'unitcost');
  const idxWeight = findCol('weightgrams', 'weight', 'weightg');
  const idxStock = findCol('openingstockqty', 'openingstock', 'stock', 'qty', 'quantity');
  const idxBarcode = findCol('barcode');
  const idxImage = findCol('imageurl', 'image');

  const rows: ParsedCatalogCsvRow[] = [];
  const skipped: Array<{ rowNumber: number; reason: string }> = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]!);
    const get = (idx: number) => (idx >= 0 ? (cols[idx] ?? '').trim() : '');

    const productName = get(idxName);
    const sku = get(idxSku).toUpperCase();
    const retailPriceBdt = numOrUndefined(get(idxRetail));

    if (!productName) {
      skipped.push({ rowNumber: i + 1, reason: 'Missing productName' });
      continue;
    }
    if (!sku || sku.length < 2) {
      skipped.push({ rowNumber: i + 1, reason: 'Missing or invalid SKU' });
      continue;
    }
    if (retailPriceBdt === undefined) {
      skipped.push({ rowNumber: i + 1, reason: `Missing valid retailPriceBdt for ${sku}` });
      continue;
    }

    const color = get(idxColor);
    const size = get(idxSize);
    const attributes: Record<string, string> = {};
    if (color) attributes.color = color;
    if (size) attributes.size = size;

    const variantName =
      get(idxVar) ||
      [color, size].filter(Boolean).join(' / ') ||
      'Standard';

    const rawMode = get(idxMode).toUpperCase();
    const sourcingMode = (
      ['PURCHASED', 'MANUFACTURED', 'HYBRID', 'MAKE_TO_ORDER', 'SERVICE'].includes(rawMode)
        ? rawMode
        : 'PURCHASED'
    ) as ParsedCatalogCsvRow['sourcingMode'];

    const weightRaw = numOrUndefined(get(idxWeight));
    // If header was "weight" and number <= 30, treat as kg if < 20? No, keep grams or check header
    const weightGrams =
      weightRaw !== undefined ? Math.round(weightRaw) : undefined;

    rows.push({
      rowNumber: i + 1,
      productName,
      category: get(idxCat) || undefined,
      sourcingMode,
      sku,
      variantName,
      attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
      retailPriceBdt,
      compareAtPriceBdt: numOrUndefined(get(idxMrp)),
      posPriceBdt: numOrUndefined(get(idxPos)),
      wholesalePriceBdt: numOrUndefined(get(idxB2b)),
      defaultCostBdt: numOrUndefined(get(idxCost)),
      weightGrams,
      openingStockQty:
        numOrUndefined(get(idxStock)) !== undefined
          ? Math.floor(numOrUndefined(get(idxStock))!)
          : undefined,
      barcode: get(idxBarcode) || undefined,
      imageUrl: get(idxImage) || undefined,
    });
  }

  return { rows, skipped };
}
