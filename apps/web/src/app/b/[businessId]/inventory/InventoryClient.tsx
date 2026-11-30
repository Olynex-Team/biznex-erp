'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownCircle, Package, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface StockLevelRow {
  variantId: string;
  sku: string;
  variantName: string;
  product: { name: string; trackExpiry: boolean };
  quantityOnHand: number;
  quantityAllocated: number;
  quantityAvailable: number;
  quantityDamaged: number;
  avgUnitCostPoisha: string;
  inventoryValuePoisha: string;
  nearestExpiry?: string | null;
  isLowStock: boolean;
}

interface MovementRow {
  id: string;
  movementType: string;
  quantityDelta: number;
  balanceAfter: number;
  unitCostPoisha: string;
  totalCostPoisha: string;
  note?: string | null;
  createdAt: string;
  variant: { sku: string; product: { name: string } };
  batch?: { batchCode: string } | null;
}

interface ExpiryRiskResponse {
  summary: {
    totalTrackedBatches: number;
    expiredCount: number;
    critical30Count: number;
    warning60Count: number;
    watch90Count: number;
    expiredValuePoisha: string;
    critical30ValuePoisha: string;
    warning60ValuePoisha: string;
    watch90ValuePoisha: string;
  };
  items: Array<{
    batchId: string;
    batchCode: string;
    sourceType: string;
    sku: string;
    variantName: string;
    productName: string;
    warehouseName: string;
    remainingQuantity: number;
    unitCostPoisha: string;
    valuePoisha: string;
    expiresAt: string;
    daysToExpiry: number;
    bucket: 'EXPIRED' | 'CRITICAL_30D' | 'WARNING_60D' | 'WATCH_90D' | 'HEALTHY';
  }>;
}

