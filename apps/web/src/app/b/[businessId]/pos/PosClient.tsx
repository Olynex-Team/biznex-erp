'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { bdtToPoisha, formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ui';
import { useLocale } from '@/i18n/LocaleProvider';
import { apiRequest } from '@/lib/api';

interface PosVariant {
  id: string;
  sku: string;
  barcode?: string | null;
  variantName: string;
  posPricePoisha: string;
  retailPricePoisha: string;
  quantityAvailable: number;
  product: { name: string; category?: string | null; isBundle: boolean };
}

interface CartItem {
  variant: PosVariant;
  quantity: number;
  unitPriceBdt: number;
}

interface ParkedCart {
  id: string;
  label: string;
  savedAt: string;
  customerName: string;
  customerPhone: string;
  discountBdt: number;
  items: CartItem[];
}

interface CompletedReceipt {
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  totalPoisha: string;
  duePoisha: string;
  createdAt: string;
  items: Array<{ title: string; quantity: number; lineTotalPoisha: string }>;
}

export function PosClient({ businessId }: { businessId: string }) {
  const { t } = useLocale();
  const searchRef = useRef<HTMLInputElement>(null);

  const [variants, setVariants] = useState<PosVariant[]>([]);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [parkedCarts, setParkedCarts] = useState<ParkedCart[]>([]);

  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountBdt, setDiscountBdt] = useState(0);
  const [payMethod, setPayMethod] = useState('CASH');
  const [secondMethod, setSecondMethod] = useState('');
  const [secondAmountBdt, setSecondAmountBdt] = useState(0);
  const [cashTenderedBdt, setCashTenderedBdt] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<CompletedReceipt | null>(null);

  const PARK_KEY = `biznex_pos_parked_${businessId}`;

  async function searchCatalog(q?: string) {
    try {
      const res = await apiRequest<PosVariant[]>(
        `/businesses/${businessId}/catalog/variants/search${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      );
      setVariants(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load items');
    }
  }

  useEffect(() => {
    searchCatalog();
    try {
      const saved = window.localStorage.getItem(PARK_KEY);
      if (saved) setParkedCarts(JSON.parse(saved) as ParkedCart[]);
    } catch {
      // ignore
    }
  }, [businessId]);

  function persistParked(next: ParkedCart[]) {
    setParkedCarts(next);
    try {
      window.localStorage.setItem(PARK_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function addToCart(v: PosVariant) {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.variant.id === v.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, quantity: next[idx]!.quantity + 1 };
        return next;
      }
      const price = Number(v.posPricePoisha || v.retailPricePoisha) / 100;
      return [...prev, { variant: v, quantity: 1, unitPriceBdt: price }];
    });
  }

  function updateQty(variantId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) =>
          c.variant.id === variantId ? { ...c, quantity: c.quantity + delta } : c,
        )
        .filter((c) => c.quantity > 0),
    );
  }

  function updateItemPrice(variantId: string, price: number) {
    setCart((prev) =>
      prev.map((c) =>
        c.variant.id === variantId ? { ...c, unitPriceBdt: Math.max(0, price) } : c,
      ),
    );
  }

  function holdCurrentCart() {
    if (cart.length === 0) return toast.error('Cart is empty');
    const held: ParkedCart = {
      id: String(Date.now()),
      label: customerName || 'Walk-in',
      savedAt: new Date().toLocaleTimeString(),
      customerName,
      customerPhone,
      discountBdt,
      items: cart,
    };
    persistParked([held, ...parkedCarts].slice(0, 6));
    setCart([]);
    setCustomerName('Walk-in Customer');
    setCustomerPhone('');
    setDiscountBdt(0);
    setCashTenderedBdt('');
    toast.info(`Held cart for ${held.label}`);
  }

  function resumeParked(p: ParkedCart) {
    setCart(p.items);
    setCustomerName(p.customerName);
    setCustomerPhone(p.customerPhone);
    setDiscountBdt(p.discountBdt);
    persistParked(parkedCarts.filter((x) => x.id !== p.id));
  }

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const v of variants) {
      if (v.product.category) set.add(v.product.category);
    }
    return ['ALL', ...set];
  }, [variants]);

  const visibleVariants = useMemo(() => {
    if (categoryFilter === 'ALL') return variants;
    return variants.filter((v) => v.product.category === categoryFilter);
  }, [variants, categoryFilter]);

  const subtotalBdt = cart.reduce(
    (sum, c) => sum + c.unitPriceBdt * c.quantity,
    0,
  );
  const totalBdt = Math.max(0, subtotalBdt - (discountBdt || 0));
  const primaryAmountBdt = Math.max(
    0,
    totalBdt - (secondMethod ? secondAmountBdt || 0 : 0),
  );
  const changeDueBdt =
    typeof cashTenderedBdt === 'number' && cashTenderedBdt > primaryAmountBdt
      ? cashTenderedBdt - primaryAmountBdt
      : 0;

  async function executeCheckout() {
    if (cart.length === 0) {
      toast.error('Add at least one item to POS cart');
      return;
    }
    setSubmitting(true);
    try {
      const splits = [{ method: payMethod, amountBdt: primaryAmountBdt }];
      if (secondMethod && secondAmountBdt > 0) {
        splits.push({ method: secondMethod, amountBdt: secondAmountBdt });
      }

      const res = await apiRequest<CompletedReceipt>(
        `/businesses/${businessId}/orders/pos`,
        {
          method: 'POST',
          body: {
            customerName: customerName || 'Walk-in Customer',
            customerPhone: customerPhone || undefined,
            discountBdt: Number(discountBdt || 0),
            items: cart.map((c) => ({
              variantId: c.variant.id,
              sku: c.variant.sku,
              title: c.variant.product.name,
              variantLabel: c.variant.variantName,
              quantity: c.quantity,
              unitPriceBdt: c.unitPriceBdt,
            })),
            paymentSplits: splits,
          },
        },
      );
      toast.success(`POS Sale ${res.orderNumber} completed & stock deducted!`);
      setReceipt(res);
      setCart([]);
      setDiscountBdt(0);
      setSecondMethod('');
      setSecondAmountBdt(0);
      setCashTenderedBdt('');
      await searchCatalog(query);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'POS checkout failed');
    } finally {
      setSubmitting(false);
    }
  }

  // Keyboard shortcuts: F2 focus scanner, F4 hold cart, F9 complete sale
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        holdCurrentCart();
      } else if (e.key === 'F9') {
        e.preventDefault();
        void executeCheckout();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && query.trim()) {
      e.preventDefault();
      const q = query.trim().toLowerCase();
      const exact = variants.find(
        (v) =>
          v.barcode?.toLowerCase() === q || v.sku.toLowerCase() === q,
      );
      if (exact) {
        addToCart(exact);
        setQuery('');
        searchCatalog('');
      } else if (visibleVariants.length === 1) {
        addToCart(visibleVariants[0]!);
        setQuery('');
        searchCatalog('');
      }
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-4">
        <PageHeader
          title={t.pos.title}
          subtitle="Keyboard shortcuts: F2 Scan/Search · F4 Hold Cart · F9 Complete Sale"
          actions={
            parkedCarts.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500">
                  {t.pos.heldCarts}:
                </span>
                {parkedCarts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => resumeParked(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <PlayCircle className="h-3.5 w-3.5" />
                    {p.label} ({p.items.length})
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Product Picker */}
          <div className="space-y-4 lg:col-span-7">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                ref={searchRef}
                value={query}
                onKeyDown={handleSearchKeyDown}
                onChange={(e) => {
                  setQuery(e.target.value);
                  searchCatalog(e.target.value);
                }}
                placeholder={t.pos.scanPlaceholder}
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-4 text-sm shadow-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            {categories.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                      categoryFilter === cat
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleVariants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => addToCart(v)}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-xs transition hover:border-teal-500 hover:bg-teal-50/30"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-slate-500">
                      {v.sku}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        v.quantityAvailable > 0
                          ? 'bg-teal-50 text-teal-800'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      Stock: {v.quantityAvailable}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs font-bold text-slate-900">
                    {v.product.name}
                  </p>
                  <p className="text-[11px] text-slate-500">{v.variantName}</p>
                  <p className="mt-2 font-mono text-sm font-extrabold text-teal-700 tabular-nums">
                    {formatBdt(v.posPricePoisha || v.retailPricePoisha)}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Counter Cart & Split Payment */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeCheckout();
            }}
            className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-teal-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Counter Cart ({cart.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={holdCurrentCart}
                disabled={cart.length === 0}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <PauseCircle className="h-3.5 w-3.5" /> {t.pos.holdCart}
              </button>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              />
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
              />
            </div>

            <div className="max-h-60 space-y-2 overflow-y-auto border-y border-slate-100 py-3">
              {cart.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  Tap products or scan barcode (F2) to start sale
                </p>
              ) : (
                cart.map((c) => (
                  <div
                    key={c.variant.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold text-slate-900">
                        {c.variant.product.name}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-slate-500">
                        <span>৳</span>
                        <input
                          type="number"
                          min={0}
                          value={c.unitPriceBdt}
                          onChange={(e) =>
                            updateItemPrice(c.variant.id, Number(e.target.value))
                          }
                          className="w-16 rounded border border-slate-200 px-1 py-0.5 text-right font-mono text-xs text-slate-800"
                        />
                        <span>× {c.quantity}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateQty(c.variant.id, -1)}
                        className="rounded border border-slate-200 p-1"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono font-bold">
                        {c.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(c.variant.id, 1)}
                        className="rounded border border-slate-200 p-1"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateQty(c.variant.id, -c.quantity)}
                        className="ml-1 text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Discount (৳)</span>
                <input
                  type="number"
                  min={0}
                  value={discountBdt}
                  onChange={(e) => setDiscountBdt(Number(e.target.value))}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 font-semibold"
                >
                  <option value="CASH">Cash (1000)</option>
                  <option value="BKASH">bKash (1020)</option>
                  <option value="NAGAD">Nagad (1020)</option>
                  <option value="BANK">Bank / Card (1010)</option>
                  <option value="DUE">Customer Due (1110)</option>
                </select>
                <div className="rounded-lg bg-slate-50 px-3 py-2 text-right font-mono font-bold text-slate-900">
                  ৳{primaryAmountBdt.toFixed(0)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={secondMethod}
                  onChange={(e) => setSecondMethod(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-600"
                >
                  <option value="">+ Split Payment (Optional)</option>
                  <option value="CASH">Cash</option>
                  <option value="BKASH">bKash</option>
                  <option value="NAGAD">Nagad</option>
                  <option value="BANK">Bank</option>
                  <option value="DUE">Remaining Due</option>
                </select>
                {secondMethod && (
                  <input
                    type="number"
                    min={0}
                    max={totalBdt}
                    value={secondAmountBdt}
                    onChange={(e) => setSecondAmountBdt(Number(e.target.value))}
                    placeholder="Split ৳"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-mono"
                  />
                )}
              </div>

              {payMethod === 'CASH' && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                  <span className="font-semibold text-slate-600">{t.pos.cashReceived}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      value={cashTenderedBdt}
                      onChange={(e) =>
                        setCashTenderedBdt(e.target.value ? Number(e.target.value) : '')
                      }
                      placeholder="৳"
                      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono"
                    />
                    {changeDueBdt > 0 && (
                      <span className="font-mono font-bold text-teal-700">
                        {t.pos.changeDue}: ৳{changeDueBdt.toFixed(0)}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-base font-extrabold text-slate-900">
                <span>Payable Total</span>
                <span className="font-mono text-teal-700 tabular-nums">
                  {formatBdt(bdtToPoisha(totalBdt))}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || cart.length === 0}
                className="w-full rounded-xl bg-teal-600 py-3 text-sm font-bold text-white transition hover:bg-teal-700 disabled:opacity-50"
              >
                {submitting ? 'Completing Sale...' : t.pos.completeSale}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Printable 80mm Thermal / A4 POS Receipt Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 print:static print:block print:bg-white print:p-0">
          <div className="print-receipt-80mm w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <div className="border-b border-dashed border-slate-400 pb-3 text-center">
              <h3 className="font-mono text-base font-extrabold">
                {receipt.orderNumber}
              </h3>
              <p className="text-xs text-slate-600">
                {receipt.customerName} · {receipt.customerPhone}
              </p>
              <p className="text-[11px] text-slate-400">
                {new Date(receipt.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="my-3 space-y-1.5 text-xs">
              {receipt.items.map((i, idx) => (
                <div key={idx} className="flex justify-between">
                  <span>
                    {i.title} × {i.quantity}
                  </span>
                  <span className="font-mono font-semibold">
                    {formatBdt(i.lineTotalPoisha)}
                  </span>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-slate-400 pt-2 text-sm font-extrabold">
              <div className="flex justify-between">
                <span>TOTAL</span>
                <span className="font-mono">{formatBdt(receipt.totalPoisha)}</span>
              </div>
              {BigInt(receipt.duePoisha) > 0n && (
                <div className="flex justify-between text-xs text-rose-600">
                  <span>DUE</span>
                  <span className="font-mono">{formatBdt(receipt.duePoisha)}</span>
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setReceipt(null)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print 80mm / A4
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
