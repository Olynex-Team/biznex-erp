export const ITEM_TYPES = [
  'FINISHED_GOOD',
  'TRADING_GOOD',
  'RAW_MATERIAL',
  'PACKAGING_MATERIAL',
  'CONSUMABLE',
  'SPARE_PART',
  'SERVICE',
  'SCRAP_RECOVERABLE',
] as const;

export type ItemTypeKey = (typeof ITEM_TYPES)[number];

export interface ItemClassificationDefaults {
  itemType: ItemTypeKey;
  label: string;
  inventoryAccountCode: string;
  trackInventory: boolean;
  isSellableInPos: boolean;
  isSellableOnline: boolean;
  isPurchasable: boolean;
  isConsumableInBom: boolean;
}

export const ITEM_TYPE_DEFAULTS: Record<ItemTypeKey, ItemClassificationDefaults> = {
  FINISHED_GOOD: {
    itemType: 'FINISHED_GOOD',
    label: 'Manufactured Finished Good',
    inventoryAccountCode: '1220',
    trackInventory: true,
    isSellableInPos: true,
    isSellableOnline: true,
    isPurchasable: false,
    isConsumableInBom: false,
  },
  TRADING_GOOD: {
    itemType: 'TRADING_GOOD',
    label: 'Purchased Trading Product',
    inventoryAccountCode: '1220',
    trackInventory: true,
    isSellableInPos: true,
    isSellableOnline: true,
    isPurchasable: true,
    isConsumableInBom: false,
  },
  RAW_MATERIAL: {
    itemType: 'RAW_MATERIAL',
    label: 'Raw Material / Metal Sheet',
    inventoryAccountCode: '1200',
    trackInventory: true,
    isSellableInPos: false,
    isSellableOnline: false,
    isPurchasable: true,
    isConsumableInBom: true,
  },
  PACKAGING_MATERIAL: {
    itemType: 'PACKAGING_MATERIAL',
    label: 'Packaging Material',
    inventoryAccountCode: '1230',
    trackInventory: true,
    isSellableInPos: false,
    isSellableOnline: false,
    isPurchasable: true,
    isConsumableInBom: true,
  },
  CONSUMABLE: {
    itemType: 'CONSUMABLE',
    label: 'Workshop Consumable (Gas / Paint / Rod)',
    inventoryAccountCode: '1250',
    trackInventory: true,
    isSellableInPos: false,
    isSellableOnline: false,
    isPurchasable: true,
    isConsumableInBom: true,
  },
  SPARE_PART: {
    itemType: 'SPARE_PART',
    label: 'Machine Spare Part',
    inventoryAccountCode: '1260',
    trackInventory: true,
    isSellableInPos: false,
    isSellableOnline: false,
    isPurchasable: true,
    isConsumableInBom: false,
  },
  SERVICE: {
    itemType: 'SERVICE',
    label: 'Service (No Physical Stock)',
    inventoryAccountCode: '1220',
    trackInventory: false,
    isSellableInPos: true,
    isSellableOnline: true,
    isPurchasable: false,
    isConsumableInBom: false,
  },
  SCRAP_RECOVERABLE: {
    itemType: 'SCRAP_RECOVERABLE',
    label: 'Recoverable Scrap / Offcuts',
    inventoryAccountCode: '1200',
    trackInventory: true,
    isSellableInPos: false,
    isSellableOnline: false,
    isPurchasable: false,
    isConsumableInBom: false,
  },
};

export function inferItemTypeFromLegacy(input: {
  itemType?: string | null;
  sourcingMode?: string | null;
  category?: string | null;
}): ItemTypeKey {
  if (input.itemType && (ITEM_TYPES as readonly string[]).includes(input.itemType)) {
    return input.itemType as ItemTypeKey;
  }
  const mode = (input.sourcingMode || '').toUpperCase();
  const cat = (input.category || '').trim().toLowerCase();

  if (mode === 'SERVICE') return 'SERVICE';
  if (cat.includes('packaging') || cat.includes('pack')) return 'PACKAGING_MATERIAL';
  if (cat.includes('raw') || cat.includes('sheet') || cat.includes('material')) {
    return 'RAW_MATERIAL';
  }
  if (cat.includes('consumable') || cat.includes('gas')) return 'CONSUMABLE';
  if (cat.includes('spare')) return 'SPARE_PART';
  if (mode === 'MANUFACTURED' || mode === 'MAKE_TO_ORDER') return 'FINISHED_GOOD';
  return 'TRADING_GOOD';
}

export function resolveItemClassification(input: {
  itemType?: string | null;
  sourcingMode?: string | null;
  category?: string | null;
  inventoryAccountCode?: string | null;
  trackInventory?: boolean;
  isSellableInPos?: boolean;
  isSellableOnline?: boolean;
  isPurchasable?: boolean;
  isConsumableInBom?: boolean;
  allowNegativeStock?: boolean;
}) {
  const itemType = inferItemTypeFromLegacy(input);
  const defaults = ITEM_TYPE_DEFAULTS[itemType];
  return {
    itemType,
    inventoryAccountCode:
      input.inventoryAccountCode?.trim() || defaults.inventoryAccountCode,
    trackInventory: input.trackInventory ?? defaults.trackInventory,
    isSellableInPos: input.isSellableInPos ?? defaults.isSellableInPos,
    isSellableOnline: input.isSellableOnline ?? defaults.isSellableOnline,
    isPurchasable: input.isPurchasable ?? defaults.isPurchasable,
    isConsumableInBom: input.isConsumableInBom ?? defaults.isConsumableInBom,
    allowNegativeStock: input.allowNegativeStock ?? false,
  };
}
