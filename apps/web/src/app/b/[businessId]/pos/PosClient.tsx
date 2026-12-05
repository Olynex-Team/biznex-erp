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
import { bdtToPoisha, formatBdt, formatStockQty } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { AppSelect, Badge, Button, Input, PageHeader } from '@/components/ui';
import { useLocale } from '@/i18n/LocaleProvider';
import { apiRequest } from '@/lib/api';

interface PosVariant {
  id: string;
  sku: string;
  barcode?: string | null;
  variantName: string;
  posPricePoisha: string;
  retailPricePoisha: string;
  stockUnit?: string;
  quantityScale?: number;
  quantityAvailable: number;
  displayQuantityAvailable?: number;
  product: { name: string; category?: string | null; isBundle: boolean; itemType?: string };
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
      const qs = new URLSearchParams({ channel: 'POS' });
      if (q && q.trim()) qs.set('q', q.trim());
      const res = await apiRequest<PosVariant[]>(
        `/businesses/${businessId}/catalog/variants/search?${qs.toString()}`,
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
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-muted-foreground">
                  {t.pos.heldCarts}:
                </span>
                {parkedCarts.map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => resumeParked(p)}
                    className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <PlayCircle className="h-4 w-4" />
                    {p.label} ({p.items.length})
                  </Button>
                ))}
              </div>
            ) : undefined
          }
        />

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Product Picker */}
          <div className="space-y-4 lg:col-span-7">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={query}
                onKeyDown={handleSearchKeyDown}
                onChange={(e) => {
                  setQuery(e.target.value);
                  searchCatalog(e.target.value);
                }}
                placeholder={t.pos.scanPlaceholder}
                className="h-11 rounded-xl pl-9 shadow-xs"
              />
            </div>

            {categories.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <Button
                    key={cat}
                    type="button"
                    size="sm"
                    variant={categoryFilter === cat ? 'default' : 'outline'}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat}
                  </Button>
                ))}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleVariants.map((v) => (
                <Button
                  key={v.id}
                  type="button"
                  variant="outline"
                  onClick={() => addToCart(v)}
                  className="h-auto flex-col items-stretch justify-between rounded-xl border-border bg-card p-3.5 text-left shadow-xs hover:border-teal-500 hover:bg-teal-50/30 dark:hover:bg-teal-950/20"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-muted-foreground">
                      {v.sku}
                    </span>
                    <Badge variant={v.quantityAvailable > 0 ? 'success' : 'destructive'}>
                      Stock:{' '}
                      {formatStockQty(
                        v.quantityAvailable,
                        v.stockUnit || 'pcs',
                        v.quantityScale || 1,
                      )}
                    </Badge>
                  </div>
                  <p className="mt-2 line-clamp-2 whitespace-normal text-sm font-bold text-foreground">
                    {v.product.name}
                  </p>
                  <p className="text-sm text-muted-foreground">{v.variantName}</p>
                  <p className="mt-2 font-mono text-base font-extrabold text-teal-700 tabular-nums dark:text-teal-400">
                    {formatBdt(v.posPricePoisha || v.retailPricePoisha)}
                  </p>
                </Button>
              ))}
            </div>
          </div>

          {/* Right: Counter Cart & Split Payment */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeCheckout();
            }}
            className="h-fit rounded-2xl border border-border bg-card p-5 shadow-xs lg:col-span-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-teal-600" />
                <h2 className="text-base font-bold text-foreground">
                  Counter Cart ({cart.length})
                </h2>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={holdCurrentCart}
                disabled={cart.length === 0}
              >
                <PauseCircle className="h-4 w-4" /> {t.pos.holdCart}
              </Button>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2.5">
              <Input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
              />
              <Input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Phone (optional)"
                className="font-mono"
              />
            </div>

            <div className="max-h-64 space-y-2.5 overflow-y-auto border-y border-border py-3">
              {cart.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Tap products or scan barcode (F2) to start sale
                </p>
              ) : (
                cart.map((c) => (
                  <div
                    key={c.variant.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold text-foreground">
                        {c.variant.product.name}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 font-mono text-sm text-muted-foreground">
                        <span>৳</span>
                        <Input
                          type="number"
                          min={0}
                          value={c.unitPriceBdt}
                          onChange={(e) =>
                            updateItemPrice(c.variant.id, Number(e.target.value))
                          }
                          className="h-8 w-20 px-2 py-1 text-right font-mono text-sm"
                        />
                        <span>× {c.quantity}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => updateQty(c.variant.id, -1)}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <span className="w-7 text-center font-mono font-bold text-foreground">
                        {c.quantity}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => updateQty(c.variant.id, 1)}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => updateQty(c.variant.id, -c.quantity)}
                        className="text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-3 space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium text-muted-foreground">Discount (৳)</span>
                <Input
                  type="number"
                  min={0}
                  value={discountBdt}
                  onChange={(e) => setDiscountBdt(Number(e.target.value))}
                  className="h-9 w-28 text-right font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <AppSelect
                  value={payMethod}
                  onValueChange={setPayMethod}
                  options={[
                    { value: 'CASH', label: 'Cash (1000)' },
                    { value: 'BKASH', label: 'bKash (1020)' },
                    { value: 'NAGAD', label: 'Nagad (1020)' },
                    { value: 'BANK', label: 'Bank / Card (1010)' },
                    { value: 'DUE', label: 'Customer Due (1110)' },
                  ]}
                />
                <div className="flex items-center justify-end rounded-lg bg-muted/60 px-3 py-2 font-mono font-bold text-foreground">
                  ৳{primaryAmountBdt.toFixed(0)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <AppSelect
                  value={secondMethod}
                  onValueChange={setSecondMethod}
                  options={[
                    { value: '', label: '+ Split Payment (Optional)' },
                    { value: 'CASH', label: 'Cash' },
                    { value: 'BKASH', label: 'bKash' },
                    { value: 'NAGAD', label: 'Nagad' },
                    { value: 'BANK', label: 'Bank' },
                    { value: 'DUE', label: 'Remaining Due' },
                  ]}
                />
                {secondMethod && (
                  <Input
                    type="number"
                    min={0}
                    max={totalBdt}
                    value={secondAmountBdt}
                    onChange={(e) => setSecondAmountBdt(Number(e.target.value))}
                    placeholder="Split ৳"
                    className="text-right font-mono"
                  />
                )}
              </div>

              {payMethod === 'CASH' && (
                <div className="space-y-2 rounded-xl bg-muted/60 px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-muted-foreground">{t.pos.cashReceived}</span>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={0}
                        value={cashTenderedBdt}
                        onChange={(e) =>
                          setCashTenderedBdt(e.target.value ? Number(e.target.value) : '')
                        }
                        placeholder="৳"
                        className="h-9 w-28 text-right font-mono"
                      />
                      {changeDueBdt > 0 && (
                        <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                          {t.pos.changeDue}: ৳{changeDueBdt.toFixed(0)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setCashTenderedBdt(Math.ceil(primaryAmountBdt))}
                    >
                      Exact (৳{Math.ceil(primaryAmountBdt)})
                    </Button>
                    {[100, 500, 1000, 2000].map((amt) => (
                      <Button
                        key={amt}
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          setCashTenderedBdt((prev) => Number(prev || 0) + amt)
                        }
                        className="font-mono"
                      >
                        +৳{amt}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-border pt-3 text-base font-extrabold text-foreground">
                <span>Payable Total</span>
                <span className="font-mono text-lg text-teal-700 tabular-nums dark:text-teal-400">
                  {formatBdt(bdtToPoisha(totalBdt))}
                </span>
              </div>

              <Button
                type="submit"
                variant="brand"
                size="lg"
                disabled={submitting || cart.length === 0}
                className="w-full"
              >
                {submitting ? 'Completing Sale...' : t.pos.completeSale}
              </Button>
            </div>
          </form>
        </div>
      </div>

      {/* Printable 80mm Thermal / A4 POS Receipt Modal */}
      {receipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 print:static print:block print:bg-white print:p-0">
          <div className="print-receipt-80mm w-full max-w-sm rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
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
              <Button type="button" variant="outline" size="sm" onClick={() => setReceipt(null)}>
                Close
              </Button>
              <Button type="button" size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print 80mm / A4
              </Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
