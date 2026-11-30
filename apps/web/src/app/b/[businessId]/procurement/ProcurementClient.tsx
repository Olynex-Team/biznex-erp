'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Globe,
  PackageCheck,
  Plus,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { PageHeader, exportToCsv } from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  country: string;
  currency: 'BDT' | 'USD' | 'CNY';
  openingPayablePoisha: string;
  totalBilledPoisha: string;
  totalPaidPoisha: string;
  outstandingPayablePoisha: string;
  poCount: number;
}

interface PoItemRow {
  id: string;
  variantId: string;
  quantityOrdered: number;
  quantityReceived: number;
  qcRejectedQuantity: number;
  unitPriceForeignCents: number;
  unitPriceBdtPoisha: string;
  allocatedLandedPerUnitPoisha: string;
  finalLandedUnitCostPoisha: string;
  variant: { sku: string; variantName: string; product: { name: string } };
}

interface PoRow {
  id: string;
  poNumber: string;
  status: string;
  currency: 'BDT' | 'USD' | 'CNY';
  exchangeRatePoisha: number;
  subtotalBdtPoisha: string;
  freightCostPoisha: string;
  customsDutyPoisha: string;
  localCarryingPoisha: string;
  otherLandedPoisha: string;
  totalLandedCostPoisha: string;
  landedAllocationMethod: string;
  paidPoisha: string;
  createdAt: string;
  supplier: { id: string; code: string; name: string; country: string };
  items: PoItemRow[];
  grns: Array<{ id: string; grnNumber: string; receivedQuantity: number; rejectedQuantity: number }>;
}

interface PriceHistoryRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  latestUnitCostPoisha: string;
  previousUnitCostPoisha: string | null;
  priceChangePct: number | null;
  history: Array<{
    poNumber: string;
    supplierName: string;
    currency: string;
    date: string;
    finalLandedUnitCostPoisha: string;
  }>;
}

interface VariantOption {
  id: string;
  sku: string;
  productName: string;
  variantName: string;
}

