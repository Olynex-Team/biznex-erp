'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  Download,
  Edit3,
  Layers,
  Plus,
  PlusCircle,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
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
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface ProductVariantRow {
  id: string;
  sku: string;
  barcode?: string | null;
  variantName: string;
  retailPricePoisha: string;
  posPricePoisha: string;
  wholesalePricePoisha?: string;
  defaultCostPoisha: string;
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
  description?: string | null;
  sourcingMode: string;
  isBundle: boolean;
  trackExpiry: boolean;
  lowStockAlertAt: number;
  imageUrl?: string | null;
  isActive: boolean;
  variants: ProductVariantRow[];
}

export function CatalogClient({ businessId }: { businessId: string }) {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');

  // Create / Edit Product SlideOver
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRow | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [sourcingMode, setSourcingMode] = useState('PURCHASED');
  const [lowStockAlertAt, setLowStockAlertAt] = useState(10);
  const [imageUrl, setImageUrl] = useState('');
  const [isBundle, setIsBundle] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [variantName, setVariantName] = useState('Standard');
  const [retailPriceBdt, setRetailPriceBdt] = useState(1100);
  const [posPriceBdt, setPosPriceBdt] = useState(1050);
  const [wholesalePriceBdt, setWholesalePriceBdt] = useState(900);
  const [defaultCostBdt, setDefaultCostBdt] = useState(440);
  const [bundleComponents, setBundleComponents] = useState<
    Array<{ componentVariantId: string; quantity: number }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  // Add / Edit Variant modal
  const [variantModalProduct, setVariantModalProduct] = useState<ProductRow | null>(null);
  const [editingVariant, setEditingVariant] = useState<ProductVariantRow | null>(null);
  const [vSku, setVSku] = useState('');
  const [vName, setVName] = useState('');
  const [vBarcode, setVBarcode] = useState('');
  const [vRetail, setVRetail] = useState(0);
  const [vPos, setVPos] = useState(0);
  const [vWholesale, setVWholesale] = useState(0);
  const [vCost, setVCost] = useState(0);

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
    setSourcingMode('PURCHASED');
    setLowStockAlertAt(10);
    setImageUrl('');
    setIsBundle(false);
    setTrackExpiry(false);
    setSku('');
    setBarcode('');
    setVariantName('Standard');
    setRetailPriceBdt(1100);
    setPosPriceBdt(1050);
    setWholesalePriceBdt(900);
    setDefaultCostBdt(440);
    setBundleComponents([]);
    setDrawerOpen(true);
  }

  function openEditProductDrawer(p: ProductRow) {
    setEditingProduct(p);
    setName(p.name);
    setCategory(p.category || '');
    setSourcingMode(p.sourcingMode);
    setLowStockAlertAt(p.lowStockAlertAt);
    setImageUrl(p.imageUrl || '');
    setTrackExpiry(p.trackExpiry);
    setIsBundle(p.isBundle);
    setDrawerOpen(true);
  }

  function openAddVariantModal(p: ProductRow) {
    setEditingVariant(null);
    setVariantModalProduct(p);
    setVSku('');
    setVName('');
    setVBarcode('');
    setVRetail(1000);
    setVPos(950);
    setVWholesale(800);
    setVCost(400);
  }

  function openEditVariantModal(p: ProductRow, v: ProductVariantRow) {
    setVariantModalProduct(p);
    setEditingVariant(v);
    setVSku(v.sku);
    setVName(v.variantName);
    setVBarcode(v.barcode || '');
    setVRetail(poishaToBdt(v.retailPricePoisha));
    setVPos(poishaToBdt(v.posPricePoisha));
    setVWholesale(poishaToBdt(v.wholesalePricePoisha || v.retailPricePoisha));
    setVCost(poishaToBdt(v.defaultCostPoisha));
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingProduct) {
        await apiRequest(
          `/businesses/${businessId}/catalog/products/${editingProduct.id}`,
          {
            method: 'PATCH',
            body: {
              name,
              category: category || undefined,
              sourcingMode,
              lowStockAlertAt: Number(lowStockAlertAt),
              imageUrl: imageUrl || undefined,
              trackExpiry,
            },
          },
        );
        toast.success(`Updated "${name}"`);
      } else {
        await apiRequest(`/businesses/${businessId}/catalog/products`, {
          method: 'POST',
          body: {
            name,
            category: category || undefined,
            sourcingMode,
            isBundle,
            trackExpiry,
            lowStockAlertAt: Number(lowStockAlertAt),
            imageUrl: imageUrl || undefined,
            variants: [
              {
                sku,
                barcode: barcode || undefined,
                variantName,
                retailPriceBdt: Number(retailPriceBdt),
                posPriceBdt: Number(posPriceBdt),
                wholesalePriceBdt: Number(wholesalePriceBdt),
                defaultCostBdt: Number(defaultCostBdt),
                ...(isBundle && bundleComponents.length > 0
                  ? {
                      bundleComponents: bundleComponents.filter(
                        (c) => c.componentVariantId && c.quantity > 0,
                      ),
                    }
                  : {}),
              },
            ],
          },
        });
        toast.success(`Created product "${name}" (${sku.toUpperCase()})`);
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
      if (editingVariant) {
        await apiRequest(
          `/businesses/${businessId}/catalog/variants/${editingVariant.id}`,
          {
            method: 'PATCH',
            body: {
              variantName: vName,
              barcode: vBarcode || undefined,
              retailPriceBdt: Number(vRetail),
              posPriceBdt: Number(vPos),
              wholesalePriceBdt: Number(vWholesale),
              defaultCostBdt: Number(vCost),
            },
          },
        );
        toast.success(`Updated variant ${editingVariant.sku}`);
      } else {
        await apiRequest(
          `/businesses/${businessId}/catalog/products/${variantModalProduct.id}/variants`,
          {
            method: 'POST',
            body: {
              sku: vSku,
              variantName: vName || 'Variant',
              barcode: vBarcode || undefined,
              retailPriceBdt: Number(vRetail),
              posPriceBdt: Number(vPos),
              wholesalePriceBdt: Number(vWholesale),
              defaultCostBdt: Number(vCost),
            },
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

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Master Product Catalog & Combo Bundles"
          subtitle="Manage SKUs, barcodes, online/POS/wholesale pricing tiers, virtual combos & low-stock alerts"
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'catalog-skus.csv',
                    ['Product', 'Variant', 'SKU', 'Barcode', 'Mode', 'Online (BDT)', 'POS (BDT)', 'Est Cost (BDT)', 'Available'],
                    flatRows.map(({ product: p, variant: v }) => [
                      p.name,
                      v.variantName,
                      v.sku,
                      v.barcode || '',
                      p.sourcingMode,
                      poishaToBdt(v.retailPricePoisha),
                      poishaToBdt(v.posPricePoisha),
                      poishaToBdt(v.defaultCostPoisha),
                      v.stockSummary.quantityAvailable,
                    ]),
                  )
                }
              >
                <Download className="h-4 w-4" /> Export CSV
              </Button>
              <Button type="button" variant="brand" onClick={openCreateDrawer}>
                <PlusCircle className="h-4 w-4" /> Add Product / Combo
              </Button>
            </>
          }
        />

        {/* KPI Strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Total Products" value={stats.totalProducts} icon={Boxes} />
          <KpiCard label="Active SKU Variants" value={stats.totalVariants} icon={Barcode} tone="indigo" />
          <KpiCard label="Combo Bundles" value={stats.bundleCount} icon={Layers} tone="teal" />
          <KpiCard
            label="Low-Stock Alerts"
            value={stats.lowStockCount}
            icon={AlertTriangle}
            tone={stats.lowStockCount > 0 ? 'rose' : 'default'}
          />
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="relative min-w-[240px] flex-1">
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

        {/* Full-Width Catalog Table */}
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Product / Variant</th>
                <th className="px-4 py-3 font-semibold">SKU &amp; Barcode</th>
                <th className="px-4 py-3 font-semibold">Mode</th>
                <th className="px-4 py-3 text-right font-semibold">Online / POS / Cost</th>
                <th className="px-4 py-3 text-right font-semibold">Available</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {flatRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6">
                    <EmptyState
                      icon={Boxes}
                      title="No catalog items found"
                      description="Add your first product, apparel variant, food SKU, MTO service, or combo bundle."
                      action={
                        <Button type="button" variant="brand" onClick={openCreateDrawer}>
                          Add First Product
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                flatRows.map(({ product: p, variant: v }) => (
                  <tr key={v.id} className="transition-colors hover:bg-muted/40">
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
                            {p.isBundle ? ' · COMBO' : ''}
                            {p.trackExpiry ? ' · FEFO' : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono">
                      <p className="font-bold text-foreground">{v.sku}</p>
                      {v.barcode && (
                        <p className="text-xs text-muted-foreground">BC: {v.barcode}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={p.sourcingMode} />
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      <p className="font-bold text-foreground">
                        {formatBdt(v.retailPricePoisha)}{' '}
                        <span className="text-xs font-normal text-muted-foreground">
                          (POS {formatBdt(v.posPricePoisha)})
                        </span>
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Est Cost: {formatBdt(v.defaultCostPoisha)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Badge variant={v.stockSummary.isLowStock ? 'destructive' : 'success'} className="font-mono font-bold">
                        {v.stockSummary.quantityAvailable}
                      </Badge>
                      {v.stockSummary.quantityAllocated > 0 && (
                        <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">
                          {v.stockSummary.quantityAllocated} reserved
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditVariantModal(p, v)}
                          title="Edit Variant Price / Cost"
                        >
                          Price
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openAddVariantModal(p)}
                          title="Add Variant"
                        >
                          +Var
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => openEditProductDrawer(p)}
                          title="Edit Product Metadata"
                        >
                          <Edit3 className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon-sm"
                          onClick={() => setLabelTarget({ productName: p.name, variant: v })}
                          title="Print Barcode / Shelf Label"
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
      </div>

      {/* Create / Edit Product SlideOver */}
      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingProduct ? `Edit ${editingProduct.name}` : 'Add Product / Variant / Combo'}
        subtitle="Bangla and English names supported across invoices and thermal labels"
        width="lg"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Product Name *</Label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Smart Nirani / প্রিমিয়াম পাঞ্জাবি"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Category</Label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Agro / Apparel / Food"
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

          <div className="grid grid-cols-2 gap-3">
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
              <Label className="mb-1.5 block">Image URL (Optional)</Label>
              <Input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          {!editingProduct && (
            <>
              <div className="grid grid-cols-2 gap-3 border-t border-border pt-4">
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

              <div className="grid grid-cols-4 gap-2.5">
                <div>
                  <Label className="mb-1.5 block">Online (৳)*</Label>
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
                  <Label className="mb-1.5 block">POS (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={posPriceBdt}
                    onChange={(e) => setPosPriceBdt(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1.5 block">B2B (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={wholesalePriceBdt}
                    onChange={(e) => setWholesalePriceBdt(Number(e.target.value))}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1.5 block">Cost (৳)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={defaultCostBdt}
                    onChange={(e) => setDefaultCostBdt(Number(e.target.value))}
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
            </>
          )}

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

          {!editingProduct && isBundle && (
            <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 dark:border-teal-800 dark:bg-teal-950/30">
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
              {submitting ? 'Saving...' : editingProduct ? 'Update Product' : 'Save Product & SKU'}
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
          <div className="grid grid-cols-4 gap-2.5">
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
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setVariantModalProduct(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Save Variant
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
              MRP: {formatBdt(labelTarget.variant.posPricePoisha || labelTarget.variant.retailPricePoisha)}
            </p>
          </div>
          <div className="mt-4 flex justify-end gap-2 no-print">
            <Button type="button" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print Label
            </Button>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