export function InventoryClient({ businessId }: { businessId: string }) {
  const [levels, setLevels] = useState<StockLevelRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [expiryRisk, setExpiryRisk] = useState<ExpiryRiskResponse | null>(null);
  const [variantId, setVariantId] = useState('');
  const [quantity, setQuantity] = useState(50);
  const [unitCostBdt, setUnitCostBdt] = useState(440);
  const [batchCode, setBatchCode] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [creditAccountCode, setCreditAccountCode] = useState('2000');
  const [note, setNote] = useState('');
  const [adjAction, setAdjAction] = useState('DAMAGE_EXPIRY');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [lv, mv, exp] = await Promise.all([
        apiRequest<StockLevelRow[]>(`/businesses/${businessId}/inventory/levels`),
        apiRequest<{ items: MovementRow[] }>(
          `/businesses/${businessId}/inventory/movements?limit=30`,
        ),
        apiRequest<ExpiryRiskResponse>(
          `/businesses/${businessId}/inventory/expiry-risk`,
        ).catch(() => null),
      ]);
      setLevels(lv);
      setMovements(mv.items);
      setExpiryRisk(exp);
      if (!variantId && lv[0]) setVariantId(lv[0].variantId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load stock');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function handleReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!variantId) return toast.error('Select a SKU first');
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/inventory/receive`, {
        method: 'POST',
        body: {
          variantId,
          quantity: Number(quantity),
          unitCostBdt: Number(unitCostBdt),
          batchCode: batchCode || undefined,
          expiresAt: expiresAt || undefined,
          creditAccountCode,
          note: note || undefined,
        },
      });
      toast.success('Stock batch received & auto-posted to Double-Entry Ledger');
      setBatchCode('');
      setNote('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receive failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!variantId) return toast.error('Select a SKU first');
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/inventory/adjust`, {
        method: 'POST',
        body: {
          variantId,
          action: adjAction,
          quantity: Number(adjQty),
          reason: adjReason,
        },
      });
      toast.success('Stock adjustment recorded');
      setAdjReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Adjustment failed');
    } finally {
      setSubmitting(false);
    }
  }

  const totalInventoryValuation = levels.reduce(
    (s, l) => s + BigInt(l.inventoryValuePoisha),
    0n,
  );

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Receive Stock Form */}
          <form
            onSubmit={handleReceive}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7"
          >
            <div className="mb-3 flex items-center gap-2">
              <ArrowDownCircle className="h-4 w-4 text-teal-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Receive Stock Batch (GRN / Opening Stock)
              </h2>
            </div>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="mb-1 block font-semibold text-slate-700">
                  SKU / Variant *
                </span>
                <select
                  required
                  value={variantId}
                  onChange={(e) => setVariantId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">Select SKU...</option>
                  {levels.map((l) => (
                    <option key={l.variantId} value={l.variantId}>
                      {l.product.name} — {l.sku} ({l.variantName})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Quantity *
                </span>
                <input
                  type="number"
                  min={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Batch Unit Cost (৳) *
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={unitCostBdt}
                  onChange={(e) => setUnitCostBdt(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Funding / Credit Account
                </span>
                <select
                  value={creditAccountCode}
                  onChange={(e) => setCreditAccountCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="2000">2000 — Supplier Payable (Credit)</option>
                  <option value="1000">1000 — Cash in Hand</option>
                  <option value="1010">1010 — Bank Accounts</option>
                  <option value="3000">3000 — Owner Opening Capital</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Expiry Date (Optional FEFO)
                </span>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Batch Code (Auto if blank)
                </span>
                <input
                  value={batchCode}
                  onChange={(e) => setBatchCode(e.target.value)}
                  placeholder="BATCH-2026-11"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-700">
                  Note / Supplier
                </span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Supplier invoice #..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="mt-4 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              Receive Stock & Post Inventory Batch
            </button>
          </form>

          {/* Adjustment / Damage Form */}
          <form
            onSubmit={handleAdjust}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
          >
            <div className="mb-3 flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-amber-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Stock Adjustment / Damage Write-Off
              </h2>
            </div>
            <div className="space-y-3 text-xs">
              <select
                value={adjAction}
                onChange={(e) => setAdjAction(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
              >
                <option value="DAMAGE_EXPIRY">Damaged / Expired Write-Off</option>
                <option value="ADJUSTMENT_SUB">Audit Shortage (Subtract)</option>
                <option value="ADJUSTMENT_ADD">Audit Surplus (Add)</option>
              </select>
              <input
                type="number"
                min={1}
                required
                value={adjQty}
                onChange={(e) => setAdjQty(Number(e.target.value))}
                placeholder="Quantity"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Reason (required for audit log)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Record Stock Adjustment
              </button>
            </div>
          </form>
        </div>

        {/* Live Stock Levels Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-teal-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Real-Time Warehouse Stock Levels
              </h2>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 font-mono text-xs font-bold text-slate-900">
              Total Stock Valuation: {formatBdt(totalInventoryValuation)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Product / SKU</th>
                  <th className="py-2 pr-3 text-right">On Hand</th>
                  <th className="py-2 pr-3 text-right">Reserved</th>
                  <th className="py-2 pr-3 text-right">Available</th>
                  <th className="py-2 pr-3 text-right">Damaged</th>
                  <th className="py-2 pr-3 text-right">Avg Batch Cost</th>
                  <th className="py-2 text-right">Valuation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {levels.map((l) => (
                  <tr key={l.variantId}>
                    <td className="py-2.5 pr-3">
                      <p className="font-bold text-slate-900">{l.product.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {l.sku} · {l.variantName}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold">
                      {l.quantityOnHand}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-amber-700">
                      {l.quantityAllocated}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-teal-700">
                      {l.quantityAvailable}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-rose-600">
                      {l.quantityDamaged}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {formatBdt(l.avgUnitCostPoisha, { showDecimals: true })}
                    </td>
                    <td className="py-2.5 text-right font-mono font-bold text-slate-900">
                      {formatBdt(l.inventoryValuePoisha)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* FEFO Expiry Risk Monitor */}
        {expiryRisk && expiryRisk.summary.totalTrackedBatches > 0 && (
          <div className="rounded-xl border border-amber-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  FEFO Expiry Risk Monitor (Perishable Lots)
                </h2>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                  Expired: {expiryRisk.summary.expiredCount} ({formatBdt(expiryRisk.summary.expiredValuePoisha)})
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800">
                  &lt;30d: {expiryRisk.summary.critical30Count} ({formatBdt(expiryRisk.summary.critical30ValuePoisha)})
                </span>
                <span className="rounded-full bg-yellow-100 px-2.5 py-0.5 text-yellow-800">
                  30–60d: {expiryRisk.summary.warning60Count}
                </span>
                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-sky-800">
                  60–90d: {expiryRisk.summary.watch90Count}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Batch Code</th>
                    <th className="py-2 pr-3">Product / SKU</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3 text-right">Remaining</th>
                    <th className="py-2 pr-3 text-right">At-Risk Value</th>
                    <th className="py-2 pr-3">Expires On</th>
                    <th className="py-2">FEFO Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expiryRisk.items.slice(0, 20).map((b) => (
                    <tr key={b.batchId}>
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-800">
                        {b.batchCode}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="font-semibold text-slate-900">{b.productName}</span>{' '}
                        <span className="font-mono text-[11px] text-slate-500">({b.sku})</span>
                      </td>
                      <td className="py-2 pr-3 text-slate-600">{b.sourceType}</td>
                      <td className="py-2 pr-3 text-right font-mono font-bold">
                        {b.remainingQuantity}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">
                        {formatBdt(b.valuePoisha)}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-600">
                        {new Date(b.expiresAt).toLocaleDateString()}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            b.bucket === 'EXPIRED'
                              ? 'bg-rose-100 text-rose-800'
                              : b.bucket === 'CRITICAL_30D'
                                ? 'bg-amber-100 text-amber-800'
                                : b.bucket === 'WARNING_60D'
                                  ? 'bg-yellow-100 text-yellow-800'
                                  : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {b.daysToExpiry <= 0
                            ? `EXPIRED (${Math.abs(b.daysToExpiry)}d ago)`
                            : `${b.daysToExpiry}d left`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Append-Only Stock Movement Ledger */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-sm font-bold text-slate-900">
            Append-Only Stock Movement Ledger
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">SKU</th>
                  <th className="py-2 pr-3 text-right">Delta</th>
                  <th className="py-2 pr-3 text-right">Balance</th>
                  <th className="py-2 pr-3 text-right">Cost</th>
                  <th className="py-2 pr-3">Note</th>
                  <th className="py-2">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-slate-700">
                      {m.movementType}
                    </td>
                    <td className="py-2 pr-3 font-mono">{m.variant.sku}</td>
                    <td
                      className={`py-2 pr-3 text-right font-mono font-bold ${
                        m.quantityDelta >= 0 ? 'text-teal-700' : 'text-rose-600'
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {m.balanceAfter}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {formatBdt(m.totalCostPoisha)}
                    </td>
                    <td className="py-2 pr-3 text-slate-600">{m.note || '-'}</td>
                    <td className="py-2 text-slate-400">
                      {new Date(m.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
