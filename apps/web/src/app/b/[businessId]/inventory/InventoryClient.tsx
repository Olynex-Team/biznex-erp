'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowRightLeft,
  Building,
  ClipboardCheck,
  Download,
  History,
  Package,
  PlusCircle,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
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
  warehouses?: Array<{
    warehouseId: string;
    quantityOnHand: number;
    quantityAllocated: number;
    warehouse: { id: string; name: string; code: string };
  }>;
}

interface WarehouseRow {
  id: string;
  name: string;
  code: string;
  address?: string | null;
  isDefault: boolean;
  skuCount: number;
  totalOnHand: number;
  totalAllocated: number;
  totalAvailable: number;
  totalDamaged: number;
  valuationPoisha: string;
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
  warehouse?: { name: string; code: string } | null;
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

type InventoryTab = 'LEVELS' | 'WAREHOUSES' | 'AUDIT' | 'EXPIRY' | 'LEDGER';

export function InventoryClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<InventoryTab>('LEVELS');
  const [levels, setLevels] = useState<StockLevelRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [expiryRisk, setExpiryRisk] = useState<ExpiryRiskResponse | null>(null);
  const [search, setSearch] = useState('');

  // SlideOvers: Receive & Adjust
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [variantId, setVariantId] = useState('');
  const [whId, setWhId] = useState('');
  const [quantity, setQuantity] = useState(50);
  const [unitCostBdt, setUnitCostBdt] = useState(440);
  const [batchCode, setBatchCode] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [creditAccountCode, setCreditAccountCode] = useState('2000');
  const [note, setNote] = useState('');
  const [adjAction, setAdjAction] = useState('DAMAGE_EXPIRY');
  const [adjQty, setAdjQty] = useState(1);
  const [adjReason, setAdjReason] = useState('');

  // Warehouse Create & Transfer modals
  const [newWhOpen, setNewWhOpen] = useState(false);
  const [whName, setWhName] = useState('');
  const [whCode, setWhCode] = useState('');
  const [whAddress, setWhAddress] = useState('');

  const [transferOpen, setTransferOpen] = useState(false);
  const [fromWhId, setFromWhId] = useState('');
  const [toWhId, setToWhId] = useState('');
  const [transferVarId, setTransferVarId] = useState('');
  const [transferQty, setTransferQty] = useState(5);
  const [transferNote, setTransferNote] = useState('');