export function ProcurementClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'POS' | 'SUPPLIERS' | 'HISTORY'>('POS');
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [history, setHistory] = useState<PriceHistoryRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // New Supplier form
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCountry, setSupCountry] = useState('Bangladesh');
  const [supCurrency, setSupCurrency] = useState<'BDT' | 'USD' | 'CNY'>('BDT');
  const [supOpeningBdt, setSupOpeningBdt] = useState(0);

  // Supplier payment inline
  const [paySupplier, setPaySupplier] = useState<SupplierRow | null>(null);
  const [payAmountBdt, setPayAmountBdt] = useState('');
  const [payAccount, setPayAccount] = useState('1010');
  const [payRef, setPayRef] = useState('');

  // New Purchase Order form
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poCurrency, setPoCurrency] = useState<'BDT' | 'USD' | 'CNY'>('BDT');
  const [poRate, setPoRate] = useState(1);
  const [freightBdt, setFreightBdt] = useState(0);
  const [customsBdt, setCustomsBdt] = useState(0);
  const [carryingBdt, setCarryingBdt] = useState(0);
  const [allocMethod, setAllocMethod] = useState<'VALUE' | 'WEIGHT' | 'QUANTITY'>('VALUE');
  const [landedPayAcct, setLandedPayAcct] = useState('1010');
  const [poItems, setPoItems] = useState<
    Array<{ variantId: string; quantityOrdered: number; unitPriceForeign: number; weightGrams: number; expiresAt: string }>
  >([{ variantId: '', quantityOrdered: 100, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' }]);

  // Receive GRN modal
  const [receivingPo, setReceivingPo] = useState<PoRow | null>(null);
  const [grnAccount, setGrnAccount] = useState('1220');
  const [grnLines, setGrnLines] = useState<
    Record<string, { passed: number; rejected: number; expiresAt: string }>
  >({});

  async function load() {
    try {
      const [s, p, h, products] = await Promise.all([
        apiRequest<SupplierRow[]>(`/businesses/${businessId}/procurement/suppliers`),
        apiRequest<PoRow[]>(`/businesses/${businessId}/procurement/purchase-orders`),
        apiRequest<PriceHistoryRow[]>(`/businesses/${businessId}/procurement/price-history`),
        apiRequest<Array<{ name: string; variants: Array<{ id: string; sku: string; variantName: string }> }>>(
          `/businesses/${businessId}/catalog/products`,
        ),
      ]);
      setSuppliers(s);
      setPos(p);
      setHistory(h);
      const flat: VariantOption[] = [];
      for (const prod of products) {
        for (const v of prod.variants) {
          flat.push({ id: v.id, sku: v.sku, productName: prod.name, variantName: v.variantName });
        }
      }
      setVariants(flat);
      if (!poSupplierId && s[0]) setPoSupplierId(s[0].id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load procurement data');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/procurement/suppliers`, {
        method: 'POST',
        body: {
          name: supName,
          phone: supPhone || undefined,
          country: supCountry,
          currency: supCurrency,
          openingPayableBdt: Number(supOpeningBdt || 0),
        },
      });
      toast.success('Supplier registered');
      setSupName('');
      setSupPhone('');
      setSupOpeningBdt(0);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to register supplier');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paySupplier) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/procurement/suppliers/${paySupplier.id}/payments`,
        {
          method: 'POST',
          body: {
            amountBdt: Number(payAmountBdt),
            paymentAccountCode: payAccount,
            referenceNo: payRef || undefined,
          },
        },
      );
      toast.success('Supplier payment posted (Dr 2000 AP / Cr Cash/Bank)');
      setPaySupplier(null);
      setPayAmountBdt('');
      setPayRef('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Payment failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    const valid = poItems.filter((i) => i.variantId);
    if (!poSupplierId || valid.length === 0) {
      return toast.error('Select a supplier and at least one SKU.');
    }
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/procurement/purchase-orders`, {
        method: 'POST',
        body: {
          supplierId: poSupplierId,
          currency: poCurrency,
          exchangeRateBdt: poCurrency === 'BDT' ? 1 : Number(poRate),
          freightCostBdt: Number(freightBdt || 0),
          customsDutyBdt: Number(customsBdt || 0),
          localCarryingBdt: Number(carryingBdt || 0),
          landedAllocationMethod: allocMethod,
          landedPaymentAccount: landedPayAcct,
          items: valid.map((i) => ({
            variantId: i.variantId,
            quantityOrdered: Number(i.quantityOrdered),
            unitPriceForeign: Number(i.unitPriceForeign),
            weightGrams: Number(i.weightGrams || 0),
            expiresAt: i.expiresAt || undefined,
          })),
        },
      });
      toast.success('Purchase Order created with allocated Landed Unit Costs');
      setFreightBdt(0);
      setCustomsBdt(0);
      setCarryingBdt(0);
      setPoItems([{ variantId: '', quantityOrdered: 100, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' }]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create PO');
    } finally {
      setSubmitting(false);
    }
  }

  function openReceiveGrn(po: PoRow) {
    setReceivingPo(po);
    const map: Record<string, { passed: number; rejected: number; expiresAt: string }> = {};
    for (const item of po.items) {
      const rem = Math.max(
        0,
        item.quantityOrdered - item.quantityReceived - item.qcRejectedQuantity,
      );
      map[item.id] = { passed: rem, rejected: 0, expiresAt: '' };
    }
    setGrnLines(map);
  }

  async function handleSubmitGrn(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPo) return;
    setSubmitting(true);
    try {
      const items = Object.entries(grnLines).map(([purchaseOrderItemId, v]) => ({
        purchaseOrderItemId,
        qcPassedQty: Number(v.passed || 0),
        qcRejectedQty: Number(v.rejected || 0),
        expiresAt: v.expiresAt || undefined,
      }));
      await apiRequest(
        `/businesses/${businessId}/procurement/purchase-orders/${receivingPo.id}/receive`,
        {
          method: 'POST',
          body: {
            inventoryAccountCode: grnAccount,
            items,
          },
        },
      );
      toast.success('GRN posted: StockBatches stamped with Landed Cost & Ledger balanced!');
      setReceivingPo(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'GRN posting failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Procurement, Suppliers, GRN & Import Landed Costing"
          subtitle="Local BDT & Import (CNY/USD) Purchase Orders · Freight/Customs allocation · QC Receiving · Supplier Ledger"
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'purchase-orders.csv',
                    ['PO #', 'Supplier', 'Country', 'Currency', 'Status', 'Subtotal (BDT)', 'Landed Total (BDT)'],
                    pos.map((p) => [
                      p.poNumber,
                      p.supplier.name,
                      p.supplier.country,
                      p.currency,
                      p.status,
                      poishaToBdt(p.subtotalBdtPoisha),
                      poishaToBdt(p.totalLandedCostPoisha),
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <div className="flex gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
                {(['POS', 'SUPPLIERS', 'HISTORY'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTab(t)}
                    className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                      tab === t ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {t === 'POS'
                      ? `Purchase Orders (${pos.length})`
                      : t === 'SUPPLIERS'
                        ? `Suppliers & AP (${suppliers.length})`
                        : `Price Inflation (${history.length})`}
                  </button>
                ))}
              </div>
            </>
          }
        />

        {tab === 'POS' && (
          <>
            {/* Create PO Form */}
            <form
              onSubmit={handleCreatePo}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="mb-3 flex items-center gap-2">
                <Globe className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Create Purchase Order (Local BDT or Cross-Border Import CNY/USD)
                </h3>
              </div>

              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
                <label className="block lg:col-span-2">
                  <span className="mb-1 block font-semibold">Supplier *</span>
                  <select
                    required
                    value={poSupplierId}
                    onChange={(e) => {
                      setPoSupplierId(e.target.value);
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      if (sup) {
                        setPoCurrency(sup.currency);
                        setPoRate(sup.currency === 'CNY' ? 17.5 : sup.currency === 'USD' ? 122 : 1);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Select supplier (add one in Suppliers tab)...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.country} · {s.currency})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold">Currency</span>
                  <select
                    value={poCurrency}
                    onChange={(e) => {
                      const c = e.target.value as 'BDT' | 'USD' | 'CNY';
                      setPoCurrency(c);
                      setPoRate(c === 'CNY' ? 17.5 : c === 'USD' ? 122 : 1);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="BDT">BDT (৳)</option>
                    <option value="CNY">CNY (¥ 1688/China)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold">FX Rate (৳ / 1 {poCurrency})</span>
                  <input
                    type="number"
                    step="0.01"
                    min={0.01}
                    disabled={poCurrency === 'BDT'}
                    value={poRate}
                    onChange={(e) => setPoRate(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold">Landed Split Method</span>
                  <select
                    value={allocMethod}
                    onChange={(e) =>
                      setAllocMethod(e.target.value as 'VALUE' | 'WEIGHT' | 'QUANTITY')
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="VALUE">By Value (৳)</option>
                    <option value="WEIGHT">By Weight (g)</option>
                    <option value="QUANTITY">By Quantity</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold">Freight/Customs Paid By</span>
                  <select
                    value={landedPayAcct}
                    onChange={(e) => setLandedPayAcct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="1010">1010 Bank</option>
                    <option value="1000">1000 Cash</option>
                    <option value="2000">2000 Supplier AP</option>
                  </select>
                </label>
              </div>

              {/* Landed Cost Add-Ons */}
              <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">
                    Air/Sea Freight (৳ BDT)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={freightBdt}
                    onChange={(e) => setFreightBdt(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">
                    Customs / CNF Duty (৳ BDT)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={customsBdt}
                    onChange={(e) => setCustomsBdt(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-600">
                    Local Carrying / Transport (৳ BDT)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={carryingBdt}
                    onChange={(e) => setCarryingBdt(Number(e.target.value))}
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </label>
              </div>

              {/* PO Line Items */}
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">PO Line Items</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPoItems((prev) => [
                        ...prev,
                        { variantId: '', quantityOrdered: 50, unitPriceForeign: 100, weightGrams: 0, expiresAt: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add SKU Line
                  </button>
                </div>
                {poItems.map((line, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <select
                      required
                      value={line.variantId}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, variantId: e.target.value } : l)),
                        )
                      }
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 sm:col-span-5"
                    >
                      <option value="">Select SKU / Raw Material...</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.productName} ({v.sku} · {v.variantName})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={line.quantityOrdered}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantityOrdered: Number(e.target.value) } : l,
                          ),
                        )
                      }
                      placeholder="Qty"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={line.unitPriceForeign}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, unitPriceForeign: Number(e.target.value) } : l,
                          ),
                        )
                      }
                      placeholder={`Price (${poCurrency})`}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
                    />
                    <input
                      type="number"
                      min={0}
                      value={line.weightGrams}
                      onChange={(e) =>
                        setPoItems((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, weightGrams: Number(e.target.value) } : l,
                          ),
                        )
                      }
                      placeholder="Weight (g)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 sm:col-span-2"
                    />
                    <div className="flex items-center justify-end sm:col-span-1">
                      {poItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPoItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                >
                  Create Purchase Order
                </button>
              </div>
            </form>

            {/* Receive GRN QC Panel */}
            {receivingPo && (
              <form
                onSubmit={handleSubmitGrn}
                className="rounded-xl border-2 border-teal-500 bg-teal-50/40 p-5 shadow-sm"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="h-4 w-4 text-teal-700" />
                    <h3 className="text-sm font-bold text-teal-950">
                      Goods Receipt Note (GRN) & Receiving QC — {receivingPo.poNumber}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-700">Stock Bucket:</span>
                    <select
                      value={grnAccount}
                      onChange={(e) => setGrnAccount(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1"
                    >
                      <option value="1220">1220 Finished Goods</option>
                      <option value="1200">1200 Raw Materials</option>
                      <option value="1230">1230 Packaging</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setReceivingPo(null)}
                      className="ml-2 font-semibold text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  {receivingPo.items.map((item) => {
                    const rem = Math.max(
                      0,
                      item.quantityOrdered - item.quantityReceived - item.qcRejectedQuantity,
                    );
                    const state = grnLines[item.id] || { passed: rem, rejected: 0, expiresAt: '' };
                    return (
                      <div
                        key={item.id}
                        className="grid items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12"
                      >
                        <div className="sm:col-span-5">
                          <p className="font-bold text-slate-900">
                            {item.variant.product.name} ({item.variant.sku})
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Remaining: {rem} · Landed Unit Cost:{' '}
                            <strong className="font-mono text-teal-700">
                              {formatBdt(item.finalLandedUnitCostPoisha, { showDecimals: true })}
                            </strong>
                          </p>
                        </div>
                        <label className="sm:col-span-2">
                          <span className="block text-[10px] font-semibold text-slate-500">
                            QC Passed
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={rem}
                            value={state.passed}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, passed: Number(e.target.value) },
                              }))
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1"
                          />
                        </label>
                        <label className="sm:col-span-2">
                          <span className="block text-[10px] font-semibold text-rose-600">
                            QC Rejected
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={rem}
                            value={state.rejected}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, rejected: Number(e.target.value) },
                              }))
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1"
                          />
                        </label>
                        <label className="sm:col-span-3">
                          <span className="block text-[10px] font-semibold text-slate-500">
                            FEFO Expiry (optional)
                          </span>
                          <input
                            type="date"
                            value={state.expiresAt}
                            onChange={(e) =>
                              setGrnLines((prev) => ({
                                ...prev,
                                [item.id]: { ...state, expiresAt: e.target.value },
                              }))
                            }
                            className="w-full rounded border border-slate-300 px-2 py-1"
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-4 flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Post GRN & Receive Landed Batches
                  </button>
                </div>
              </form>
            )}

            {/* PO Table */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">Purchase Orders</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">PO # / Supplier</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Currency / FX</th>
                      <th className="py-2 pr-3 text-right">Goods Subtotal</th>
                      <th className="py-2 pr-3 text-right">Landed Add-Ons</th>
                      <th className="py-2 pr-3 text-right">Total Landed</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pos.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No Purchase Orders yet.
                        </td>
                      </tr>
                    ) : (
                      pos.map((po) => {
                        const addon =
                          BigInt(po.freightCostPoisha) +
                          BigInt(po.customsDutyPoisha) +
                          BigInt(po.localCarryingPoisha) +
                          BigInt(po.otherLandedPoisha);
                        return (
                          <tr key={po.id}>
                            <td className="py-2.5 pr-3">
                              <p className="font-mono font-bold text-slate-900">{po.poNumber}</p>
                              <p className="text-[11px] text-slate-500">
                                {po.supplier.name} · {po.items.length} SKU(s)
                              </p>
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  po.status === 'RECEIVED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : po.status === 'PARTIAL_RECEIVED'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-sky-100 text-sky-800'
                                }`}
                              >
                                {po.status}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-slate-600">
                              {po.currency} @ ৳{(po.exchangeRatePoisha / 100).toFixed(2)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono">
                              {formatBdt(po.subtotalBdtPoisha)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono text-amber-700">
                              +{formatBdt(addon)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono font-extrabold text-slate-900">
                              {formatBdt(po.totalLandedCostPoisha)}
                            </td>
                            <td className="py-2.5 text-right">
                              {po.status !== 'RECEIVED' && po.status !== 'CANCELLED' && (
                                <button
                                  type="button"
                                  onClick={() => openReceiveGrn(po)}
                                  className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                                >
                                  Receive GRN
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {tab === 'SUPPLIERS' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateSupplier}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
            >
              <h3 className="mb-3 text-sm font-bold text-slate-900">Register Supplier</h3>
              <div className="space-y-3 text-xs">
                <input
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="Supplier / Factory Name *"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="Phone / WeChat / WhatsApp"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={supCountry}
                    onChange={(e) => setSupCountry(e.target.value)}
                    placeholder="Country"
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <select
                    value={supCurrency}
                    onChange={(e) =>
                      setSupCurrency(e.target.value as 'BDT' | 'USD' | 'CNY')
                    }
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="BDT">BDT</option>
                    <option value="CNY">CNY (China)</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
                <label className="block">
                  <span className="mb-1 block font-semibold">Opening Payable (৳)</span>
                  <input
                    type="number"
                    min={0}
                    value={supOpeningBdt}
                    onChange={(e) => setSupOpeningBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-slate-900 py-2.5 font-bold text-white hover:bg-slate-800"
                >
                  Save Supplier
                </button>
              </div>
            </form>

            <div className="space-y-4 lg:col-span-8">
              {paySupplier && (
                <form
                  onSubmit={handleRecordPayment}
                  className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-teal-500 bg-teal-50/50 p-4 text-xs"
                >
                  <Wallet className="h-4 w-4 text-teal-700" />
                  <span className="font-bold">Pay {paySupplier.name}:</span>
                  <input
                    required
                    type="number"
                    min={1}
                    step="0.01"
                    value={payAmountBdt}
                    onChange={(e) => setPayAmountBdt(e.target.value)}
                    placeholder="Amount (৳)"
                    className="w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <select
                    value={payAccount}
                    onChange={(e) => setPayAccount(e.target.value)}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value="1010">1010 Bank</option>
                    <option value="1000">1000 Cash</option>
                    <option value="1020">1020 MFS</option>
                  </select>
                  <input
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Ref / Trx ID"
                    className="w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-teal-600 px-4 py-1.5 font-bold text-white"
                  >
                    Post Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaySupplier(null)}
                    className="text-slate-500"
                  >
                    Cancel
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="mb-3 text-sm font-bold text-slate-900">
                  Supplier Accounts Payable Ledger
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Supplier</th>
                        <th className="py-2 pr-3 text-right">Billed (GRNs)</th>
                        <th className="py-2 pr-3 text-right">Paid</th>
                        <th className="py-2 pr-3 text-right">Outstanding AP</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {suppliers.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-3">
                            <p className="font-bold text-slate-900">{s.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {s.code} · {s.country} ({s.currency})
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {formatBdt(s.totalBilledPoisha)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono text-teal-700">
                            {formatBdt(s.totalPaidPoisha)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold text-rose-700">
                            {formatBdt(s.outstandingPayablePoisha)}
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setPaySupplier(s)}
                              className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              Record Payment
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'HISTORY' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-teal-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Raw Material & Import Landed Cost Inflation Tracker
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Product / SKU</th>
                    <th className="py-2 pr-3 text-right">Latest Landed Cost</th>
                    <th className="py-2 pr-3 text-right">Previous Cost</th>
                    <th className="py-2 pr-3 text-right">Inflation / Delta</th>
                    <th className="py-2">Recent POs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((h) => (
                    <tr key={h.variantId}>
                      <td className="py-2.5 pr-3">
                        <p className="font-bold text-slate-900">{h.productName}</p>
                        <p className="font-mono text-[11px] text-slate-500">{h.sku}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-slate-900">
                        {formatBdt(h.latestUnitCostPoisha, { showDecimals: true })}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-slate-500">
                        {h.previousUnitCostPoisha
                          ? formatBdt(h.previousUnitCostPoisha, { showDecimals: true })
                          : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold">
                        {h.priceChangePct !== null ? (
                          <span
                            className={
                              h.priceChangePct > 0 ? 'text-rose-600' : 'text-emerald-700'
                            }
                          >
                            {h.priceChangePct > 0 ? '+' : ''}
                            {h.priceChangePct.toFixed(2)}%
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 text-[11px] text-slate-500">
                        {h.history
                          .slice(0, 3)
                          .map((x) => `${x.poNumber} (${formatBdt(x.finalLandedUnitCostPoisha)})`)
                          .join(' → ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
