'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface ShipmentRow {
  id: string;
  provider: string;
  consignmentId?: string | null;
  trackingCode?: string | null;
  trackingUrl?: string | null;
  providerStatus?: string | null;
  status: string;
  codAmountPoisha: string;
  deliveryFeePoisha: string;
  codFeePoisha: string;
  netReceivablePoisha: string;
  isCodSettled: boolean;
  deliveredAt?: string | null;
  isOverdue?: boolean;
  order: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
  };
}

interface ReturnInspectionRow {
  id: string;
  status: 'PENDING_INSPECTION' | 'COMPLETED';
  inspectionNote?: string | null;
  order: {
    id: string;
    orderNumber: string;
    customerName: string;
    items: Array<{
      id: string;
      variantId?: string | null;
      sku: string;
      title: string;
      quantity: number;
    }>;
  };
}

interface CodReconciliationData {
  overdueThresholdDays: number;
  overdueCount: number;
  pendingCount: number;
  totalPendingCodPoisha: string;
  totalExpectedNetPoisha: string;
  pendingShipments: ShipmentRow[];
  recentBatches: Array<{
    id: string;
    provider: string;
    referenceCode: string;
    consignmentCount: number;
    netReceivedPoisha: string;
    totalFeesDeductedPoisha: string;
    payoutDate: string;
  }>;
}

