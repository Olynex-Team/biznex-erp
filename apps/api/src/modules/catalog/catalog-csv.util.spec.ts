import { describe, expect, it } from 'vitest';
import { parseCatalogCsv } from './catalog-csv.util';

describe('parseCatalogCsv', () => {
  it('parses apparel multi-variant & agro product CSV rows cleanly', () => {
    const csv = [
      'productName,category,sourcingMode,sku,color,size,retailPriceBdt,compareAtPriceBdt,defaultCostBdt,weightGrams,openingStockQty',
      '"Premium Oxford Shirt",formal-shirt,PURCHASED,AXV-OXF-BLK-M,Black,M,1490,1850,680,350,25',
      '"Premium Oxford Shirt",formal-shirt,PURCHASED,AXV-OXF-BLK-L,Black,L,1490,1850,680,360,30',
      'Smart Nirani Weeder,Agro Tools,MANUFACTURED,KHM-NRN-01,,,1100,1350,440,1200,50',
      ',MissingName,PURCHASED,BAD-01,,,500,,,,',
    ].join('\n');

    const res = parseCatalogCsv(csv);
    expect(res.rows).toHaveLength(3);
    expect(res.skipped).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({
      productName: 'Premium Oxford Shirt',
      sku: 'AXV-OXF-BLK-M',
      variantName: 'Black / M',
      attributes: { color: 'Black', size: 'M' },
      retailPriceBdt: 1490,
      compareAtPriceBdt: 1850,
      defaultCostBdt: 680,
      weightGrams: 350,
      openingStockQty: 25,
    });
    expect(res.rows[2]?.sourcingMode).toBe('MANUFACTURED');
  });
});
