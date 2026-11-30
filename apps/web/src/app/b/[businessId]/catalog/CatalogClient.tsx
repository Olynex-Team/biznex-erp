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
  EmptyState,
  KpiCard,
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
              <button
                type="button"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
              <button
                type="button"
                onClick={openCreateDrawer}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <PlusCircle className="h-4 w-4" /> Add Product / Combo
              </button>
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
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                load(e.target.value);
              }}
              placeholder="Search SKU, barcode, or product name..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'ALL' ? 'All Categories' : c}
              </option>
            ))}
          </select>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
          >
            <option value="ALL">All Modes</option>
            <option value="PURCHASED">Purchased</option>
            <option value="MANUFACTURED">Manufactured (BOM)</option>
            <option value="MAKE_TO_ORDER">Custom MTO</option>
            <option value="HYBRID">Hybrid</option>
            <option value="SERVICE">Service</option>
          </select>
        </div>

        {/* Full-Width Catalog Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Product / Variant</th>
                <th className="px-4 py-2.5 font-semibold">SKU &amp; Barcode</th>
                <th className="px-4 py-2.5 font-semibold">Mode</th>
                <th className="px-4 py-2.5 text-right font-semibold">Online / POS / Cost</th>
                <th className="px-4 py-2.5 text-right font-semibold">Available</th>
                <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {flatRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6">
                    <EmptyState
                      icon={Boxes}
                      title="No catalog items found"
                      description="Add your first product, apparel variant, food SKU, MTO service, or combo bundle."
                      action={
                        <button
                          type="button"
                          onClick={openCreateDrawer}
                          className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white"
                        >
                          Add First Product
                        </button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                flatRows.map(({ product: p, variant: v }) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {p.imageUrl && (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-9 w-9 rounded-lg border border-slate-200 object-cover"
                          />
                        )}
                        <div>
                          <p className="font-bold text-slate-900">{p.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {v.variantName}
                            {p.category ? ` · ${p.category}` : ''}
                            {p.isBundle ? ' · COMBO' : ''}
                            {p.trackExpiry ? ' · FEFO' : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <p className="font-bold text-slate-800">{v.sku}</p>
                      {v.barcode && (
                        <p className="text-[10px] text-slate-400">BC: {v.barcode}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={p.sourcingMode} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      <p className="font-bold text-slate-900">
                        {formatBdt(v.retailPricePoisha)}{' '}
                        <span className="text-[10px] font-normal text-slate-500">
                          (POS {formatBdt(v.posPricePoisha)})
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Est Cost: {formatBdt(v.defaultCostPoisha)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono font-bold ${
                          v.stockSummary.isLowStock
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-teal-50 text-teal-800'
                        }`}
                      >
                        {v.stockSummary.quantityAvailable}
                      </span>
                      {v.stockSummary.quantityAllocated > 0 && (
                        <span className="mt-0.5 block text-[10px] text-amber-700">
                          {v.stockSummary.quantityAllocated} reserved
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditVariantModal(p, v)}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          title="Edit Variant Price / Cost"
                        >
                          Price
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddVariantModal(p)}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                          title="Add Variant"
                        >
                          +Var
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditProductDrawer(p)}
                          className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                          title="Edit Product Metadata"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setLabelTarget({ productName: p.name, variant: v })}
                          className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                          title="Print Barcode / Shelf Label"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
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
        <form onSubmit={handleSaveProduct} className="space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">Product Name *</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Smart Nirani / প্রিমিয়াম পাঞ্জাবি"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Category</span>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Agro / Apparel / Food"
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Sourcing Mode</span>
              <select
                value={sourcingMode}
                onChange={(e) => setSourcingMode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="PURCHASED">Purchased</option>
                <option value="MANUFACTURED">Manufactured (BOM)</option>
                <option value="HYBRID">Hybrid</option>
                <option value="MAKE_TO_ORDER">Custom MTO</option>
                <option value="SERVICE">Service (No Stock)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Low Stock Alert Threshold</span>
              <input
                type="number"
                min={0}
                value={lowStockAlertAt}
                onChange={(e) => setLowStockAlertAt(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Image URL (Optional)</span>
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
          </div>

          {!editingProduct && (
            <>
              <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Initial SKU *</span>
                  <input
                    required
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="KHM-NIR-01"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Variant Label</span>
                  <input
                    value={variantName}
                    onChange={(e) => setVariantName(e.target.value)}
                    placeholder="Standard / M-Blue"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Online (৳)*</span>
                  <input
                    type="number"
                    min={0}
                    required
                    value={retailPriceBdt}
                    onChange={(e) => setRetailPriceBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">POS (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={posPriceBdt}
                    onChange={(e) => setPosPriceBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">B2B (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={wholesalePriceBdt}
                    onChange={(e) => setWholesalePriceBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Cost (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={defaultCostBdt}
                    onChange={(e) => setDefaultCostBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">Barcode (Optional)</span>
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </label>
            </>
          )}

          <div className="flex flex-wrap gap-4 pt-1">
            {!editingProduct && (
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isBundle}
                  onChange={(e) => {
                    setIsBundle(e.target.checked);
                    if (e.target.checked && bundleComponents.length === 0) {
                      setBundleComponents([
                        { componentVariantId: nonBundleVariants[0]?.id || '', quantity: 1 },
                      ]);
                    }
                  }}
                  className="h-4 w-4 accent-teal-600"
                />
                Virtual Bundle / Combo
              </label>
            )}
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={trackExpiry}
                onChange={(e) => setTrackExpiry(e.target.checked)}
                className="h-4 w-4 accent-teal-600"
              />
              Track FEFO Expiry
            </label>
          </div>

          {!editingProduct && isBundle && (
            <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-teal-900">Combo Components (Auto-Exploded)</span>
                <button
                  type="button"
                  onClick={() =>
                    setBundleComponents((prev) => [
                      ...prev,
                      { componentVariantId: nonBundleVariants[0]?.id || '', quantity: 1 },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded bg-teal-700 px-2 py-1 text-[10px] font-bold text-white"
                >
                  <Plus className="h-3 w-3" /> Add Component
                </button>
              </div>
              {bundleComponents.map((comp, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    value={comp.componentVariantId}
                    onChange={(e) =>
                      setBundleComponents((prev) =>
                        prev.map((c, cIdx) =>
                          cIdx === idx ? { ...c, componentVariantId: e.target.value } : c,
                        ),
                      )
                    }
                    className="col-span-8 rounded border border-teal-300 bg-white px-2 py-1.5"
                  >
                    <option value="">Select component SKU...</option>
                    {nonBundleVariants.map((nv) => (
                      <option key={nv.id} value={nv.id}>
                        {nv.label}
                      </option>
                    ))}
                  </select>
                  <input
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
                    className="col-span-3 rounded border border-teal-300 bg-white px-2 py-1.5 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setBundleComponents((prev) => prev.filter((_, cIdx) => cIdx !== idx))
                    }
                    className="col-span-1 flex items-center justify-center text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-5 py-2 font-semibold text-white hover:bg-slate-800"
            >
              {submitting ? 'Saving...' : editingProduct ? 'Update Product' : 'Save Product & SKU'}
            </button>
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
        <form onSubmit={handleSaveVariant} className="space-y-3 text-xs">
          {!editingVariant && (
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">SKU *</span>
              <input
                required
                value={vSku}
                onChange={(e) => setVSku(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
              />
            </label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Variant Label *</span>
              <input
                required
                value={vName}
                onChange={(e) => setVName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Barcode</span>
              <input
                value={vBarcode}
                onChange={(e) => setVBarcode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
          </div>
          <div className="grid grid-cols-4 gap-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Online (৳)</span>
              <input
                type="number"
                min={0}
                value={vRetail}
                onChange={(e) => setVRetail(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">POS (৳)</span>
              <input
                type="number"
                min={0}
                value={vPos}
                onChange={(e) => setVPos(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">B2B (৳)</span>
              <input
                type="number"
                min={0}
                value={vWholesale}
                onChange={(e) => setVWholesale(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Est Cost (৳)</span>
              <input
                type="number"
                min={0}
                value={vCost}
                onChange={(e) => setVCost(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-2 py-2 font-mono"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVariantModalProduct(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white"
            >
              Save Variant
            </button>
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
            <p className="text-sm font-extrabold text-slate-900">
              {labelTarget.productName}
            </p>
            <p className="text-xs text-slate-500">{labelTarget.variant.variantName}</p>
            <div className="my-3 border-y border-dashed border-slate-300 py-3">
              <p className="font-mono text-lg font-black tracking-widest text-slate-900">
                * {labelTarget.variant.barcode || labelTarget.variant.sku} *
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                SKU: {labelTarget.variant.sku}
              </p>
            </div>
            <p className="font-mono text-base font-extrabold text-slate-900">
              MRP: {formatBdt(labelTarget.variant.posPricePoisha || labelTarget.variant.retailPricePoisha)}
            </p>
          </div>
          <div className="mt-4 flex justify-end gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              <Printer className="h-4 w-4" /> Print Label
            </button>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}