export function CouriersClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'SHIPMENTS' | 'RETURNS' | 'COD'>('SHIPMENTS');
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [returns, setReturns] = useState<ReturnInspectionRow[]>([]);
  const [cod, setCod] = useState<CodReconciliationData | null>(null);

  // COD settlement selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [settleProvider, setSettleProvider] = useState('STEADFAST');
  const [settleRef, setSettleRef] = useState('');
  const [netReceivedBdt, setNetReceivedBdt] = useState(0);
  const [settledAccount, setSettledAccount] = useState('1010');

  async function load() {
    try {
      const [sh, rt, cr] = await Promise.all([
        apiRequest<ShipmentRow[]>(
          `/businesses/${businessId}/couriers/shipments`,
        ),
        apiRequest<ReturnInspectionRow[]>(
          `/businesses/${businessId}/couriers/returns`,
        ),
        apiRequest<CodReconciliationData>(
          `/businesses/${businessId}/couriers/cod-reconciliation`,
        ).catch(() => null),
      ]);
      setShipments(sh);
      setReturns(rt);
      setCod(cr);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load courier data');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function syncOne(shipmentId: string) {
    try {
      const res = await apiRequest<{ skipped?: boolean; reason?: string }>(
        `/businesses/${businessId}/couriers/shipments/${shipmentId}/sync`,
        { method: 'POST' },
      );
      toast.info(res.skipped ? res.reason || 'Already up to date' : 'Live status synced');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync failed');
    }
  }

  async function inspectReturn(
    ins: ReturnInspectionRow,
    disposition: 'RESTOCK_ALL' | 'DAMAGE_ALL',
  ) {
    try {
      await apiRequest(
        `/businesses/${businessId}/couriers/returns/${ins.id}/complete`,
        {
          method: 'POST',
          body: {
            inspectionNote:
              disposition === 'RESTOCK_ALL'
                ? 'Passed warehouse QC — restocked to sellable inventory'
                : 'Arrived damaged/unusable — written off to Damaged Loss',
            decisions: ins.order.items.map((it) => ({
              orderItemId: it.id,
              variantId: it.variantId || undefined,
              restockableQty: disposition === 'RESTOCK_ALL' ? it.quantity : 0,
              damagedQty: disposition === 'DAMAGE_ALL' ? it.quantity : 0,
              wastageQty: 0,
            })),
          },
        },
      );
      toast.success('Return inspection completed & ledger updated!');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Inspection failed');
    }
  }

  async function handleSettleCod(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) {
      return toast.error('Select at least one delivered parcel to settle');
    }
    try {
      await apiRequest(
        `/businesses/${businessId}/couriers/cod-reconciliation/settle`,
        {
          method: 'POST',
          body: {
            provider: settleProvider,
            referenceCode: settleRef,
            shipmentIdentifiers: selectedIds,
            netReceivedBdt: Number(netReceivedBdt),
            settledAccountCode: settledAccount,
          },
        },
      );
      toast.success('COD Payout settled & posted to Double-Entry Ledger!');
      setSelectedIds([]);
      setSettleRef('');
      setNetReceivedBdt(0);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'COD settlement failed');
    }
  }

  function toggleCodSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  const pendingReturnsCount = returns.filter(
    (r) => r.status === 'PENDING_INSPECTION',
  ).length;

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('SHIPMENTS')}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
              tab === 'SHIPMENTS'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Shipments ({shipments.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('RETURNS')}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
              tab === 'RETURNS'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Gated Return Inspection ({pendingReturnsCount} pending)
          </button>
          <button
            type="button"
            onClick={() => setTab('COD')}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold ${
              tab === 'COD'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            COD Reconciliation ({cod?.pendingCount ?? 0} pending ·{' '}
            {cod?.overdueCount ?? 0} overdue)
          </button>
        </div>

        {/* Tab 1: Active Shipments */}
        {tab === 'SHIPMENTS' && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Order / Customer</th>
                  <th className="px-3 py-2.5">Courier / Tracking</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">COD / Fees</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shipments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      No courier shipments booked yet. Dispatch confirmed orders from the Orders page.
                    </td>
                  </tr>
                ) : (
                  shipments.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-mono font-bold text-slate-900">
                          {s.order.orderNumber}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {s.order.customerName} · {s.order.customerPhone}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                          {s.provider}
                        </span>
                        <div className="mt-1 flex items-center gap-1 font-mono text-[11px] text-teal-700">
                          <span>{s.trackingCode || '-'}</span>
                          {s.trackingUrl && (
                            <a
                              href={s.trackingUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white">
                          {s.status}
                        </span>
                        {s.isCodSettled && (
                          <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            COD PAID
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <p className="font-bold">{formatBdt(s.codAmountPoisha)}</p>
                        <p className="text-[10px] text-slate-500">
                          Fee: {formatBdt(BigInt(s.deliveryFeePoisha) + BigInt(s.codFeePoisha))}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => syncOne(s.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <RefreshCw className="h-3 w-3" /> Sync
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Gated Return Inspection */}
        {tab === 'RETURNS' && (
          <div className="space-y-3">
            {returns.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
                No returned parcels awaiting warehouse inspection.
              </div>
            ) : (
              returns.map((ins) => (
                <div
                  key={ins.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {ins.order.orderNumber}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          ins.status === 'PENDING_INSPECTION'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {ins.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {ins.order.customerName} · Items:{' '}
                      {ins.order.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                    </p>
                  </div>
                  {ins.status === 'PENDING_INSPECTION' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => inspectReturn(ins, 'RESTOCK_ALL')}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Good — Restock to Stock
                      </button>
                      <button
                        type="button"
                        onClick={() => inspectReturn(ins, 'DAMAGE_ALL')}
                        className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Damaged — Write Off Loss
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">
                      {ins.inspectionNote}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: COD Reconciliation & Missing Payment Alerts */}
        {tab === 'COD' && cod && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">Total Pending COD</p>
                  <p className="mt-1 font-mono text-xl font-extrabold text-slate-900">
                    {formatBdt(cod.totalPendingCodPoisha)}
                  </p>
                </div>
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                  <p className="text-xs text-teal-800">Expected Net Payout</p>
                  <p className="mt-1 font-mono text-xl font-extrabold text-teal-900">
                    {formatBdt(cod.totalExpectedNetPoisha)}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                  <p className="text-xs text-rose-700">
                    Overdue (&gt;{cod.overdueThresholdDays}d)
                  </p>
                  <p className="mt-1 font-mono text-xl font-extrabold text-rose-700">
                    {cod.overdueCount} parcels
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Select</th>
                      <th className="px-3 py-2">Order / Tracking</th>
                      <th className="px-3 py-2">Delivered</th>
                      <th className="px-3 py-2 text-right">Expected Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cod.pendingShipments.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(s.id)}
                            onChange={() => toggleCodSelect(s.id)}
                            className="h-4 w-4 accent-teal-600"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-mono font-bold">
                            {s.order.orderNumber} ({s.provider})
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {s.trackingCode}
                          </p>
                        </td>
                        <td className="px-3 py-2">
                          {s.isOverdue && (
                            <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              <AlertTriangle className="h-3 w-3" /> OVERDUE
                            </span>
                          )}
                          <span className="block text-[11px] text-slate-500">
                            {s.deliveredAt
                              ? new Date(s.deliveredAt).toLocaleDateString()
                              : '-'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold">
                          {formatBdt(s.netReceivablePoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <form
              onSubmit={handleSettleCod}
              className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
            >
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Settle Selected COD Payout ({selectedIds.length})
              </h3>
              <div className="space-y-3 text-xs">
                <select
                  value={settleProvider}
                  onChange={(e) => setSettleProvider(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
                >
                  <option value="STEADFAST">Steadfast</option>
                  <option value="PATHAO">Pathao</option>
                  <option value="REDX">RedX</option>
                  <option value="MANUAL">Manual Rider</option>
                </select>
                <input
                  required
                  value={settleRef}
                  onChange={(e) => setSettleRef(e.target.value)}
                  placeholder="Payout Statement / Bank Trx Ref *"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={netReceivedBdt}
                  onChange={(e) => setNetReceivedBdt(Number(e.target.value))}
                  placeholder="Actual Net BDT Received in Bank/Cash *"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
                <select
                  value={settledAccount}
                  onChange={(e) => setSettledAccount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="1010">1010 — Bank Accounts</option>
                  <option value="1000">1000 — Cash in Hand</option>
                  <option value="1020">1020 — bKash / Nagad MFS</option>
                </select>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-teal-600 py-2.5 font-semibold text-white hover:bg-teal-700"
                >
                  Settle Payout & Post Ledger
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
