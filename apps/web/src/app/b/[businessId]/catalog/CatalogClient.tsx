'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Grid3X3,
  Layers,
  PackagePlus,
  Plus,
  PlusCircle,
  Printer,
  Save,
  Search,
  Sparkles,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatBdt,
  formatStockQty,
  ITEM_TYPE_DEFAULTS,
  type ItemTypeKey,
  poishaToBdt,
  ProductDeliveryRates,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  KpiCard,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';
import { QuickRawMaterialSlideOver } from '@/components/operations/QuickRawMaterialSlideOver';

interface PackageTier {
  id: string;
  label: string;
  quantity: number;
  priceBdt: number;
  freeShipping?: boolean;
}

interface ProductVariantRow {
  id: string;
  sku: string;
  barcode?: string | null;
  variantName: string;
  attributes?: Record<string, string> | null;
  retailPricePoisha: string;
  compareAtPricePoisha?: string | null;
  posPricePoisha: string;
  wholesalePricePoisha?: string;
  defaultCostPoisha: string;
  weightGrams?: number | null;
  stockUnit?: string;
  purchaseUnit?: string | null;
  purchaseUnitMultiplier?: number;
  quantityScale?: number;
  isActive?: boolean;
  stockSummary: {
    quantityOnHand: number;
    quantityAllocated: number;
    quantityAvailable: number;
    isLowStock: boolean;
  };
}

interface ProductRow {
  id: string;
  name: string;
  category?: string | null;
  collections?: string[];
  tags?: string[];
  description?: string | null;
  sourcingMode: string;
  itemType?: ItemTypeKey;
  inventoryAccountCode?: string;
  trackInventory?: boolean;
  isSellableInPos?: boolean;
  isSellableOnline?: boolean;
  isPurchasable?: boolean;
  isConsumableInBom?: boolean;
  allowNegativeStock?: boolean;
  isBundle: boolean;
  trackExpiry: boolean;
  lowStockAlertAt: number;
  imageUrl?: string | null;
  galleryUrls?: string[];
  deliveryRates?: ProductDeliveryRates | null;
  packageTiers?: PackageTier[] | null;
  isActive: boolean;
  variants: ProductVariantRow[];
}

interface MatrixDraftVariant {
  sku: string;
  variantName: string;
  attributes?: Record<string, string>;
  retailPriceBdt: number;
  compareAtPriceBdt?: number;
  posPriceBdt: number;
  wholesalePriceBdt: number;
  defaultCostBdt: number;
  weightGrams: number;
  barcode?: string;
}

interface InlineEditDraft {
  retailPriceBdt: number;
  compareAtPriceBdt: number;
  defaultCostBdt: number;
  weightGrams: number;
}

function slugSegment(val: string, maxLen = 4): string {
  const clean = val
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
  return (clean || 'VAR').slice(0, maxLen);
}