  // Cycle-Count Audit state
  const [auditWhId, setAuditWhId] = useState('');
  const [auditReason, setAuditReason] = useState('Monthly physical stock count');
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [lv, wh, mv, exp] = await Promise.all([
        apiRequest<StockLevelRow[]>(`/businesses/${businessId}/inventory/levels`),
        apiRequest<WarehouseRow[]>(`/businesses/${businessId}/inventory/warehouses`),
        apiRequest<{ items: MovementRow[] }>(
          `/businesses/${businessId}/inventory/movements?limit=60`,
        ),
        apiRequest<ExpiryRiskResponse>(
          `/businesses/${businessId}/inventory/expiry-risk`,
        ).catch(() => null),
      ]);
      setLevels(lv);
      setWarehouses(wh);
      setMovements(mv.items);
      setExpiryRisk(exp);
      if (!variantId && lv[0]) setVariantId(lv[0].variantId);
      if (!transferVarId && lv[0]) setTransferVarId(lv[0].variantId);
      if (!whId && wh[0]) setWhId(wh[0].id);
      if (!auditWhId && wh[0]) setAuditWhId(wh[0].id);
      if (!fromWhId && wh[0]) setFromWhId(wh[0].id);
      if (!toWhId && wh[1]) setToWhId(wh[1].id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load stock');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  const filteredLevels = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return levels;
    return levels.filter(
      (l) =>
        l.sku.toLowerCase().includes(q) ||
        l.product.name.toLowerCase().includes(q) ||
        l.variantName.toLowerCase().includes(q),
    );
  }, [levels, search]);

  const totalInventoryValuation = useMemo(
    () => levels.reduce((s, l) => s + BigInt(l.inventoryValuePoisha), 0n),
    [levels],
  );
  const lowStockCount = useMemo(
    () => levels.filter((l) => l.isLowStock).length,
    [levels],
  );

  const expiryChartData = useMemo(() => {
    if (!expiryRisk) return [];
    const s = expiryRisk.summary;
    return [
      { bucket: 'Expired', value: Math.round(poishaToBdt(s.expiredValuePoisha)), count: s.expiredCount },
      { bucket: '< 30 Days', value: Math.round(poishaToBdt(s.critical30ValuePoisha)), count: s.critical30Count },
      { bucket: '30–60 Days', value: Math.round(poishaToBdt(s.warning60ValuePoisha)), count: s.warning60Count },
      { bucket: '60–90 Days', value: Math.round(poishaToBdt(s.watch90ValuePoisha)), count: s.watch90Count },
    ];
  }, [expiryRisk]);

  async function handleReceive(e: React.FormEvent) {
    e.preventDefault();
    if (!variantId) return toast.error('Select a SKU first');
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/inventory/receive`, {
        method: 'POST',
        body: {
          variantId,
          warehouseId: whId || undefined,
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
      setReceiveOpen(false);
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
          warehouseId: whId || undefined,
          action: adjAction,
          quantity: Number(adjQty),
          reason: adjReason,
        },
      });
      toast.success('Stock adjustment recorded');
      setAdjReason('');
      setAdjustOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Adjustment failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateWarehouse(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/inventory/warehouses`, {
        method: 'POST',
        body: { name: whName, code: whCode, address: whAddress || undefined },
      });
      toast.success(`Warehouse "${whName}" created`);
      setWhName('');
      setWhCode('');
      setWhAddress('');
      setNewWhOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Warehouse creation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/inventory/transfers`, {
        method: 'POST',
        body: {
          fromWarehouseId: fromWhId,
          toWarehouseId: toWhId,
          variantId: transferVarId,
          quantity: Number(transferQty),
          note: transferNote || undefined,
        },
      });
      toast.success('Inter-warehouse stock transfer completed');
      setTransferNote('');
      setTransferOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Transfer failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitAudit(e: React.FormEvent) {
    e.preventDefault();
    const counts = Object.entries(countedMap).map(([vId, countedQuantity]) => ({
      variantId: vId,
      countedQuantity,
    }));
    if (counts.length === 0) {
      return toast.error('Enter counted quantity for at least one SKU');
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        adjustedSkus: number;
        totalSurplusQty: number;
        totalShortageQty: number;
      }>(`/businesses/${businessId}/inventory/stock-audit`, {
        method: 'POST',
        body: { warehouseId: auditWhId || undefined, reason: auditReason, counts },
      });
      toast.success(
        `Cycle audit posted: ${res.adjustedSkus} SKU(s) adjusted (+${res.totalSurplusQty} / -${res.totalShortageQty})`,
      );
      setCountedMap({});
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cycle audit failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Multi-Warehouse Stock & FEFO Ledger"
          subtitle="Real-time FIFO/FEFO batch valuation, inter-warehouse transfers, cycle-count audits & expiry monitor"
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'inventory-levels.csv',
                    ['SKU', 'Product', 'Variant', 'On Hand', 'Reserved', 'Available', 'Damaged', 'Avg Cost (BDT)', 'Valuation (BDT)'],
                    levels.map((l) => [
                      l.sku,
                      l.product.name,
                      l.variantName,
                      l.quantityOnHand,
                      l.quantityAllocated,
                      l.quantityAvailable,
                      l.quantityDamaged,
                      poishaToBdt(l.avgUnitCostPoisha),
                      poishaToBdt(l.inventoryValuePoisha),
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => setAdjustOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" /> Adjust / Damage
              </button>
              <button
                type="button"
                onClick={() => setReceiveOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <ArrowDownCircle className="h-4 w-4" /> Receive Stock Batch
              </button>
            </>
          }
        />

        {/* KPI Strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Total Stock Valuation"
            value={formatBdt(totalInventoryValuation)}
            icon={Package}
            tone="teal"
          />
          <KpiCard
            label="Active Warehouses"
            value={warehouses.length}
            icon={Building}
            sub={`${levels.length} physical SKUs tracked`}
          />
          <KpiCard
            label="Low-Stock SKUs"
            value={lowStockCount}
            icon={AlertTriangle}
            tone={lowStockCount > 0 ? 'rose' : 'default'}
          />
          <KpiCard
            label="Expiring Lots (<30d)"
            value={
              (expiryRisk?.summary.expiredCount ?? 0) +
              (expiryRisk?.summary.critical30Count ?? 0)
            }
            icon={AlertTriangle}
            tone={
              (expiryRisk?.summary.expiredCount ?? 0) +
                (expiryRisk?.summary.critical30Count ?? 0) >
              0
                ? 'amber'
                : 'default'
            }
          />
        </div>

        {/* Workspace Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['LEVELS', 'Stock Levels', Package],
              ['WAREHOUSES', `Warehouses & Transfers (${warehouses.length})`, Building],
              ['AUDIT', 'Cycle-Count Audit', ClipboardCheck],
              ['EXPIRY', 'FEFO Expiry Risk', AlertTriangle],
              ['LEDGER', 'Movement Ledger', History],
            ] as Array<[InventoryTab, string, React.ComponentType<{ className?: string }>]>
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                tab === key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* TAB 1: STOCK LEVELS */}
        {tab === 'LEVELS' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by SKU or product name..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Product / SKU</th>
                    <th className="px-3 py-2.5 text-right">On Hand</th>
                    <th className="px-3 py-2.5 text-right">Reserved</th>
                    <th className="px-3 py-2.5 text-right">Available</th>
                    <th className="px-3 py-2.5 text-right">Damaged</th>
                    <th className="px-3 py-2.5 text-right">Avg Batch Cost</th>
                    <th className="px-3 py-2.5 text-right">Valuation</th>
                    <th className="px-3 py-2.5 text-right">Quick</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLevels.map((l) => (
                    <tr key={l.variantId} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900">{l.product.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {l.sku} · {l.variantName}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">
                        {l.quantityOnHand}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                        {l.quantityAllocated}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-teal-700">
                        {l.quantityAvailable}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-rose-600">
                        {l.quantityDamaged}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {formatBdt(l.avgUnitCostPoisha, { showDecimals: true })}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                        {formatBdt(l.inventoryValuePoisha)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setVariantId(l.variantId);
                            setReceiveOpen(true);
                          }}
                          className="rounded border border-slate-200 px-2 py-1 text-[10px] font-semibold text-teal-700 hover:bg-teal-50"
                        >
                          + Receive
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: MULTI-WAREHOUSE & INTER-WAREHOUSE TRANSFERS */}
        {tab === 'WAREHOUSES' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Create factory stores, Dhaka dark-stores, or showroom hubs and transfer batches preserving FIFO/FEFO unit cost.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTransferOpen(true)}
                  disabled={warehouses.length < 2}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer Stock
                </button>
                <button
                  type="button"
                  onClick={() => setNewWhOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <PlusCircle className="h-3.5 w-3.5" /> New Warehouse
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {warehouses.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {w.code}
                      </span>
                      <h3 className="mt-1.5 text-sm font-bold text-slate-900">{w.name}</h3>
                      <p className="text-[11px] text-slate-500">
                        {w.address || 'No street address specified'}
                      </p>
                    </div>
                    {w.isDefault && (
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                        PRIMARY
                      </span>
                    )}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                    <div>
                      <span className="text-slate-500">SKUs</span>
                      <p className="font-mono font-bold">{w.skuCount}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Available</span>
                      <p className="font-mono font-bold text-teal-700">{w.totalAvailable}</p>
                    </div>
                    <div>
                      <span className="text-slate-500">Valuation</span>
                      <p className="font-mono font-bold text-slate-900">
                        {formatBdt(w.valuationPoisha)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: PHYSICAL CYCLE-COUNT AUDIT */}
        {tab === 'AUDIT' && (
          <form
            onSubmit={handleSubmitAudit}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap gap-3 text-xs">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Warehouse to Audit</span>
                  <select
                    value={auditWhId}
                    onChange={(e) => setAuditWhId(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 font-semibold"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Audit Reason / Session Note *</span>
                  <input
                    required
                    value={auditReason}
                    onChange={(e) => setAuditReason(e.target.value)}
                    className="min-w-64 rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {submitting ? 'Posting...' : 'Post Physical Variances & Ledger'}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Product / SKU</th>
                    <th className="px-3 py-2 text-right">System On-Hand</th>
                    <th className="px-3 py-2 text-right">Physical Counted</th>
                    <th className="px-3 py-2 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {levels.map((l) => {
                    const whStock =
                      l.warehouses?.find((w) => w.warehouseId === auditWhId)?.quantityOnHand ?? 0;
                    const counted = countedMap[l.variantId];
                    const diff = counted !== undefined ? counted - whStock : 0;
                    return (
                      <tr key={l.variantId}>
                        <td className="px-3 py-2">
                          <span className="font-bold text-slate-900">{l.product.name}</span>{' '}
                          <span className="font-mono text-[11px] text-slate-500">({l.sku})</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{whStock}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            placeholder={String(whStock)}
                            value={counted ?? ''}
                            onChange={(e) =>
                              setCountedMap((prev) => {
                                if (e.target.value === '') {
                                  const next = { ...prev };
                                  delete next[l.variantId];
                                  return next;
                                }
                                return { ...prev, [l.variantId]: Number(e.target.value) };
                              })
                            }
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-mono"
                          />
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-bold ${
                            diff > 0
                              ? 'text-teal-700'
                              : diff < 0
                                ? 'text-rose-600'
                                : 'text-slate-400'
                          }`}
                        >
                          {counted === undefined ? '-' : diff > 0 ? `+${diff}` : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </form>
        )}

        {/* TAB 4: FEFO EXPIRY RISK */}
        {tab === 'EXPIRY' && (
          <div className="space-y-4">
            {!expiryRisk || expiryRisk.summary.totalTrackedBatches === 0 ? (
              <EmptyState
                icon={AlertTriangle}
                title="No perishable expiry-tracked lots in stock"
                description="Enable Track FEFO Expiry on products and specify an expiry date when receiving stock or recording production yield."
              />
            ) : (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">
                    At-Risk Inventory Value by FEFO Expiry Bucket (BDT)
                  </h3>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={expiryChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`} />
                        <Bar dataKey="value" name="At-Risk Value (৳)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Batch Code</th>
                        <th className="py-2 pr-3">Product / SKU</th>
                        <th className="py-2 pr-3">Warehouse</th>
                        <th className="py-2 pr-3 text-right">Remaining</th>
                        <th className="py-2 pr-3 text-right">At-Risk Value</th>
                        <th className="py-2 pr-3">Expires</th>
                        <th className="py-2">Bucket</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {expiryRisk.items.map((b) => (
                        <tr key={b.batchId}>
                          <td className="py-2 pr-3 font-mono font-bold">{b.batchCode}</td>
                          <td className="py-2 pr-3">
                            <strong>{b.productName}</strong> ({b.sku})
                          </td>
                          <td className="py-2 pr-3 text-slate-600">{b.warehouseName}</td>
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
                            <StatusBadge
                              status={b.bucket}
                              label={
                                b.daysToExpiry <= 0
                                  ? `EXPIRED (${Math.abs(b.daysToExpiry)}d)`
                                  : `${b.daysToExpiry}d left`
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 5: APPEND-ONLY MOVEMENT LEDGER */}
        {tab === 'LEDGER' && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Warehouse</th>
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
                      <td className="py-2 pr-3 font-mono text-slate-500">
                        {m.warehouse?.code || '-'}
                      </td>
                      <td className="py-2 pr-3 font-mono">{m.variant.sku}</td>
                      <td
                        className={`py-2 pr-3 text-right font-mono font-bold ${
                          m.quantityDelta >= 0 ? 'text-teal-700' : 'text-rose-600'
                        }`}
                      >
                        {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{m.balanceAfter}</td>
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
        )}
      </div>

      {/* Receive Stock Batch SlideOver */}
      <SlideOver
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        title="Receive Stock Batch (GRN / Opening)"
        subtitle="Creates immutable FIFO/FEFO batch cost & posts balanced Double-Entry journal"
      >
        <form onSubmit={handleReceive} className="space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">SKU / Variant *</span>
            <select
              required
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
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
            <span className="mb-1 block font-semibold text-slate-700">Warehouse</span>
            <select
              value={whId}
              onChange={(e) => setWhId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            >
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Quantity *</span>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Unit Cost (৳) *</span>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={unitCostBdt}
                onChange={(e) => setUnitCostBdt(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">Funding / Credit Account</span>
            <select
              value={creditAccountCode}
              onChange={(e) => setCreditAccountCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="2000">2000 — Supplier Payable (Credit)</option>
              <option value="1000">1000 — Cash in Hand</option>
              <option value="1010">1010 — Bank Accounts</option>
              <option value="3000">3000 — Owner Opening Capital</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Expiry Date (FEFO)</span>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Batch Code</span>
              <input
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                placeholder="Auto if blank"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
          </div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Supplier invoice / reference note"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReceiveOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white"
            >
              Receive &amp; Post Batch
            </button>
          </div>
        </form>
      </SlideOver>

      {/* Stock Adjustment / Write-off SlideOver */}
      <SlideOver
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Stock Adjustment / Damage Write-Off"
        subtitle="Posts shrinkage or damage expense journal automatically"
      >
        <form onSubmit={handleAdjust} className="space-y-3 text-xs">
          <select
            required
            value={variantId}
            onChange={(e) => setVariantId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          >
            {levels.map((l) => (
              <option key={l.variantId} value={l.variantId}>
                {l.product.name} — {l.sku}
              </option>
            ))}
          </select>
          <select
            value={adjAction}
            onChange={(e) => setAdjAction(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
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
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
          <input
            required
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Reason (required for audit log)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white"
            >
              Record Adjustment
            </button>
          </div>
        </form>
      </SlideOver>

      {/* New Warehouse Modal */}
      <Modal
        open={newWhOpen}
        onClose={() => setNewWhOpen(false)}
        title="Create Warehouse / Dark-Store Hub"
        size="sm"
      >
        <form onSubmit={handleCreateWarehouse} className="space-y-3 text-xs">
          <input
            required
            value={whName}
            onChange={(e) => setWhName(e.target.value)}
            placeholder="Warehouse Name (e.g., Dhaka Mirpur Hub) *"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <input
            required
            value={whCode}
            onChange={(e) => setWhCode(e.target.value.toUpperCase())}
            placeholder="Code (e.g., DHK-WH2) *"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
          />
          <input
            value={whAddress}
            onChange={(e) => setWhAddress(e.target.value)}
            placeholder="Address (optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setNewWhOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white"
            >
              Create Warehouse
            </button>
          </div>
        </form>
      </Modal>

      {/* Inter-Warehouse Stock Transfer Modal */}
      <Modal
        open={transferOpen}
        onClose={() => setTransferOpen(false)}
        title="Inter-Warehouse Stock Transfer"
        subtitle="Moves stock atomically while preserving weighted FIFO/FEFO batch unit cost"
        size="md"
      >
        <form onSubmit={handleTransfer} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">From Warehouse *</span>
              <select
                required
                value={fromWhId}
                onChange={(e) => setFromWhId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">To Warehouse *</span>
              <select
                required
                value={toWhId}
                onChange={(e) => setToWhId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <select
            required
            value={transferVarId}
            onChange={(e) => setTransferVarId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          >
            {levels.map((l) => (
              <option key={l.variantId} value={l.variantId}>
                {l.product.name} ({l.sku})
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            required
            value={transferQty}
            onChange={(e) => setTransferQty(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
          <input
            value={transferNote}
            onChange={(e) => setTransferNote(e.target.value)}
            placeholder="Transfer challan / driver note (optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTransferOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white"
            >
              Execute Transfer
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
