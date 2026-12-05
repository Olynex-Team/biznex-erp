import { describe, expect, it } from 'vitest';
import {
  ITEM_TYPE_DEFAULTS,
  inferItemTypeFromLegacy,
  resolveItemClassification,
} from './item-classification';

describe('item-classification enterprise rules', () => {
  it('defaults raw materials to 1200 and hides them from POS and online stores', () => {
    const raw = resolveItemClassification({ itemType: 'RAW_MATERIAL' });
    expect(raw.inventoryAccountCode).toBe('1200');
    expect(raw.isSellableInPos).toBe(false);
    expect(raw.isSellableOnline).toBe(false);
    expect(raw.isConsumableInBom).toBe(true);
    expect(raw.allowNegativeStock).toBe(false);
  });

  it('defaults packaging materials to 1230 and hides them from POS', () => {
    const pack = resolveItemClassification({ itemType: 'PACKAGING_MATERIAL' });
    expect(pack.inventoryAccountCode).toBe('1230');
    expect(pack.isSellableInPos).toBe(false);
    expect(pack.isConsumableInBom).toBe(true);
  });

  it('allows explicit POS opt-in on Cutnex sellable raw sheets while preserving GL 1200', () => {
    const cutnexSheet = resolveItemClassification({
      itemType: 'RAW_MATERIAL',
      isSellableInPos: true,
    });
    expect(cutnexSheet.inventoryAccountCode).toBe('1200');
    expect(cutnexSheet.isSellableInPos).toBe(true);
    expect(cutnexSheet.isSellableOnline).toBe(false);
  });

  it('infers itemType cleanly from legacy sourcingMode and category', () => {
    expect(inferItemTypeFromLegacy({ sourcingMode: 'MANUFACTURED' })).toBe(
      'FINISHED_GOOD',
    );
    expect(
      inferItemTypeFromLegacy({ sourcingMode: 'PURCHASED', category: 'Raw Material' }),
    ).toBe('RAW_MATERIAL');
    expect(
      inferItemTypeFromLegacy({ sourcingMode: 'PURCHASED', category: 'Packaging' }),
    ).toBe('PACKAGING_MATERIAL');
    expect(inferItemTypeFromLegacy({ sourcingMode: 'SERVICE' })).toBe('SERVICE');
    expect(ITEM_TYPE_DEFAULTS.CONSUMABLE.inventoryAccountCode).toBe('1250');
  });
});
