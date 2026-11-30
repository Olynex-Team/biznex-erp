'use client';

import React, { useEffect, useState } from 'react';
import { Boxes, PlusCircle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface ProductRow {
  id: string;
  name: string;
  category?: string | null;
  sourcingMode: string;
  isBundle: boolean;
  trackExpiry: boolean;
  lowStockAlertAt: number;
  variants: Array<{
    id: string;
    sku: string;
    barcode?: string | null;
    variantName: string;
    retailPricePoisha: string;
    posPricePoisha: string;
    defaultCostPoisha: string;
    stockSummary: {
      quantityOnHand: number;
      quantityAllocated: number;
      quantityAvailable: number;
      isLowStock: boolean;
    };
  }>;
}

export function CatalogClient({ businessId }: { businessId: string }) {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [sourcingMode, setSourcingMode] = useState('PURCHASED');
  const [isBundle, setIsBundle] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [variantName, setVariantName] = useState('Standard');
  const [retailPriceBdt, setRetailPriceBdt] = useState(1100);
  const [posPriceBdt, setPosPriceBdt] = useState(1050);
  const [defaultCostBdt, setDefaultCostBdt] = useState(440);
  const [bundleCompId, setBundleCompId] = useState('');
  const [bundleCompQty, setBundleCompQty] = useState(2);
  const [submitting, setSubmitting] = useState(false);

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

  const nonBundleVariants = products
    .filter((p) => !p.isBundle)
    .flatMap((p) =>
      p.variants.map((v) => ({
        id: v.id,
        label: `${p.name} (${v.sku})`,
      })),
    );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/catalog/products`, {
        method: 'POST',
        body: {
          name,
          category: category || undefined,
          sourcingMode,
          isBundle,
          trackExpiry,
          variants: [
            {
              sku,
              barcode: barcode || undefined,
              variantName,
              retailPriceBdt: Number(retailPriceBdt),
              posPriceBdt: Number(posPriceBdt),
              defaultCostBdt: Number(defaultCostBdt),
              ...(isBundle && bundleCompId
                ? {
                    bundleComponents: [
                      {
                        componentVariantId: bundleCompId,
                        quantity: Number(bundleCompQty),
                      },
                    ],
                  }
                : {}),
            },
          ],
        },
      });
      toast.success(`Created product "${name}" (${sku.toUpperCase()})`);
      setName('');
      setSku('');
      setBarcode('');
      setIsBundle(false);
      await load(search);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create product');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Create Product Form */}
        <form
          onSubmit={handleCreate}
          className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
        >
          <div className="mb-4 flex items-center gap-2">
            <PlusCircle className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Add Product / Variant / Combo
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Product Name (English or Bangla) *
              </span>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Smart Nirani / বানানা চিপস কম্বো"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  SKU *
                </span>
                <input
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder="KHM-NIR-01"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Variant Label
                </span>
                <input
                  value={variantName}
                  onChange={(e) => setVariantName(e.target.value)}
                  placeholder="Standard / L-Black"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Category
                </span>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Agro / Apparel / Food"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Sourcing Mode
                </span>
                <select
                  value={sourcingMode}
                  onChange={(e) => setSourcingMode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="PURCHASED">Purchased</option>
                  <option value="MANUFACTURED">Manufactured (BOM)</option>
                  <option value="HYBRID">Hybrid</option>
                  <option value="MAKE_TO_ORDER">Custom MTO</option>
                  <option value="SERVICE">Service (No Stock)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Online (৳) *
                </span>
                <input
                  type="number"
                  min={0}
                  required
                  value={retailPriceBdt}
                  onChange={(e) => setRetailPriceBdt(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  POS (৳)
                </span>
                <input
                  type="number"
                  min={0}
                  value={posPriceBdt}
                  onChange={(e) => setPosPriceBdt(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Est. Cost (৳)
                </span>
                <input
                  type="number"
                  min={0}
                  value={defaultCostBdt}
                  onChange={(e) => setDefaultCostBdt(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">
                Barcode (Optional)
              </span>
              <input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Scan or enter barcode"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </label>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isBundle}
                  onChange={(e) => setIsBundle(e.target.checked)}
                  className="h-4 w-4 accent-teal-600"
                />
                Virtual Bundle / Combo
              </label>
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

            {isBundle && (
              <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3">
                <p className="font-bold text-teal-900">
                  Bundle Component (Auto-Exploded on Sale)
                </p>
                <select
                  value={bundleCompId}
                  onChange={(e) => setBundleCompId(e.target.value)}
                  className="w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select component SKU...</option>
                  {nonBundleVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={bundleCompQty}
                  onChange={(e) => setBundleCompQty(Number(e.target.value))}
                  placeholder="Qty per combo"
                  className="w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Save Product & SKU'}
            </button>
          </div>
        </form>

        {/* Catalog List */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Boxes className="h-4 w-4 text-teal-600" />
              <h2 className="text-base font-bold text-slate-900">
                Master Product Catalog ({products.length})
              </h2>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  load(e.target.value);
                }}
                placeholder="Search SKU, barcode, or product..."
                className="rounded-lg border border-slate-300 py-2 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          {products.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500">
              No products yet. Add your first SKU on the left to start receiving stock and accepting orders.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Product / Variant</th>
                    <th className="py-2 pr-3 font-semibold">SKU</th>
                    <th className="py-2 pr-3 font-semibold">Mode</th>
                    <th className="py-2 pr-3 text-right font-semibold">Price / Cost</th>
                    <th className="py-2 text-right font-semibold">Avail. Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.flatMap((p) =>
                    p.variants.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-slate-900">{p.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {v.variantName}
                            {p.category ? ` · ${p.category}` : ''}
                            {p.isBundle ? ' · COMBO BUNDLE' : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-slate-700">
                          {v.sku}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {p.sourcingMode}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          <p className="font-bold text-slate-900">
                            {formatBdt(v.retailPricePoisha)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Cost: {formatBdt(v.defaultCostPoisha)}
                          </p>
                        </td>
                        <td className="py-2.5 text-right">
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
                            <span className="block text-[10px] text-amber-700">
                              {v.stockSummary.quantityAllocated} reserved
                            </span>
                          )}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
