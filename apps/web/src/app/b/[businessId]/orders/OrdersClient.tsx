'use client';

import React, { useEffect, useState } from 'react';
import {
  PlusCircle,
  Printer,
  Search,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface OrderRow {
  id: string;
  orderNumber: string;
  source: string;
  status: string;
  customerName: string;
  customerPhone: string;
  normalizedPhone: string;
  customerAddress: string;
  totalPoisha: string;
  codAmountPoisha: string;
  fraudStatus: 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED';
  fraudSuccessRatePct?: number | null;
  fraudTotalParcels?: number | null;
  isDuplicateFlagged: boolean;
  createdAt: string;
  items: Array<{
    id: string;
    sku: string;
    title: string;
    quantity: number;
    unitPricePoisha: string;
    lineTotalPoisha: string;
  }>;
  shipment?: {
    id: string;
    provider: string;
    trackingCode?: string | null;
    trackingUrl?: string | null;
    status: string;
  } | null;
}

interface VariantOption {
  id: string;
  sku: string;
  variantName: string;
  retailPricePoisha: string;
  quantityAvailable: number;
  product: { name: string };
}

interface AbandonedRow {
  id: string;
  customerName?: string | null;
  phone: string;
  address?: string | null;
  status: string;
  createdAt: string;
}

const STATUS_TABS = [
  'ALL',
  'PENDING',
  'FOLLOW_UP',
  'CONFIRMED',
  'PACKING',
  'DISPATCHED',
  'DELIVERED',
  'RETURNED',
  'CANCELLED',
];

export function OrdersClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'ORDERS' | 'ABANDONED'>('ORDERS');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [funnelCounts, setFunnelCounts] = useState<Record<string, number>>({});
  const [abandoned, setAbandoned] = useState<AbandonedRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [dispatchOrder, setDispatchOrder] = useState<OrderRow | null>(null);
  const [printOrder, setPrintOrder] = useState<OrderRow | null>(null);

  // Manual order form state
  const [mSource, setMSource] = useState('WHATSAPP');
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mVariantId, setMVariantId] = useState('');
  const [mQty, setMQty] = useState(1);
  const [mPriceBdt, setMPriceBdt] = useState(1100);
  const [mDeliveryBdt, setMDeliveryBdt] = useState(120);
  const [mAdvanceBdt, setMAdvanceBdt] = useState(0);

  // Dispatch modal state
  const [dProvider, setDProvider] = useState('STEADFAST');
  const [dFeeBdt, setDFeeBdt] = useState(100);

  async function load() {
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        dateFilter,
        ...(search ? { search } : {}),
      });
      const [ordRes, abRes, varRes] = await Promise.all([
        apiRequest<{ items: OrderRow[]; funnelCounts: Record<string, number> }>(
          `/businesses/${businessId}/orders?${qs.toString()}`,
        ),
        apiRequest<AbandonedRow[]>(`/businesses/${businessId}/orders/abandoned`),
        apiRequest<VariantOption[]>(
          `/businesses/${businessId}/catalog/variants/search`,
        ),
      ]);
      setOrders(ordRes.items);
      setFunnelCounts(ordRes.funnelCounts || {});
      setAbandoned(abRes);
      setVariants(varRes);
      if (!mVariantId && varRes[0]) {
        setMVariantId(varRes[0].id);
        setMPriceBdt(Number(varRes[0].retailPricePoisha) / 100);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load orders');
    }
  }

  useEffect(() => {
    load();
  }, [businessId, statusFilter, dateFilter]);

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    const chosen = variants.find((v) => v.id === mVariantId);
    try {
      await apiRequest(`/businesses/${businessId}/orders`, {
        method: 'POST',
        body: {
          source: mSource,
          customerName: mName,
          customerPhone: mPhone,
          customerAddress: mAddress,
          deliveryChargeBdt: Number(mDeliveryBdt),
          advancePaidBdt: Number(mAdvanceBdt),
          items: [
            {
              variantId: chosen?.id,
              sku: chosen?.sku || 'CUSTOM',
              title: chosen?.product.name || 'Manual Order Item',
              quantity: Number(mQty),
              unitPriceBdt: Number(mPriceBdt),
            },
          ],
        },
      });
      toast.success('Manual order created');
      setShowManual(false);
      setMName('');
      setMPhone('');
      setMAddress('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Order creation failed');
    }
  }

  async function changeStatus(orderId: string, status: string) {
    try {
      await apiRequest(`/businesses/${businessId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      toast.success(`Order marked ${status}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  async function runFraudCheck(phone: string) {
    try {
      const res = await apiRequest<{
        riskStatus: string;
        totalParcels: number;
        successRatePct: number | null;
        providerNote?: string | null;
      }>(
        `/businesses/${businessId}/couriers/fraud-check/${encodeURIComponent(phone)}?force=true`,
      );
      toast.info(
        `Fraud Status: ${res.riskStatus} (${res.totalParcels} parcels, ${res.successRatePct ?? 'N/A'}% success)${res.providerNote ? ` · ${res.providerNote}` : ''}`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fraud check failed');
    }
  }

  async function handleDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!dispatchOrder) return;
    try {
      const res = await apiRequest<{ trackingCode: string; provider: string }>(
        `/businesses/${businessId}/orders/${dispatchOrder.id}/dispatch`,
        {
          method: 'POST',
          body: {
            provider: dProvider,
            estimatedDeliveryFeeBdt: Number(dFeeBdt),
          },
        },
      );
      toast.success(`Dispatched via ${res.provider} (${res.trackingCode})`);
      setDispatchOrder(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Courier dispatch failed');
    }
  }

  async function convertAbandoned(id: string) {
    try {
      await apiRequest(
        `/businesses/${businessId}/orders/abandoned/${id}/convert`,
        { method: 'POST' },
      );
      toast.success('Converted abandoned checkout into an active order');
      setTab('ORDERS');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Conversion failed');
    }
  }

  const fraudBadge = (o: OrderRow) => {
    const style =
      o.fraudStatus === 'BLOCKED'
        ? 'bg-rose-600 text-white'
        : o.fraudStatus === 'RISK'
          ? 'bg-rose-100 text-rose-800'
          : o.fraudStatus === 'WARNING'
            ? 'bg-amber-100 text-amber-800'
            : 'bg-emerald-50 text-emerald-700';
    return (
      <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${style}`}>
        {o.fraudStatus}
        {o.fraudSuccessRatePct != null ? ` ${o.fraudSuccessRatePct}%` : ''}
      </span>
    );
  };

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-4">
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('ORDERS')}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
                tab === 'ORDERS'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              Omnichannel Orders
            </button>
            <button
              type="button"
              onClick={() => setTab('ABANDONED')}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
                tab === 'ABANDONED'
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              Abandoned Recovery ({abandoned.filter((a) => a.status === 'NEW').length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowManual(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <PlusCircle className="h-4 w-4" />
            New Manual Order (WhatsApp/Phone)
          </button>
        </div>

        {tab === 'ORDERS' ? (
          <>
            {/* Status Funnel Tabs */}
            <div className="flex flex-wrap gap-1.5">
              {STATUS_TABS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    statusFilter === s
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s} {s !== 'ALL' && funnelCounts[s] ? `(${funnelCounts[s]})` : ''}
                </button>
              ))}
            </div>

            {/* Search & Date Filters */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') load();
                  }}
                  placeholder="Search Order #, Phone, Customer, Tracking..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Dates</option>
                <option value="TODAY">Today (Dhaka)</option>
                <option value="YESTERDAY">Yesterday</option>
                <option value="LAST7DAYS">Last 7 Days</option>
                <option value="THIS_MONTH">This Month</option>
              </select>
              <button
                type="button"
                onClick={load}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Filter
              </button>
            </div>

            {/* Orders Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Order / Source</th>
                    <th className="px-3 py-2.5 font-semibold">Customer & Address</th>
                    <th className="px-3 py-2.5 font-semibold">Fraud Guard</th>
                    <th className="px-3 py-2.5 font-semibold">Items</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total / COD</th>
                    <th className="px-3 py-2.5 font-semibold">Status / Courier</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No orders match your filter. Create a manual order or connect your website API!
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3">
                          <p className="font-mono font-bold text-slate-900">
                            {o.orderNumber}
                          </p>
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {o.source}
                          </span>
                          {o.isDuplicateFlagged && (
                            <span className="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              DUP 24h
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 max-w-[220px]">
                          <p className="font-bold text-slate-900">{o.customerName}</p>
                          <p className="font-mono text-slate-700">{o.normalizedPhone}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {o.customerAddress}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            {fraudBadge(o)}
                            <button
                              type="button"
                              onClick={() => runFraudCheck(o.normalizedPhone)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 hover:underline"
                            >
                              <ShieldCheck className="h-3 w-3" /> Check BDCourier
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {o.items.map((it) => (
                            <p key={it.id} className="text-[11px] text-slate-700">
                              {it.title} × <strong>{it.quantity}</strong>
                            </p>
                          ))}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          <p className="font-bold text-slate-900">
                            {formatBdt(o.totalPoisha)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            COD: {formatBdt(o.codAmountPoisha)}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <span className="inline-block rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                            {o.status}
                          </span>
                          {o.shipment?.trackingCode && (
                            <p className="mt-1 font-mono text-[10px] text-teal-700">
                              {o.shipment.provider}: {o.shipment.trackingCode}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {o.status === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => changeStatus(o.id, 'CONFIRMED')}
                                className="rounded bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white"
                              >
                                Confirm
                              </button>
                            )}
                            {(o.status === 'CONFIRMED' || o.status === 'PACKING') &&
                              !o.shipment?.trackingCode && (
                                <button
                                  type="button"
                                  onClick={() => setDispatchOrder(o)}
                                  className="inline-flex items-center gap-1 rounded bg-teal-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  <Truck className="h-3 w-3" /> Dispatch
                                </button>
                              )}
                            {o.status === 'DISPATCHED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => changeStatus(o.id, 'DELIVERED')}
                                  className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  Delivered
                                </button>
                                <button
                                  type="button"
                                  onClick={() => changeStatus(o.id, 'RETURNED')}
                                  className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  Returned
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => setPrintOrder(o)}
                              className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                              title="Print Invoice / Thermal Sticker"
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
          </>
        ) : (
          /* Abandoned Recovery Table */
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {abandoned.map((ab) => (
                  <tr key={ab.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold">{ab.phone}</td>
                    <td className="py-2.5 pr-3">
                      {ab.customerName || 'Unknown'} · {ab.address || '-'}
                    </td>
                    <td className="py-2.5 pr-3">{ab.status}</td>
                    <td className="py-2.5 text-right">
                      {ab.status !== 'CONVERTED' && (
                        <button
                          type="button"
                          onClick={() => convertAbandoned(ab.id)}
                          className="rounded bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Convert to Order
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual Order Modal */}
      {showManual && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCreateManual}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Create Manual Courier Order
              </h3>
              <button type="button" onClick={() => setShowManual(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <select
                value={mSource}
                onChange={(e) => setMSource(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="WHATSAPP">WhatsApp</option>
                <option value="MESSENGER">Messenger</option>
                <option value="FACEBOOK">Facebook Comment</option>
                <option value="PHONE">Phone Call</option>
                <option value="WHOLESALE_B2B">Wholesale / Dealer</option>
              </select>
              <input
                required
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                placeholder="Phone (017XXXXXXXX) *"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                required
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Customer Name *"
                className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
              />
              <input
                required
                value={mAddress}
                onChange={(e) => setMAddress(e.target.value)}
                placeholder="Full Delivery Address (Bangla or English) *"
                className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
              />
              <select
                value={mVariantId}
                onChange={(e) => {
                  setMVariantId(e.target.value);
                  const found = variants.find((v) => v.id === e.target.value);
                  if (found) setMPriceBdt(Number(found.retailPricePoisha) / 100);
                }}
                className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
              >
                <option value="">Select Catalog SKU...</option>
                {variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.product.name} ({v.sku}) — Avail: {v.quantityAvailable}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                value={mQty}
                onChange={(e) => setMQty(Number(e.target.value))}
                placeholder="Qty"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                type="number"
                min={0}
                value={mPriceBdt}
                onChange={(e) => setMPriceBdt(Number(e.target.value))}
                placeholder="Unit Price (৳)"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                type="number"
                min={0}
                value={mDeliveryBdt}
                onChange={(e) => setMDeliveryBdt(Number(e.target.value))}
                placeholder="Delivery Charge (৳)"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
              <input
                type="number"
                min={0}
                value={mAdvanceBdt}
                onChange={(e) => setMAdvanceBdt(Number(e.target.value))}
                placeholder="Advance Paid (৳)"
                className="rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManual(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Save Order
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Courier Dispatch Modal */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleDispatch}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Dispatch {dispatchOrder.orderNumber} to Courier
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {dispatchOrder.customerName} · {dispatchOrder.normalizedPhone} · COD:{' '}
              {formatBdt(dispatchOrder.codAmountPoisha)}
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <select
                value={dProvider}
                onChange={(e) => setDProvider(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
              >
                <option value="STEADFAST">Steadfast Courier</option>
                <option value="PATHAO">Pathao Courier</option>
                <option value="REDX">RedX Courier</option>
                <option value="MANUAL">Manual / Own Rider</option>
              </select>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Estimated Courier Delivery Fee (৳)
                </span>
                <input
                  type="number"
                  min={0}
                  value={dFeeBdt}
                  onChange={(e) => setDFeeBdt(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Book & Deduct Stock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bangla-Safe Printable Shipping Sticker / Invoice Modal */}
      {printOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="border-b-2 border-slate-900 pb-3">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-lg font-extrabold">
                  {printOrder.orderNumber}
                </h3>
                <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                  COD: {formatBdt(printOrder.codAmountPoisha)}
                </span>
              </div>
              {printOrder.shipment?.trackingCode && (
                <p className="mt-1 font-mono text-xs">
                  {printOrder.shipment.provider} Tracking:{' '}
                  <strong>{printOrder.shipment.trackingCode}</strong>
                </p>
              )}
            </div>
            <div className="my-3 text-sm">
              <p className="font-bold">{printOrder.customerName}</p>
              <p className="font-mono">{printOrder.normalizedPhone}</p>
              <p className="mt-1 text-xs text-slate-700">
                {printOrder.customerAddress}
              </p>
            </div>
            <div className="border-t border-slate-200 pt-2 text-xs">
              {printOrder.items.map((it) => (
                <div key={it.id} className="flex justify-between py-1">
                  <span>
                    {it.title} × {it.quantity}
                  </span>
                  <span className="font-mono font-semibold">
                    {formatBdt(it.lineTotalPoisha)}
                  </span>
                </div>
              ))}
              <div className="mt-2 flex justify-between border-t border-slate-900 pt-2 text-sm font-extrabold">
                <span>Total</span>
                <span className="font-mono">{formatBdt(printOrder.totalPoisha)}</span>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print Label / Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