export function CatalogClient({ businessId }: { businessId: string }) {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState<'GROUPED' | 'FLAT'>('GROUPED');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  // Inline quick edits keyed by variantId
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, InlineEditDraft>>({});
  const [savingVariantId, setSavingVariantId] = useState<string | null>(null);

  // Bulk selection & bulk price bar (Flat view)
  const [selectedVariantIds, setSelectedVariantIds] = useState<string[]>([]);
  const [bulkPriceMode, setBulkPriceMode] = useState<'SET_RETAIL' | 'PCT_RETAIL'>('SET_RETAIL');
  const [bulkPriceValue, setBulkPriceValue] = useState(0);
  const [bulkSaving, setBulkSaving] = useState(false);

  // Create / Edit Product SlideOver
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [collectionsText, setCollectionsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [sourcingMode, setSourcingMode] = useState('PURCHASED');
  const [itemType, setItemType] = useState<ItemTypeKey>('TRADING_GOOD');
  const [isSellableInPos, setIsSellableInPos] = useState(true);
  const [isSellableOnline, setIsSellableOnline] = useState(true);
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [lowStockAlertAt, setLowStockAlertAt] = useState(10);
  const [imageUrl, setImageUrl] = useState('');
  const [galleryUrlsText, setGalleryUrlsText] = useState('');
  const [isBundle, setIsBundle] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);

  // Custom 3-zone delivery rates & landing-page package tiers
  const [customShipping, setCustomShipping] = useState(false);
  const [shipInside, setShipInside] = useState(80);
  const [shipSub, setShipSub] = useState(100);
  const [shipOutside, setShipOutside] = useState(130);
  const [packageTiers, setPackageTiers] = useState<PackageTier[]>([]);

  // Single SKU vs Multi-Axis Variant Matrix (create mode)
  const [variantCreationMode, setVariantCreationMode] = useState<'SINGLE' | 'MATRIX'>('SINGLE');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [variantName, setVariantName] = useState('Standard');
  const [retailPriceBdt, setRetailPriceBdt] = useState(1100);
  const [compareAtPriceBdt, setCompareAtPriceBdt] = useState(0);
  const [posPriceBdt, setPosPriceBdt] = useState(1050);
  const [wholesalePriceBdt, setWholesalePriceBdt] = useState(900);
  const [defaultCostBdt, setDefaultCostBdt] = useState(440);
  const [weightGrams, setWeightGrams] = useState(500);
  const [stockUnit, setStockUnit] = useState('pcs');
  const [purchaseUnit, setPurchaseUnit] = useState('');
  const [purchaseUnitMultiplier, setPurchaseUnitMultiplier] = useState(1);
  const [bundleComponents, setBundleComponents] = useState<
    Array<{ componentVariantId: string; quantity: number }>
  >([]);

  // Matrix Builder state
  const [skuPrefix, setSkuPrefix] = useState('PRD');
  const [axis1Name, setAxis1Name] = useState('Color');
  const [axis1Values, setAxis1Values] = useState('Black, Navy');
  const [axis2Name, setAxis2Name] = useState('Size');
  const [axis2Values, setAxis2Values] = useState('M, L, XL');
  const [matrixRows, setMatrixRows] = useState<MatrixDraftVariant[]>([]);

  const [submitting, setSubmitting] = useState(false);

  // Add / Edit Variant modal
  const [variantModalProduct, setVariantModalProduct] = useState<ProductRow | null>(null);
  const [editingVariant, setEditingVariant] = useState<ProductVariantRow | null>(null);
  const [vSku, setVSku] = useState('');
  const [vName, setVName] = useState('');
  const [vBarcode, setVBarcode] = useState('');
  const [vRetail, setVRetail] = useState(0);
  const [vCompareAt, setVCompareAt] = useState(0);
  const [vPos, setVPos] = useState(0);
  const [vWholesale, setVWholesale] = useState(0);
  const [vCost, setVCost] = useState(0);
  const [vWeightGrams, setVWeightGrams] = useState(500);
  const [vStockUnit, setVStockUnit] = useState('pcs');
  const [vPurchaseUnit, setVPurchaseUnit] = useState('');
  const [vPurchaseUnitMultiplier, setVPurchaseUnitMultiplier] = useState(1);

  // Quick Stock +/- modal
  const [stockModalTarget, setStockModalTarget] = useState<{
    productName: string;
    variant: ProductVariantRow;
  } | null>(null);
  const [stockAction, setStockAction] = useState<'ADD' | 'SUB' | 'DAMAGE'>('ADD');
  const [stockQty, setStockQty] = useState(10);
  const [stockCostBdt, setStockCostBdt] = useState(0);
  const [stockReason, setStockReason] = useState('Opening / Quick warehouse restock');

  // Bulk CSV Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [rawMatDrawerOpen, setRawMatDrawerOpen] = useState(false);

  // Print barcode label modal
  const [labelTarget, setLabelTarget] = useState<{
    productName: string;
    variant: ProductVariantRow;
  } | null>(null);

  async function load(q?: string) {
    try {
      const list = await apiRequest<ProductRow[]>(
        `/businesses/${businessId}/catalog/products${q ? `?search=${encodeURIComponent(q)}` : ''}`,
      );
      setProducts(list);

      const drafts: Record<string, InlineEditDraft> = {};
      for (const p of list) {
        for (const v of p.variants) {
          drafts[v.id] = {
            retailPriceBdt: poishaToBdt(v.retailPricePoisha),
            compareAtPriceBdt: v.compareAtPricePoisha
              ? poishaToBdt(v.compareAtPricePoisha)
              : 0,
            defaultCostBdt: poishaToBdt(v.defaultCostPoisha),
            weightGrams: v.weightGrams ?? 500,
          };
        }
      }
      setInlineDrafts(drafts);

      if (expandedIds.length === 0 && list.length > 0) {
        setExpandedIds(list.slice(0, 5).map((p) => p.id));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load catalog');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  const nonBundleVariants = useMemo(
    () =>
      products
        .filter((p) => !p.isBundle)
        .flatMap((p) =>
          p.variants.map((v) => ({
            id: v.id,
            label: `${p.name} (${v.sku})`,
          })),
        ),
    [products],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return ['ALL', ...set];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (modeFilter !== 'ALL' && p.sourcingMode !== modeFilter) return false;
      return true;
    });
  }, [products, categoryFilter, modeFilter]);

  const flatRows = useMemo(
    () =>
      filteredProducts.flatMap((p) =>
        p.variants.map((v) => ({ product: p, variant: v })),
      ),
    [filteredProducts],
  );

  const stats = useMemo(() => {
    const allVars = products.flatMap((p) => p.variants);
    return {
      totalProducts: products.length,
      totalVariants: allVars.length,
      lowStockCount: allVars.filter((v) => v.stockSummary.isLowStock).length,
      bundleCount: products.filter((p) => p.isBundle).length,
    };
  }, [products]);

  function openCreateDrawer() {
    setEditingProduct(null);
    setName('');
    setCategory('');
    setCollectionsText('');
    setTagsText('');
    setDescription('');
    setSourcingMode('PURCHASED');
    setItemType('TRADING_GOOD');
    setIsSellableInPos(true);
    setIsSellableOnline(true);
    setAllowNegativeStock(false);
    setLowStockAlertAt(10);
    setImageUrl('');
    setGalleryUrlsText('');
    setIsBundle(false);
    setTrackExpiry(false);
    setCustomShipping(false);
    setShipInside(80);
    setShipSub(100);
    setShipOutside(130);
    setPackageTiers([]);
    setVariantCreationMode('SINGLE');
    setSku('');
    setBarcode('');
    setVariantName('Standard');
    setRetailPriceBdt(1100);
    setCompareAtPriceBdt(0);
    setPosPriceBdt(1050);
    setWholesalePriceBdt(900);
    setDefaultCostBdt(440);
    setWeightGrams(500);
    setStockUnit('pcs');
    setPurchaseUnit('');
    setPurchaseUnitMultiplier(1);
    setBundleComponents([]);
    setMatrixRows([]);
    setDrawerOpen(true);
  }

  function openEditProductDrawer(p: ProductRow) {
    setEditingProduct(p);
    setName(p.name);
    setCategory(p.category || '');
    setCollectionsText((p.collections || []).join(', '));
    setTagsText((p.tags || []).join(', '));
    setDescription(p.description || '');
    setSourcingMode(p.sourcingMode);
    setItemType((p.itemType as ItemTypeKey) || 'TRADING_GOOD');
    setIsSellableInPos(p.isSellableInPos ?? true);
    setIsSellableOnline(p.isSellableOnline ?? true);
    setAllowNegativeStock(p.allowNegativeStock ?? false);
    setLowStockAlertAt(p.lowStockAlertAt);
    setImageUrl(p.imageUrl || '');
    setGalleryUrlsText((p.galleryUrls || []).join(', '));
    setTrackExpiry(p.trackExpiry);
    setIsBundle(p.isBundle);
    setCustomShipping(Boolean(p.deliveryRates?.isCustom));
    setShipInside(p.deliveryRates?.insideDhaka ?? 80);
    setShipSub(p.deliveryRates?.subDhaka ?? 100);
    setShipOutside(p.deliveryRates?.outsideDhaka ?? 130);
    setPackageTiers(Array.isArray(p.packageTiers) ? p.packageTiers : []);
    setDrawerOpen(true);
  }

  function generateVariantMatrix() {
    const a1Name = axis1Name.trim() || 'Option';
    const a1List = axis1Values
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const a2Name = axis2Name.trim();
    const a2List = a2Name
      ? axis2Values
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    if (a1List.length === 0) {
      toast.error('Enter at least one value for Axis 1.');
      return;
    }

    const prefix = slugSegment(skuPrefix || name || 'PRD', 6);
    const generated: MatrixDraftVariant[] = [];

    if (a2List.length > 0 && a2Name) {
      for (const v1 of a1List) {
        for (const v2 of a2List) {
          generated.push({
            sku: `${prefix}-${slugSegment(v1, 4)}-${slugSegment(v2, 4)}`,
            variantName: `${v1} / ${v2}`,
            attributes: { [a1Name.toLowerCase()]: v1, [a2Name.toLowerCase()]: v2 },
            retailPriceBdt: Number(retailPriceBdt),
            ...(compareAtPriceBdt > 0 ? { compareAtPriceBdt: Number(compareAtPriceBdt) } : {}),
            posPriceBdt: Number(posPriceBdt),
            wholesalePriceBdt: Number(wholesalePriceBdt),
            defaultCostBdt: Number(defaultCostBdt),
            weightGrams: Number(weightGrams) || 500,
          });
        }
      }
    } else {
      for (const v1 of a1List) {
        generated.push({
          sku: `${prefix}-${slugSegment(v1, 5)}`,
          variantName: v1,
          attributes: { [a1Name.toLowerCase()]: v1 },
          retailPriceBdt: Number(retailPriceBdt),
          ...(compareAtPriceBdt > 0 ? { compareAtPriceBdt: Number(compareAtPriceBdt) } : {}),
          posPriceBdt: Number(posPriceBdt),
          wholesalePriceBdt: Number(wholesalePriceBdt),
          defaultCostBdt: Number(defaultCostBdt),
          weightGrams: Number(weightGrams) || 500,
        });
      }
    }

    setMatrixRows(generated);
    toast.success(`Generated ${generated.length} variant combinations`);
  }

  function openAddVariantModal(p: ProductRow) {
    setEditingVariant(null);
    setVariantModalProduct(p);
    setVSku('');
    setVName('');
    setVBarcode('');
    setVRetail(1000);
    setVCompareAt(0);
    setVPos(950);
    setVWholesale(800);
    setVCost(400);
    setVWeightGrams(500);
    setVStockUnit('pcs');
    setVPurchaseUnit('');
    setVPurchaseUnitMultiplier(1);
  }

  function openEditVariantModal(p: ProductRow, v: ProductVariantRow) {
    setVariantModalProduct(p);
    setEditingVariant(v);
    setVSku(v.sku);
    setVName(v.variantName);
    setVBarcode(v.barcode || '');
    setVRetail(poishaToBdt(v.retailPricePoisha));
    setVCompareAt(v.compareAtPricePoisha ? poishaToBdt(v.compareAtPricePoisha) : 0);
    setVPos(poishaToBdt(v.posPricePoisha));
    setVWholesale(poishaToBdt(v.wholesalePricePoisha || v.retailPricePoisha));
    setVCost(poishaToBdt(v.defaultCostPoisha));
    setVWeightGrams(v.weightGrams ?? 500);
    setVStockUnit(v.stockUnit || 'pcs');
    setVPurchaseUnit(v.purchaseUnit || '');
    setVPurchaseUnitMultiplier(v.purchaseUnitMultiplier ?? 1);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const collections = collectionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const galleryUrls = galleryUrlsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const deliveryRates = customShipping
      ? {
          isCustom: true,
          insideDhaka: Number(shipInside),
          subDhaka: Number(shipSub),
          outsideDhaka: Number(shipOutside),
        }
      : { isCustom: false };

    try {
      if (editingProduct) {
        await apiRequest(
          `/businesses/${businessId}/catalog/products/${editingProduct.id}`,
          {
            method: 'PATCH',
            body: {
              name,
              category: category || undefined,
              collections,
              tags,
              description: description || undefined,
              sourcingMode,
              itemType,
              inventoryAccountCode:
                ITEM_TYPE_DEFAULTS[itemType]?.inventoryAccountCode || '1220',
              trackInventory: ITEM_TYPE_DEFAULTS[itemType]?.trackInventory ?? true,
              isSellableInPos,
              isSellableOnline,
              allowNegativeStock,
              lowStockAlertAt: Number(lowStockAlertAt),
              imageUrl: imageUrl || undefined,
              galleryUrls,
              deliveryRates,
              packageTiers,
              trackExpiry,
            },
          },
        );
        toast.success(`Updated "${name}"`);
      } else {
        const variantsPayload =
          !isBundle && variantCreationMode === 'MATRIX'
            ? matrixRows
            : [
                {
                  sku,
                  barcode: barcode || undefined,
                  variantName,
                  retailPriceBdt: Number(retailPriceBdt),
                  ...(compareAtPriceBdt > 0
                    ? { compareAtPriceBdt: Number(compareAtPriceBdt) }
                    : {}),
                  posPriceBdt: Number(posPriceBdt),
                  wholesalePriceBdt: Number(wholesalePriceBdt),
                  defaultCostBdt: Number(defaultCostBdt),
                  weightGrams: Number(weightGrams) || 500,
                  stockUnit: stockUnit || 'pcs',
                  ...(purchaseUnit.trim() ? { purchaseUnit: purchaseUnit.trim() } : {}),
                  purchaseUnitMultiplier: Number(purchaseUnitMultiplier) || 1,
                  ...(isBundle && bundleComponents.length > 0
                    ? {
                        bundleComponents: bundleComponents.filter(
                          (c) => c.componentVariantId && c.quantity > 0,
                        ),
                      }
                    : {}),
                },
              ];

        if (variantsPayload.length === 0) {
          toast.error('Generate at least one variant in the matrix before saving.');
          setSubmitting(false);
          return;
        }

        await apiRequest(`/businesses/${businessId}/catalog/products`, {
          method: 'POST',
          body: {
            name,
            category: category || undefined,
            collections,
            tags,
            description: description || undefined,
            sourcingMode,
            itemType,
            inventoryAccountCode:
              ITEM_TYPE_DEFAULTS[itemType]?.inventoryAccountCode || '1220',
            trackInventory: ITEM_TYPE_DEFAULTS[itemType]?.trackInventory ?? true,
            isSellableInPos,
            isSellableOnline,
            isPurchasable: ITEM_TYPE_DEFAULTS[itemType]?.isPurchasable ?? true,
            isConsumableInBom: ITEM_TYPE_DEFAULTS[itemType]?.isConsumableInBom ?? false,
            allowNegativeStock,
            isBundle,
            trackExpiry,
            lowStockAlertAt: Number(lowStockAlertAt),
            imageUrl: imageUrl || undefined,
            galleryUrls,
            deliveryRates,
            packageTiers,
            variants: variantsPayload,
          },
        });
        toast.success(
          `Created "${name}" with ${variantsPayload.length} SKU variant(s)`,
        );
      }
      setDrawerOpen(false);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!variantModalProduct) return;
    setSubmitting(true);
    try {
      const common = {
        variantName: vName || 'Variant',
        barcode: vBarcode || undefined,
        retailPriceBdt: Number(vRetail),
        ...(vCompareAt > 0 ? { compareAtPriceBdt: Number(vCompareAt) } : {}),
        posPriceBdt: Number(vPos),
        wholesalePriceBdt: Number(vWholesale),
        defaultCostBdt: Number(vCost),
        weightGrams: Number(vWeightGrams) || 500,
        stockUnit: vStockUnit || 'pcs',
        purchaseUnit: vPurchaseUnit.trim() || undefined,
        purchaseUnitMultiplier: Number(vPurchaseUnitMultiplier) || 1,
      };
      if (editingVariant) {
        await apiRequest(
          `/businesses/${businessId}/catalog/variants/${editingVariant.id}`,
          {
            method: 'PATCH',
            body: common,
          },
        );
        toast.success(`Updated variant ${editingVariant.sku}`);
      } else {
        await apiRequest(
          `/businesses/${businessId}/catalog/products/${variantModalProduct.id}/variants`,
          {
            method: 'POST',
            body: { sku: vSku, ...common },
          },
        );
        toast.success(`Added variant ${vSku.toUpperCase()}`);
      }
      setVariantModalProduct(null);
      setEditingVariant(null);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Variant save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInlineQuickSave(v: ProductVariantRow) {
    const draft = inlineDrafts[v.id];
    if (!draft) return;
    setSavingVariantId(v.id);
    try {
      await apiRequest(`/businesses/${businessId}/catalog/variants/${v.id}`, {
        method: 'PATCH',
        body: {
          retailPriceBdt: Number(draft.retailPriceBdt),
          compareAtPriceBdt: Number(draft.compareAtPriceBdt),
          defaultCostBdt: Number(draft.defaultCostBdt),
          weightGrams: Number(draft.weightGrams),
        },
      });
      toast.success(`Saved ${v.sku}`);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Quick save failed');
    } finally {
      setSavingVariantId(null);
    }
  }

  async function handleQuickStockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!stockModalTarget) return;
    try {
      if (stockAction === 'ADD') {
        await apiRequest(`/businesses/${businessId}/inventory/receive`, {
          method: 'POST',
          body: {
            variantId: stockModalTarget.variant.id,
            quantity: Number(stockQty),
            unitCostBdt: Number(stockCostBdt),
            sourceType: 'OPENING',
            creditAccountCode: '3000',
            note: stockReason,
          },
        });
      } else {
        await apiRequest(`/businesses/${businessId}/inventory/adjust`, {
          method: 'POST',
          body: {
            variantId: stockModalTarget.variant.id,
            action: stockAction === 'DAMAGE' ? 'DAMAGE_EXPIRY' : 'ADJUSTMENT_SUB',
            quantity: Number(stockQty),
            reason: stockReason || 'Manual catalog stock adjustment',
          },
        });
      }
      toast.success(`Stock updated for ${stockModalTarget.variant.sku}`);
      setStockModalTarget(null);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Stock adjustment failed');
    }
  }

  async function handleBulkPriceUpdate() {
    if (selectedVariantIds.length === 0) return;
    setBulkSaving(true);
    try {
      const updates = selectedVariantIds.map((id) => {
        const match = flatRows.find((r) => r.variant.id === id)?.variant;
        const curRetail = match ? poishaToBdt(match.retailPricePoisha) : 0;
        const nextRetail =
          bulkPriceMode === 'SET_RETAIL'
            ? Math.max(0, Number(bulkPriceValue))
            : Math.max(0, Math.round(curRetail * (1 + Number(bulkPriceValue) / 100)));
        return { variantId: id, retailPriceBdt: nextRetail };
      });
      const res = await apiRequest<{ updatedCount: number }>(
        `/businesses/${businessId}/catalog/variants/bulk`,
        { method: 'PATCH', body: { updates } },
      );
      toast.success(`Updated pricing for ${res.updatedCount} SKU(s)`);
      setSelectedVariantIds([]);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk price update failed');
    } finally {
      setBulkSaving(false);
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!importCsvText.trim()) return;
    setImporting(true);
    try {
      const res = await apiRequest<{
        createdProducts: number;
        createdVariants: number;
        openingStockUnits: number;
        skippedSkus: string[];
      }>(`/businesses/${businessId}/catalog/import`, {
        method: 'POST',
        body: { csvText: importCsvText },
      });
      toast.success(
        `Imported ${res.createdProducts} product(s), ${res.createdVariants} variant(s), ${res.openingStockUnits} opening stock units${
          res.skippedSkus.length ? ` (${res.skippedSkus.length} duplicate SKUs skipped)` : ''
        }`,
      );
      setImportOpen(false);
      setImportCsvText('');
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CSV import failed');
    } finally {
      setImporting(false);
    }
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Master Product Catalog & Variant Engine"
          subtitle="Grouped product variants, multi-axis Color×Size matrix, custom 3-zone shipping, inline pricing & bulk CSV import"
          actions={
            <>
              <Tabs
                value={viewMode}
                onValueChange={(v) => setViewMode(v as 'GROUPED' | 'FLAT')}
              >
                <TabsList>
                  <TabsTrigger value="GROUPED">
                    <Layers className="h-4 w-4" /> Grouped Products
                  </TabsTrigger>
                  <TabsTrigger value="FLAT">
                    <Grid3X3 className="h-4 w-4" /> Flat SKUs
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                type="button"
                variant="outline"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'catalog-skus.csv',
                    [
                      'Product',
                      'Variant',
                      'SKU',
                      'Barcode',
                      'Mode',
                      'Online (BDT)',
                      'MRP (BDT)',
                      'POS (BDT)',
                      'Est Cost (BDT)',
                      'Weight (g)',
                      'Available',
                    ],
                    flatRows.map(({ product: p, variant: v }) => [
                      p.name,
                      v.variantName,
                      v.sku,
                      v.barcode || '',
                      p.sourcingMode,
                      poishaToBdt(v.retailPricePoisha),
                      v.compareAtPricePoisha ? poishaToBdt(v.compareAtPricePoisha) : '',
                      poishaToBdt(v.posPricePoisha),
                      poishaToBdt(v.defaultCostPoisha),
                      v.weightGrams ?? '',
                      v.stockSummary.quantityAvailable,
                    ]),
                  )
                }
              >
                <Download className="h-4 w-4" /> Export CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRawMatDrawerOpen(true)}
              >
                <Layers className="h-4 w-4" /> Add Raw Material / Sheet
              </Button>
              <Button type="button" variant="brand" onClick={openCreateDrawer}>
                <PlusCircle className="h-4 w-4" /> Add Product / Matrix
              </Button>
            </>
          }
        />

        {/* KPI Strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Total Products" value={stats.totalProducts} icon={Boxes} />
          <KpiCard
            label="Active SKU Variants"
            value={stats.totalVariants}
            icon={Barcode}
            tone="indigo"
          />
          <KpiCard
            label="Combo Bundles"
            value={stats.bundleCount}
            icon={Layers}
            tone="teal"
          />
          <KpiCard
            label="Low-Stock Alerts"
            value={stats.lowStockCount}
            icon={AlertTriangle}
            tone={stats.lowStockCount > 0 ? 'rose' : 'default'}
          />
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                load(e.target.value);
              }}
              placeholder="Search SKU, barcode, or product name..."
              className="pl-9"
            />
          </div>
          <AppSelect
            value={categoryFilter}
            onValueChange={setCategoryFilter}
            options={categories.map((c) => ({
              value: c,
              label: c === 'ALL' ? 'All Categories' : c,
            }))}
            triggerClassName="w-48"
          />
          <AppSelect
            value={modeFilter}
            onValueChange={setModeFilter}
            options={[
              { value: 'ALL', label: 'All Modes' },
              { value: 'PURCHASED', label: 'Purchased' },
              { value: 'MANUFACTURED', label: 'Manufactured (BOM)' },
              { value: 'MAKE_TO_ORDER', label: 'Custom MTO' },
              { value: 'HYBRID', label: 'Hybrid' },
              { value: 'SERVICE', label: 'Service' },
            ]}
            triggerClassName="w-52"
          />
        </div>

        {/* Bulk Price Update Bar (Flat View) */}
        {viewMode === 'FLAT' && selectedVariantIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-400 bg-teal-950 px-4 py-3 text-sm text-white shadow-md">
            <span className="font-bold">
              {selectedVariantIds.length} SKU(s) selected for bulk pricing
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                value={bulkPriceMode}
                onValueChange={(v) => setBulkPriceMode(v as 'SET_RETAIL' | 'PCT_RETAIL')}
                options={[
                  { value: 'SET_RETAIL', label: 'Set Online Price (৳)' },
                  { value: 'PCT_RETAIL', label: 'Adjust Online (%)' },
                ]}
                triggerClassName="w-48 bg-slate-900 text-white border-slate-700"
              />
              <Input
                type="number"
                value={bulkPriceValue}
                onChange={(e) => setBulkPriceValue(Number(e.target.value))}
                placeholder={bulkPriceMode === 'SET_RETAIL' ? '৳ Amount' : '% e.g. 10 or -10'}
                className="w-32 bg-slate-900 font-mono text-white"
              />
              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={bulkSaving}
                onClick={handleBulkPriceUpdate}
              >
                {bulkSaving ? 'Applying...' : 'Apply Bulk Update'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedVariantIds([])}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                Clear
              </Button>
            </div>
          </div>
        )}

        {/* VIEW 1: GROUPED BY PRODUCT + INLINE QUICK EDIT */}
        {viewMode === 'GROUPED' ? (
          <div className="space-y-3">
            {filteredProducts.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6">
                <EmptyState
                  icon={Boxes}
                  title="No products found"
                  description="Create a product with our Color×Size variant matrix or import an existing catalog CSV."
                  action={
                    <Button type="button" variant="brand" onClick={openCreateDrawer}>
                      Add First Product
                    </Button>
                  }
                />
              </div>
            ) : (
              filteredProducts.map((p) => {
                const isExpanded = expandedIds.includes(p.id);
                const totalAvail = p.variants.reduce(
                  (s, v) => s + v.stockSummary.quantityAvailable,
                  0,
                );
                const prices = p.variants.map((v) => poishaToBdt(v.retailPricePoisha));
                const minP = prices.length ? Math.min(...prices) : 0;
                const maxP = prices.length ? Math.max(...prices) : 0;
                const anyLow = p.variants.some((v) => v.stockSummary.isLowStock);

                return (
                  <div
                    key={p.id}
                    className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => toggleExpand(p.id)}
                          aria-label="Toggle variants"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </Button>
                        {p.imageUrl && (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-11 w-11 rounded-lg border border-border object-cover"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="cursor-pointer font-bold text-foreground hover:underline"
                              onClick={() => toggleExpand(p.id)}
                            >
                              {p.name}
                            </span>
                            <Badge variant="secondary">
                              {p.variants.length} Variant(s)
                            </Badge>
                            <StatusBadge status={p.sourcingMode} />
                            {p.itemType && (
                              <Badge
                                variant={
                                  p.itemType === 'RAW_MATERIAL' ||
                                  p.itemType === 'PACKAGING_MATERIAL' ||
                                  p.itemType === 'CONSUMABLE' ||
                                  p.itemType === 'SPARE_PART'
                                    ? 'warning'
                                    : 'info'
                                }
                              >
                                {ITEM_TYPE_DEFAULTS[p.itemType]?.label || p.itemType}
                              </Badge>
                            )}
                            {p.isSellableInPos === false && (
                              <Badge variant="outline">Hidden from POS</Badge>
                            )}
                            {p.isBundle && <Badge variant="outline">COMBO</Badge>}
                            {p.deliveryRates?.isCustom && (
                              <Badge variant="outline">
                                <Truck className="h-3.5 w-3.5" /> Custom Shipping
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {p.category || 'Uncategorized'}
                            {p.collections && p.collections.length > 0
                              ? ` · Collections: ${p.collections.join(', ')}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right font-mono">
                          <p className="font-bold text-foreground">
                            {minP === maxP
                              ? `৳${minP.toLocaleString('en-IN')}`
                              : `৳${minP.toLocaleString('en-IN')} – ৳${maxP.toLocaleString('en-IN')}`}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Total Stock:{' '}
                            <strong
                              className={
                                anyLow ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'
                              }
                            >
                              {totalAvail}
                            </strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openAddVariantModal(p)}
                          >
                            + Variant
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEditProductDrawer(p)}
                          >
                            <Edit3 className="h-4 w-4" /> Edit Product
                          </Button>
                        </div>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="overflow-x-auto border-t border-border bg-muted/25">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-border text-sm uppercase text-muted-foreground">
                            <tr>
                              <th className="px-4 py-2.5 font-semibold">SKU &amp; Variant</th>
                              <th className="px-3 py-2.5 font-semibold">Online (৳)</th>
                              <th className="px-3 py-2.5 font-semibold">MRP (৳)</th>
                              <th className="px-3 py-2.5 font-semibold">Cost (৳)</th>
                              <th className="px-3 py-2.5 font-semibold">Weight (g)</th>
                              <th className="px-3 py-2.5 text-right font-semibold">Available</th>
                              <th className="px-4 py-2.5 text-right font-semibold">Quick Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {p.variants.map((v) => {
                              const draft = inlineDrafts[v.id] || {
                                retailPriceBdt: poishaToBdt(v.retailPricePoisha),
                                compareAtPriceBdt: v.compareAtPricePoisha
                                  ? poishaToBdt(v.compareAtPricePoisha)
                                  : 0,
                                defaultCostBdt: poishaToBdt(v.defaultCostPoisha),
                                weightGrams: v.weightGrams ?? 500,
                              };
                              return (
                                <tr key={v.id} className="hover:bg-muted/35">
                                  <td className="px-4 py-2.5">
                                    <p className="font-mono font-bold text-foreground">
                                      {v.sku}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                      {v.variantName}
                                      {v.barcode ? ` · BC: ${v.barcode}` : ''}
                                    </p>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <Input
                                      type="number"
                                      min={0}
                                      value={draft.retailPriceBdt}
                                      onChange={(e) =>
                                        setInlineDrafts((prev) => ({
                                          ...prev,
                                          [v.id]: {
                                            ...draft,
                                            retailPriceBdt: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="h-9 w-28 font-mono"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <Input
                                      type="number"
                                      min={0}
                                      value={draft.compareAtPriceBdt}
                                      onChange={(e) =>
                                        setInlineDrafts((prev) => ({
                                          ...prev,
                                          [v.id]: {
                                            ...draft,
                                            compareAtPriceBdt: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="h-9 w-28 font-mono"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <Input
                                      type="number"
                                      min={0}
                                      value={draft.defaultCostBdt}
                                      onChange={(e) =>
                                        setInlineDrafts((prev) => ({
                                          ...prev,
                                          [v.id]: {
                                            ...draft,
                                            defaultCostBdt: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="h-9 w-24 font-mono"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <Input
                                      type="number"
                                      min={0}
                                      value={draft.weightGrams}
                                      onChange={(e) =>
                                        setInlineDrafts((prev) => ({
                                          ...prev,
                                          [v.id]: {
                                            ...draft,
                                            weightGrams: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="h-9 w-24 font-mono"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5 text-right">
                                    <Badge
                                      variant={
                                        v.stockSummary.isLowStock
                                          ? 'destructive'
                                          : 'success'
                                      }
                                      className="font-mono font-bold"
                                    >
                                      {formatStockQty(
                                        v.stockSummary.quantityAvailable,
                                        v.stockUnit || 'pcs',
                                        v.quantityScale || 1,
                                        v.purchaseUnit,
                                        v.purchaseUnitMultiplier || 1,
                                      )}
                                    </Badge>
                                  </td>
                                  <td className="px-4 py-2.5 text-right">
                                    <div className="flex justify-end gap-1.5">
                                      <Button
                                        type="button"
                                        variant="brand"
                                        size="sm"
                                        disabled={savingVariantId === v.id}
                                        onClick={() => handleInlineQuickSave(v)}
                                        title="Save inline edits"
                                      >
                                        <Save className="h-3.5 w-3.5" />
                                        Save
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setStockModalTarget({
                                            productName: p.name,
                                            variant: v,
                                          });
                                          setStockAction('ADD');
                                          setStockQty(10);
                                          setStockCostBdt(poishaToBdt(v.defaultCostPoisha));
                                          setStockReason('Opening / Quick warehouse restock');
                                        }}
                                        title="Adjust or receive stock"
                                      >
                                        <PackagePlus className="h-4 w-4" /> Stock
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => openEditVariantModal(p, v)}
                                      >
                                        More
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-sm"
                                        onClick={() =>
                                          setLabelTarget({ productName: p.name, variant: v })
                                        }
                                        title="Print Barcode Label"
                                      >
                                        <Printer className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* VIEW 2: FLAT SKU MATRIX */
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-3">
                    <Checkbox
                      checked={
                        flatRows.length > 0 &&
                        selectedVariantIds.length === flatRows.length
                      }
                      onCheckedChange={() =>
                        setSelectedVariantIds(
                          selectedVariantIds.length === flatRows.length
                            ? []
                            : flatRows.map((r) => r.variant.id),
                        )
                      }
                    />
                  </th>
                  <th className="px-4 py-3 font-semibold">Product / Variant</th>
                  <th className="px-4 py-3 font-semibold">SKU &amp; Barcode</th>
                  <th className="px-4 py-3 font-semibold">Mode</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Online / MRP / Cost
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">Available</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {flatRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6">
                      <EmptyState
                        icon={Boxes}
                        title="No catalog items found"
                        description="Add a product or import a catalog CSV."
                      />
                    </td>
                  </tr>
                ) : (
                  flatRows.map(({ product: p, variant: v }) => (
                    <tr key={v.id} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-3.5">
                        <Checkbox
                          checked={selectedVariantIds.includes(v.id)}
                          onCheckedChange={() =>
                            setSelectedVariantIds((prev) =>
                              prev.includes(v.id)
                                ? prev.filter((x) => x !== v.id)
                                : [...prev, v.id],
                            )
                          }
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          {p.imageUrl && (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="h-10 w-10 rounded-lg border border-border object-cover"
                            />
                          )}
                          <div>
                            <p className="font-bold text-foreground">{p.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {v.variantName}
                              {p.category ? ` · ${p.category}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono">
                        <p className="font-bold text-foreground">{v.sku}</p>
                        {v.barcode && (
                          <p className="text-sm text-muted-foreground">BC: {v.barcode}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={p.sourcingMode} />
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        <p className="font-bold text-foreground">
                          {formatBdt(v.retailPricePoisha)}
                          {v.compareAtPricePoisha ? (
                            <span className="ml-1.5 text-sm font-normal line-through text-muted-foreground">
                              {formatBdt(v.compareAtPricePoisha)}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Cost: {formatBdt(v.defaultCostPoisha)}
                          {v.weightGrams ? ` · ${v.weightGrams}g` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <Badge
                          variant={v.stockSummary.isLowStock ? 'destructive' : 'success'}
                          className="font-mono font-bold"
                        >
                          {v.stockSummary.quantityAvailable}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEditVariantModal(p, v)}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openAddVariantModal(p)}
                          >
                            +Var
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            onClick={() =>
                              setLabelTarget({ productName: p.name, variant: v })
                            }
                          >
                            <Printer className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Product & Multi-Axis Variant Matrix SlideOver */}
      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={
          editingProduct
            ? `Edit ${editingProduct.name}`
            : 'Add Product, Multi-Axis Matrix or Bundle'
        }
        subtitle="Generate Color×Size apparel matrices, weight tiers, or agro landing-page package offers in one step"
        width="2xl"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4 text-sm">
          {!editingProduct && (
            <div className="space-y-1.5">
              <Label className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Quick Pick — What kind of item is this?
              </Label>
              <div className="grid gap-2 sm:grid-cols-3">
                <Button
                  type="button"
                  variant={
                    itemType === 'FINISHED_GOOD' || itemType === 'TRADING_GOOD'
                      ? 'brand'
                      : 'outline'
                  }
                  onClick={() => {
                    setItemType('FINISHED_GOOD');
                    setSourcingMode('PURCHASED');
                    setIsSellableInPos(true);
                    setIsSellableOnline(true);
                  }}
                  className="h-auto flex-col items-start gap-0.5 py-2.5 text-left"
                >
                  <span className="text-xs font-bold">Product I Sell</span>
                  <span className="text-[11px] font-normal opacity-80">
                    Shows in Online &amp; POS
                  </span>
                </Button>
                <Button
                  type="button"
                  variant={itemType === 'RAW_MATERIAL' ? 'brand' : 'outline'}
                  onClick={() => {
                    setItemType('RAW_MATERIAL');
                    setSourcingMode('PURCHASED');
                    setIsSellableInPos(false);
                    setIsSellableOnline(false);
                  }}
                  className="h-auto flex-col items-start gap-0.5 py-2.5 text-left"
                >
                  <span className="text-xs font-bold">Raw Material / Sheet</span>
                  <span className="text-[11px] font-normal opacity-80">
                    MS Sheet, Pipe, Rod (Factory)
                  </span>
                </Button>
                <Button
                  type="button"
                  variant={
                    itemType === 'PACKAGING_MATERIAL' || itemType === 'CONSUMABLE'
                      ? 'brand'
                      : 'outline'
                  }
                  onClick={() => {
                    setItemType('PACKAGING_MATERIAL');
                    setSourcingMode('PURCHASED');
                    setIsSellableInPos(false);
                    setIsSellableOnline(false);
                  }}
                  className="h-auto flex-col items-start gap-0.5 py-2.5 text-left"
                >
                  <span className="text-xs font-bold">Packaging / Gas</span>
                  <span className="text-[11px] font-normal opacity-80">
                    Bags, Rope, Laser Gas
                  </span>
                </Button>
              </div>
            </div>
          )}

          <div>
            <Label className="mb-1.5 block">Product Name *</Label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Premium Oxford Shirt / Smart Nirani Weeder"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Category</Label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Agro Tools / formal-shirt / food"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Sourcing Mode</Label>
              <AppSelect
                value={sourcingMode}
                onValueChange={setSourcingMode}
                options={[
                  { value: 'PURCHASED', label: 'Purchased' },
                  { value: 'MANUFACTURED', label: 'Manufactured (BOM)' },
                  { value: 'HYBRID', label: 'Hybrid' },
                  { value: 'MAKE_TO_ORDER', label: 'Custom MTO' },
                  { value: 'SERVICE', label: 'Service (No Stock)' },
                ]}
              />
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block">ERP Item Type &amp; GL Account</Label>
                <AppSelect
                  value={itemType}
                  onValueChange={(val) => {
                    const nextType = val as ItemTypeKey;
                    setItemType(nextType);
                    const def = ITEM_TYPE_DEFAULTS[nextType];
                    if (def) {
                      setIsSellableInPos(def.isSellableInPos);
                      setIsSellableOnline(def.isSellableOnline);
                    }
                  }}
                  options={[
                    { value: 'FINISHED_GOOD', label: 'Finished Good (1220)' },
                    { value: 'TRADING_GOOD', label: 'Trading / Resale Good (1220)' },
                    { value: 'RAW_MATERIAL', label: 'Raw Material (1200)' },
                    { value: 'PACKAGING_MATERIAL', label: 'Packaging Material (1230)' },
                    { value: 'CONSUMABLE', label: 'Factory Consumable / Gas (1250)' },
                    { value: 'SPARE_PART', label: 'Machine Spare Part (1260)' },
                    { value: 'SERVICE', label: 'Service / Non-Stock' },
                  ]}
                />
              </div>
              <div className="flex flex-col justify-center text-xs text-muted-foreground">
                <span>
                  GL Asset Account:{' '}
                  <strong className="font-mono text-foreground">
                    {ITEM_TYPE_DEFAULTS[itemType]?.inventoryAccountCode || '1220'}
                  </strong>
                </span>
                <span>Controls stock valuation account, POS visibility &amp; storefront sync.</span>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <span className="text-xs font-semibold text-foreground">Sell in POS</span>
                <Switch checked={isSellableInPos} onCheckedChange={setIsSellableInPos} />
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <span className="text-xs font-semibold text-foreground">Sell Online</span>
                <Switch checked={isSellableOnline} onCheckedChange={setIsSellableOnline} />
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <span className="text-xs font-semibold text-foreground">Allow Negative Stock</span>
                <Switch checked={allowNegativeStock} onCheckedChange={setAllowNegativeStock} />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Collections (comma-separated)</Label>
              <Input
                value={collectionsText}
                onChange={(e) => setCollectionsText(e.target.value)}
                placeholder="Eid Collection, New Arrivals"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Tags (comma-separated)</Label>
              <Input
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="cotton, slim-fit, bestseller"
              />
            </div>
          </div>

          <div>
            <Label className="mb-1.5 block">Description (Optional)</Label>
            <Textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short product description synced to connected storefronts..."
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block">Low Stock Alert Threshold</Label>
              <Input
                type="number"
                min={0}
                value={lowStockAlertAt}
                onChange={(e) => setLowStockAlertAt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Primary Image URL</Label>
              <Input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Gallery URLs (comma-separated)</Label>
              <Input
                value={galleryUrlsText}
                onChange={(e) => setGalleryUrlsText(e.target.value)}
                placeholder="https://..., https://..."
              />
            </div>
          </div>

          {/* Per-Product 3-Zone Delivery Overrides */}
          <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-bold text-foreground">
                  Custom 3-Zone Delivery Rates (Override Business Default)
                </p>
                <p className="text-sm text-muted-foreground">
                  Heavy agro tools or free-shipping promos can override zone delivery charges
                </p>
              </div>
              <Switch checked={customShipping} onCheckedChange={setCustomShipping} />
            </div>
            {customShipping && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label className="mb-1 block">Inside Dhaka (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={shipInside}
                    onChange={(e) => setShipInside(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Sub-Dhaka (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={shipSub}
                    onChange={(e) => setShipSub(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Outside Dhaka (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={shipOutside}
                    onChange={(e) => setShipOutside(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Landing-Page Package Tiers */}
          <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">
                Landing-Page Package / Quantity Offers (Optional)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPackageTiers((prev) => [
                    ...prev,
                    {
                      id: `pkg-${prev.length + 1}`,
                      label: `${prev.length + 2} Pc Saver Pack`,
                      quantity: prev.length + 2,
                      priceBdt: Number(retailPriceBdt) * (prev.length + 2),
                      freeShipping: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Tier
              </Button>
            </div>
            {packageTiers.map((tier, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <Input
                  value={tier.label}
                  onChange={(e) =>
                    setPackageTiers((prev) =>
                      prev.map((t, i) => (i === idx ? { ...t, label: e.target.value } : t)),
                    )
                  }
                  placeholder="Label"
                  className="col-span-5"
                />
                <Input
                  type="number"
                  min={1}
                  value={tier.quantity}
                  onChange={(e) =>
                    setPackageTiers((prev) =>
                      prev.map((t, i) =>
                        i === idx ? { ...t, quantity: Number(e.target.value) } : t,
                      ),
                    )
                  }
                  className="col-span-2 font-mono"
                />
                <Input
                  type="number"
                  min={0}
                  value={tier.priceBdt}
                  onChange={(e) =>
                    setPackageTiers((prev) =>
                      prev.map((t, i) =>
                        i === idx ? { ...t, priceBdt: Number(e.target.value) } : t,
                      ),
                    )
                  }
                  className="col-span-3 font-mono"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() =>
                    setPackageTiers((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="col-span-2 text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            {!editingProduct && (
              <label className="flex cursor-pointer items-center gap-2.5 font-semibold text-foreground">
                <Checkbox
                  checked={isBundle}
                  onCheckedChange={(checked) => {
                    const next = checked === true;
                    setIsBundle(next);
                    if (next && bundleComponents.length === 0) {
                      setBundleComponents([
                        { componentVariantId: nonBundleVariants[0]?.id || '', quantity: 1 },
                      ]);
                    }
                  }}
                />
                Virtual Bundle / Combo
              </label>
            )}
            <label className="flex cursor-pointer items-center gap-2.5 font-semibold text-foreground">
              <Checkbox
                checked={trackExpiry}
                onCheckedChange={(checked) => setTrackExpiry(checked === true)}
              />
              Track FEFO Expiry
            </label>
          </div>

          {/* Initial Variants Section (Single SKU vs Multi-Axis Matrix) */}
          {!editingProduct && !isBundle && (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-foreground">Product Variants &amp; Pricing</span>
                <Tabs
                  value={variantCreationMode}
                  onValueChange={(v) => setVariantCreationMode(v as 'SINGLE' | 'MATRIX')}
                >
                  <TabsList>
                    <TabsTrigger value="SINGLE">Single SKU</TabsTrigger>
                    <TabsTrigger value="MATRIX">
                      <Sparkles className="h-4 w-4" /> Multi-Axis Matrix
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>

              {variantCreationMode === 'SINGLE' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="mb-1.5 block">Initial SKU *</Label>
                      <Input
                        required
                        value={sku}
                        onChange={(e) => setSku(e.target.value.toUpperCase())}
                        placeholder="KHM-NIR-01"
                        className="font-mono uppercase"
                      />
                    </div>
                    <div>
                      <Label className="mb-1.5 block">Variant Label</Label>
                      <Input
                        value={variantName}
                        onChange={(e) => setVariantName(e.target.value)}
                        placeholder="Standard / M-Blue"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6">
                    <div>
                      <Label className="mb-1 block">Online (৳)*</Label>
                      <Input
                        type="number"
                        min={0}
                        required
                        value={retailPriceBdt}
                        onChange={(e) => setRetailPriceBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">MRP (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={compareAtPriceBdt}
                        onChange={(e) => setCompareAtPriceBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">POS (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={posPriceBdt}
                        onChange={(e) => setPosPriceBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">B2B (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={wholesalePriceBdt}
                        onChange={(e) => setWholesalePriceBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Cost (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={defaultCostBdt}
                        onChange={(e) => setDefaultCostBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Weight (g)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={weightGrams}
                        onChange={(e) => setWeightGrams(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Barcode (Optional)</Label>
                    <Input
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <Label className="mb-1 block">Stock Unit</Label>
                      <AppSelect
                        value={stockUnit}
                        onValueChange={setStockUnit}
                        options={[
                          { value: 'pcs', label: 'pcs (Units)' },
                          { value: 'sqft', label: 'sqft (Sheets / Panels)' },
                          { value: 'kg', label: 'kg (Weight)' },
                          { value: 'ft', label: 'ft (Length / Pipe)' },
                          { value: 'ltr', label: 'ltr (Liquid)' },
                        ]}
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Purchase Pack Unit</Label>
                      <Input
                        value={purchaseUnit}
                        onChange={(e) => setPurchaseUnit(e.target.value)}
                        placeholder="e.g. sheet, coil"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Base Units / Pack</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min={1}
                        value={purchaseUnitMultiplier}
                        onChange={(e) => setPurchaseUnitMultiplier(Number(e.target.value))}
                        placeholder="e.g. 32"
                        className="font-mono"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-900 dark:bg-teal-950/25">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAxis1Name('Color');
                        setAxis1Values('Black, White, Navy');
                        setAxis2Name('Size');
                        setAxis2Values('M, L, XL, XXL');
                      }}
                    >
                      Apparel (Color × Size)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAxis1Name('Weight');
                        setAxis1Values('250g, 500g, 1kg');
                        setAxis2Name('');
                        setAxis2Values('');
                      }}
                    >
                      Food (Weight Tiers)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAxis1Name('Package');
                        setAxis1Values('1 Pc Standard, 2 Pc Combo, 3 Pc Saver');
                        setAxis2Name('');
                        setAxis2Values('');
                      }}
                    >
                      Agro (Package Tiers)
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <Label className="mb-1 block">SKU Prefix *</Label>
                      <Input
                        value={skuPrefix}
                        onChange={(e) => setSkuPrefix(e.target.value.toUpperCase())}
                        placeholder="AXV-SHIRT"
                        className="font-mono uppercase"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Default Online (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={retailPriceBdt}
                        onChange={(e) => setRetailPriceBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                    <div>
                      <Label className="mb-1 block">Default Cost (৳)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={defaultCostBdt}
                        onChange={(e) => setDefaultCostBdt(Number(e.target.value))}
                        className="font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1 block">Axis 1 Name &amp; Values (comma-separated)</Label>
                      <div className="flex gap-2">
                        <Input
                          value={axis1Name}
                          onChange={(e) => setAxis1Name(e.target.value)}
                          placeholder="Color"
                          className="w-28"
                        />
                        <Input
                          value={axis1Values}
                          onChange={(e) => setAxis1Values(e.target.value)}
                          placeholder="Black, Navy"
                          className="flex-1"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="mb-1 block">Axis 2 Name &amp; Values (optional)</Label>
                      <div className="flex gap-2">
                        <Input
                          value={axis2Name}
                          onChange={(e) => setAxis2Name(e.target.value)}
                          placeholder="Size"
                          className="w-28"
                        />
                        <Input
                          value={axis2Values}
                          onChange={(e) => setAxis2Values(e.target.value)}
                          placeholder="M, L, XL"
                          className="flex-1"
                        />
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={generateVariantMatrix}
                  >
                    <Sparkles className="h-4 w-4" /> Generate Variant Matrix
                  </Button>

                  {matrixRows.length > 0 && (
                    <div className="max-h-64 overflow-y-auto rounded-lg border border-border bg-card">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
                          <tr>
                            <th className="px-2.5 py-2">Variant</th>
                            <th className="px-2.5 py-2">SKU</th>
                            <th className="px-2.5 py-2">Online ৳</th>
                            <th className="px-2.5 py-2">Cost ৳</th>
                            <th className="px-2.5 py-2">Weight g</th>
                            <th className="px-2 py-2"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {matrixRows.map((row, idx) => (
                            <tr key={idx}>
                              <td className="px-2.5 py-1.5 font-semibold">{row.variantName}</td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  value={row.sku}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, sku: e.target.value.toUpperCase() }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="h-8 w-36 font-mono"
                                />
                              </td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  type="number"
                                  min={0}
                                  value={row.retailPriceBdt}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, retailPriceBdt: Number(e.target.value) }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="h-8 w-24 font-mono"
                                />
                              </td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  type="number"
                                  min={0}
                                  value={row.defaultCostBdt}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, defaultCostBdt: Number(e.target.value) }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="h-8 w-24 font-mono"
                                />
                              </td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  type="number"
                                  min={0}
                                  value={row.weightGrams}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? { ...r, weightGrams: Number(e.target.value) }
                                          : r,
                                      ),
                                    )
                                  }
                                  className="h-8 w-20 font-mono"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() =>
                                    setMatrixRows((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  className="text-rose-500"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!editingProduct && isBundle && (
            <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 dark:border-teal-800 dark:bg-teal-950/30">
              <div className="grid grid-cols-2 gap-3 pb-2">
                <div>
                  <Label className="mb-1 block">Combo SKU *</Label>
                  <Input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    className="font-mono uppercase"
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Combo Price (৳)*</Label>
                  <Input
                    type="number"
                    min={0}
                    required
                    value={retailPriceBdt}
                    onChange={(e) => setRetailPriceBdt(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-teal-900 dark:text-teal-200">
                  Combo Components (Auto-Exploded)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="brand"
                  onClick={() =>
                    setBundleComponents((prev) => [
                      ...prev,
                      { componentVariantId: nonBundleVariants[0]?.id || '', quantity: 1 },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Component
                </Button>
              </div>
              {bundleComponents.map((comp, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-8">
                    <AppSelect
                      value={comp.componentVariantId}
                      onValueChange={(val) =>
                        setBundleComponents((prev) =>
                          prev.map((c, cIdx) =>
                            cIdx === idx ? { ...c, componentVariantId: val } : c,
                          ),
                        )
                      }
                      options={[
                        { value: '', label: 'Select component SKU...' },
                        ...nonBundleVariants.map((nv) => ({ value: nv.id, label: nv.label })),
                      ]}
                    />
                  </div>
                  <Input
                    type="number"
                    min={1}
                    value={comp.quantity}
                    onChange={(e) =>
                      setBundleComponents((prev) =>
                        prev.map((c, cIdx) =>
                          cIdx === idx ? { ...c, quantity: Number(e.target.value) } : c,
                        ),
                      )
                    }
                    className="col-span-3 font-mono"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      setBundleComponents((prev) => prev.filter((_, cIdx) => cIdx !== idx))
                    }
                    className="col-span-1 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3">
            <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : editingProduct ? 'Update Product' : 'Save Product'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* Variant Add / Edit Modal */}
      <Modal
        open={Boolean(variantModalProduct)}
        onClose={() => {
          setVariantModalProduct(null);
          setEditingVariant(null);
        }}
        title={
          editingVariant
            ? `Edit Variant: ${editingVariant.sku}`
            : `Add Variant to ${variantModalProduct?.name || ''}`
        }
        size="md"
      >
        <form onSubmit={handleSaveVariant} className="space-y-4 text-sm">
          {!editingVariant && (
            <div>
              <Label className="mb-1.5 block">SKU *</Label>
              <Input
                required
                value={vSku}
                onChange={(e) => setVSku(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Variant Label *</Label>
              <Input
                required
                value={vName}
                onChange={(e) => setVName(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Barcode</Label>
              <Input
                value={vBarcode}
                onChange={(e) => setVBarcode(e.target.value)}
                className="font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block">Online (৳)</Label>
              <Input
                type="number"
                min={0}
                value={vRetail}
                onChange={(e) => setVRetail(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">MRP / Compare (৳)</Label>
              <Input
                type="number"
                min={0}
                value={vCompareAt}
                onChange={(e) => setVCompareAt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">POS (৳)</Label>
              <Input
                type="number"
                min={0}
                value={vPos}
                onChange={(e) => setVPos(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">B2B (৳)</Label>
              <Input
                type="number"
                min={0}
                value={vWholesale}
                onChange={(e) => setVWholesale(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Est Cost (৳)</Label>
              <Input
                type="number"
                min={0}
                value={vCost}
                onChange={(e) => setVCost(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Weight (g)</Label>
              <Input
                type="number"
                min={0}
                value={vWeightGrams}
                onChange={(e) => setVWeightGrams(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Stock Unit</Label>
              <AppSelect
                value={vStockUnit}
                onValueChange={setVStockUnit}
                options={[
                  { value: 'pcs', label: 'pcs' },
                  { value: 'sqft', label: 'sqft' },
                  { value: 'kg', label: 'kg' },
                  { value: 'ft', label: 'ft' },
                  { value: 'ltr', label: 'ltr' },
                ]}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Purchase Pack Unit</Label>
              <Input
                value={vPurchaseUnit}
                onChange={(e) => setVPurchaseUnit(e.target.value)}
                placeholder="e.g. sheet"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Units / Pack</Label>
              <Input
                type="number"
                step="0.01"
                min={1}
                value={vPurchaseUnitMultiplier}
                onChange={(e) => setVPurchaseUnitMultiplier(Number(e.target.value))}
                className="font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setVariantModalProduct(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Save Variant
            </Button>
          </div>
        </form>
      </Modal>

      {/* Quick Stock Adjustment Modal */}
      <Modal
        open={Boolean(stockModalTarget)}
        onClose={() => setStockModalTarget(null)}
        title={
          stockModalTarget
            ? `Adjust Stock — ${stockModalTarget.variant.sku}`
            : 'Quick Stock Adjust'
        }
        subtitle={
          stockModalTarget
            ? `${stockModalTarget.productName} (${stockModalTarget.variant.variantName}) · Current Avail: ${stockModalTarget.variant.stockSummary.quantityAvailable}`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleQuickStockSubmit} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Adjustment Action</Label>
            <AppSelect
              value={stockAction}
              onValueChange={(v) => setStockAction(v as 'ADD' | 'SUB' | 'DAMAGE')}
              options={[
                { value: 'ADD', label: 'Receive Opening / Restock (+)' },
                { value: 'SUB', label: 'Correction Deduction (-)' },
                { value: 'DAMAGE', label: 'Damage / Wastage Write-off (-)' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Quantity</Label>
              <Input
                type="number"
                min={1}
                required
                value={stockQty}
                onChange={(e) => setStockQty(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            {stockAction === 'ADD' && (
              <div>
                <Label className="mb-1.5 block">Unit Cost (৳)</Label>
                <Input
                  type="number"
                  min={0}
                  value={stockCostBdt}
                  onChange={(e) => setStockCostBdt(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            )}
          </div>
          <div>
            <Label className="mb-1.5 block">Note / Reason</Label>
            <Input
              required
              value={stockReason}
              onChange={(e) => setStockReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStockModalTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              Apply Stock Movement
            </Button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Import Catalog & Opening Stock (CSV)"
        subtitle="Upload or paste CSV from Axvoro, Khamari Agro, or Excel to create products, variants & opening stock batches"
        size="lg"
      >
        <form onSubmit={handleImportCsv} className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <div className="flex items-center gap-2">
              <Input
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const txt = await file.text();
                  setImportCsvText(txt);
                }}
                className="max-w-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const sample = [
                  'productName,category,sourcingMode,sku,color,size,retailPriceBdt,compareAtPriceBdt,defaultCostBdt,weightGrams,openingStockQty',
                  'Premium Oxford Shirt,formal-shirt,PURCHASED,AXV-OXF-BLK-M,Black,M,1490,1850,680,350,25',
                  'Premium Oxford Shirt,formal-shirt,PURCHASED,AXV-OXF-BLK-L,Black,L,1490,1850,680,360,30',
                  'Smart Nirani Weeder,Agro Tools,MANUFACTURED,KHM-NRN-01,,,1100,1350,440,1200,50',
                ].join('\n');
                setImportCsvText(sample);
              }}
            >
              Load Sample CSV
            </Button>
          </div>
          <Textarea
            rows={8}
            required
            value={importCsvText}
            onChange={(e) => setImportCsvText(e.target.value)}
            placeholder="Paste CSV rows including header..."
            className="font-mono text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={importing}>
              <Upload className="h-4 w-4" />
              {importing ? 'Importing...' : 'Run Bulk Import'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable Barcode / Shelf Label Modal */}
      {labelTarget && (
        <Modal
          open={Boolean(labelTarget)}
          onClose={() => setLabelTarget(null)}
          title="Printable Product Barcode / Shelf Label"
          size="sm"
        >
          <div className="rounded-xl border-2 border-slate-900 bg-white p-5 text-center">
            <p className="text-base font-extrabold text-slate-900">
              {labelTarget.productName}
            </p>
            <p className="text-sm text-slate-600">{labelTarget.variant.variantName}</p>
            <div className="my-3 border-y border-dashed border-slate-300 py-3">
              <p className="font-mono text-lg font-black tracking-widest text-slate-900">
                * {labelTarget.variant.barcode || labelTarget.variant.sku} *
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500">
                SKU: {labelTarget.variant.sku}
              </p>
            </div>
            <p className="font-mono text-base font-extrabold text-slate-900">
              MRP:{' '}
              {formatBdt(
                labelTarget.variant.posPricePoisha ||
                  labelTarget.variant.retailPricePoisha,
              )}
            </p>
          </div>
          <div className="mt-4 flex justify-end gap-2 no-print">
            <Button type="button" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print Label
            </Button>
          </div>
        </Modal>
      )}

      <QuickRawMaterialSlideOver
        businessId={businessId}
        open={rawMatDrawerOpen}
        onClose={() => setRawMatDrawerOpen(false)}
        onCreated={() => void load()}
      />
    </AppShell>
  );
}
