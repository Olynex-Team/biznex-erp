'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Factory,
  Layers,
  Play,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { PageHeader, exportToCsv } from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface VariantOption {
  id: string;
  sku: string;
  variantName: string;
  productName: string;
}

interface EmployeeOption {
  id: string;
  employeeCode: string;
  fullName: string;
  pieceRatePoisha: string;
}

interface BomRow {
  id: string;
  versionCode: string;
  title: string;
  outputBatchSize: number;
  defaultLabourPerUnitPoisha: string;
  defaultOverheadPerUnitPoisha: string;
  defaultShelfLifeDays?: number | null;
  isActive: boolean;
  outputVariant: {
    id: string;
    sku: string;
    variantName: string;
    product: { name: string };
  };
  components: Array<{
    id: string;
    quantityPerBatch: number;
    unitLabel: string;
    scrapPct: number;
    isPackaging: boolean;
    componentVariant: {
      id: string;
      sku: string;
      variantName: string;
      defaultCostPoisha: string;
      product: { name: string };
    };
  }>;
  _count: { productionOrders: number };
}

interface ProductionOrderRow {
  id: string;
  orderNumber: string;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  plannedQuantity: number;
  goodYieldQuantity: number;
  scrapQuantity: number;
  rawMaterialCostPoisha: string;
  packagingCostPoisha: string;
  directLabourPoisha: string;
  overheadPoisha: string;
  scrapLossPoisha: string;
  totalBatchCostPoisha: string;
  actualUnitCostPoisha: string;
  pieceRatePoisha: string;
  expiresAt?: string | null;
  createdAt: string;
  bomVersion?: {
    versionCode: string;
    title: string;
    defaultShelfLifeDays?: number | null;
  } | null;
  outputVariant: {
    sku: string;
    variantName: string;
    product: { name: string };
  };
  outputBatch?: { batchCode: string; expiresAt?: string | null } | null;
  assignedEmployee?: { fullName: string; employeeCode: string } | null;
  consumptions: Array<{
    id: string;
    plannedQuantity: number;
    actualConsumedQty: number;
    isPackaging: boolean;
    totalCostPoisha: string;
    variant: { sku: string; variantName: string; product: { name: string } };
  }>;
}

export function ProductionClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'ORDERS' | 'BOMS'>('ORDERS');
  const [boms, setBoms] = useState<BomRow[]>([]);
  const [orders, setOrders] = useState<ProductionOrderRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);

  // New Production Order form
  const [selBomId, setSelBomId] = useState('');
  const [selOutputVariantId, setSelOutputVariantId] = useState('');
  const [plannedQty, setPlannedQty] = useState(100);
  const [assignedEmpId, setAssignedEmpId] = useState('');
  const [pieceRateBdt, setPieceRateBdt] = useState('');
  const [runNote, setRunNote] = useState('');

  // Complete Run modal/inline state
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [goodYieldQty, setGoodYieldQty] = useState(100);
  const [scrapQty, setScrapQty] = useState(0);
  const [directLabourBdt, setDirectLabourBdt] = useState('');
  const [overheadBdt, setOverheadBdt] = useState('');
  const [abnormalScrapBdt, setAbnormalScrapBdt] = useState('0');
  const [expiresAt, setExpiresAt] = useState('');

  // New BOM form
  const [bomOutputVariantId, setBomOutputVariantId] = useState('');
  const [bomVersionCode, setBomVersionCode] = useState('v1.0');
  const [bomTitle, setBomTitle] = useState('');
  const [bomBatchSize, setBomBatchSize] = useState(10);
  const [bomLabourBdt, setBomLabourBdt] = useState(25);
  const [bomOverheadBdt, setBomOverheadBdt] = useState(10);
  const [bomShelfLifeDays, setBomShelfLifeDays] = useState('');
  const [bomComponents, setBomComponents] = useState<
    Array<{
      componentVariantId: string;
      quantityPerBatch: number;
      unitLabel: string;
      scrapPct: number;
      isPackaging: boolean;
    }>
  >([
    {
      componentVariantId: '',
      quantityPerBatch: 1,
      unitLabel: 'pcs',
      scrapPct: 2,
      isPackaging: false,
    },
  ]);
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [bomRes, ordRes, prodRes, empRes] = await Promise.all([
        apiRequest<BomRow[]>(`/businesses/${businessId}/production/boms`),
        apiRequest<ProductionOrderRow[]>(`/businesses/${businessId}/production/orders`),
        apiRequest<
          Array<{
            name: string;
            variants: Array<{ id: string; sku: string; variantName: string }>;
          }>
        >(`/businesses/${businessId}/catalog/products`),
        apiRequest<{ employees: EmployeeOption[] }>(
          `/businesses/${businessId}/workforce/employees`,
        ).catch(() => ({ employees: [] })),
      ]);

      setBoms(bomRes);
      setOrders(ordRes);
      setEmployees(empRes.employees || []);

      const flat: VariantOption[] = [];
      for (const p of prodRes) {
        for (const v of p.variants) {
          flat.push({
            id: v.id,
            sku: v.sku,
            variantName: v.variantName,
            productName: p.name,
          });
        }
      }
      setVariants(flat);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load production');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    const chosenBom = boms.find((b) => b.id === selBomId);
    const outVarId = chosenBom ? chosenBom.outputVariant.id : selOutputVariantId;
    if (!outVarId) return toast.error('Select a BOM or Output SKU');

    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/orders`, {
        method: 'POST',
        body: {
          bomVersionId: selBomId || undefined,
          outputVariantId: outVarId,
          plannedQuantity: Number(plannedQty),
          assignedEmployeeId: assignedEmpId || undefined,
          pieceRateBdt: pieceRateBdt ? Number(pieceRateBdt) : undefined,
          note: runNote || undefined,
        },
      });
      toast.success('Production work order created');
      setRunNote('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create run');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStartRun(orderId: string) {
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/orders/${orderId}/start`, {
        method: 'POST',
        body: {},
      });
      toast.success('Materials issued to WIP (Dr 1210 / Cr 1200, 1230)');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to start run');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteRun(e: React.FormEvent) {
    e.preventDefault();
    if (!completingId) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/production/orders/${completingId}/complete`,
        {
          method: 'POST',
          body: {
            goodYieldQuantity: Number(goodYieldQty),
            scrapQuantity: Number(scrapQty),
            directLabourBdt: directLabourBdt !== '' ? Number(directLabourBdt) : undefined,
            overheadBdt: overheadBdt !== '' ? Number(overheadBdt) : undefined,
            abnormalScrapWriteOffBdt:
              abnormalScrapBdt !== '' ? Number(abnormalScrapBdt) : undefined,
            expiresAt: expiresAt || undefined,
          },
        },
      );
      toast.success(
        'Production batch completed — finished StockBatch costed & posted to ledger!',
      );
      setCompletingId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Completion failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelRun(orderId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/production/orders/${orderId}/cancel`, {
        method: 'POST',
      });
      toast.success('Production order cancelled');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cancel failed');
    }
  }

  async function handleCreateBom(e: React.FormEvent) {
    e.preventDefault();
    const validComps = bomComponents.filter((c) => c.componentVariantId);
    if (!bomOutputVariantId || validComps.length === 0) {
      return toast.error('Select an output SKU and at least one raw material component');
    }
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/production/boms`, {
        method: 'POST',
        body: {
          outputVariantId: bomOutputVariantId,
          versionCode: bomVersionCode,
          title: bomTitle,
          outputBatchSize: Number(bomBatchSize),
          defaultLabourPerUnitBdt: Number(bomLabourBdt),
          defaultOverheadPerUnitBdt: Number(bomOverheadBdt),
          defaultShelfLifeDays: bomShelfLifeDays
            ? Number(bomShelfLifeDays)
            : undefined,
          components: validComps.map((c) => ({
            ...c,
            quantityPerBatch: Number(c.quantityPerBatch),
            scrapPct: Number(c.scrapPct),
          })),
        },
      });
      toast.success('Versioned BOM recipe saved');
      setBomTitle('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create BOM');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleBom(bomId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/production/boms/${bomId}/toggle`, {
        method: 'PATCH',
      });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Toggle failed');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Unified Production & BOM Engine"
          subtitle="Versioned recipes, scrap %, piece-rate labour, factory overhead & dynamic batch unit costing with FEFO lot stamping."
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'production-runs.csv',
                    ['Run #', 'Product', 'SKU', 'Status', 'Planned', 'Good Yield', 'Scrap', 'Total Cost (BDT)', 'Unit Cost (BDT)'],
                    orders.map((o) => [
                      o.orderNumber,
                      o.outputVariant.product.name,
                      o.outputVariant.sku,
                      o.status,
                      o.plannedQuantity,
                      o.goodYieldQuantity,
                      o.scrapQuantity,
                      poishaToBdt(o.totalBatchCostPoisha),
                      poishaToBdt(o.actualUnitCostPoisha),
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setTab('ORDERS')}
                  className={`rounded-md px-3 py-1.5 ${
                    tab === 'ORDERS' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Production Runs ({orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('BOMS')}
                  className={`rounded-md px-3 py-1.5 ${
                    tab === 'BOMS' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  BOM Recipes ({boms.length})
                </button>
              </div>
            </>
          }
        />

        {tab === 'ORDERS' ? (
          <div className="space-y-6">
            {/* Create Production Order */}
            <form
              onSubmit={handleCreateOrder}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="mb-3 flex items-center gap-2">
                <Factory className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Plan New Batch Production Run (MTS)
                </h3>
              </div>
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-6">
                <label className="block lg:col-span-2">
                  <span className="mb-1 block font-semibold text-slate-700">
                    BOM Recipe (auto-calculates raw materials)
                  </span>
                  <select
                    value={selBomId}
                    onChange={(e) => {
                      setSelBomId(e.target.value);
                      const found = boms.find((b) => b.id === e.target.value);
                      if (found) setSelOutputVariantId(found.outputVariant.id);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">— No BOM (Manual Output) —</option>
                    {boms
                      .filter((b) => b.isActive)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.title} ({b.versionCode}) → {b.outputVariant.sku}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Output SKU *
                  </span>
                  <select
                    required
                    value={selOutputVariantId}
                    onChange={(e) => setSelOutputVariantId(e.target.value)}
                    disabled={Boolean(selBomId)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"
                  >
                    <option value="">Select SKU...</option>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.productName} ({v.sku})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Planned Qty *
                  </span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={plannedQty}
                    onChange={(e) => setPlannedQty(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Assigned Worker (Piece-Rate)
                  </span>
                  <select
                    value={assignedEmpId}
                    onChange={(e) => setAssignedEmpId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Unassigned</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.employeeCode})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Piece Rate (৳/unit)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={pieceRateBdt}
                    onChange={(e) => setPieceRateBdt(e.target.value)}
                    placeholder="Auto from staff/BOM"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>

                <div className="flex items-end gap-2 lg:col-span-6">
                  <input
                    value={runNote}
                    onChange={(e) => setRunNote(e.target.value)}
                    placeholder="Batch notes (e.g., Shift A, Line 2)"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-teal-600 px-5 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
                  >
                    Create Production Order
                  </button>
                </div>
              </div>
            </form>

            {/* Complete Run Drawer */}
            {completingId && (
              <form
                onSubmit={handleCompleteRun}
                className="rounded-xl border-2 border-teal-500 bg-teal-50/60 p-5 shadow-sm"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-teal-950">
                    Complete Production Batch &amp; Compute Dynamic Actual Unit Cost
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCompletingId(null)}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    Close
                  </button>
                </div>
                <div className="grid gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      Good Yield Qty *
                    </span>
                    <input
                      type="number"
                      min={1}
                      required
                      value={goodYieldQty}
                      onChange={(e) => setGoodYieldQty(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      Rejected / Scrap Qty
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={scrapQty}
                      onChange={(e) => setScrapQty(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      Direct Labour (৳ total)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={directLabourBdt}
                      onChange={(e) => setDirectLabourBdt(e.target.value)}
                      placeholder="Auto from BOM/piece"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      Electricity / Overhead (৳)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={overheadBdt}
                      onChange={(e) => setOverheadBdt(e.target.value)}
                      placeholder="Auto from BOM"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      Scrap Write-Off (৳ to 5200)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={abnormalScrapBdt}
                      onChange={(e) => setAbnormalScrapBdt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">
                      FEFO Expiry Date (Optional)
                    </span>
                    <input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Finalize Yield, Stamp Batch Cost &amp; Post Ledger
                  </button>
                </div>
              </form>
            )}

            {/* Production Orders Table */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Shop-Floor Production Orders
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Order # / BOM</th>
                      <th className="py-2 pr-3">Output SKU</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3 text-right">Plan / Yield / Scrap</th>
                      <th className="py-2 pr-3 text-right">Raw + Pack + Lab + OH</th>
                      <th className="py-2 pr-3 text-right">Actual Unit Cost</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orders.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          No production orders yet. Create a BOM recipe or plan your first run above.
                        </td>
                      </tr>
                    ) : (
                      orders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-3 pr-3">
                            <p className="font-mono font-bold text-slate-900">
                              {o.orderNumber}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {o.bomVersion
                                ? `${o.bomVersion.title} (${o.bomVersion.versionCode})`
                                : 'Custom run'}
                              {o.assignedEmployee
                                ? ` · ${o.assignedEmployee.fullName}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-slate-900">
                              {o.outputVariant.product.name}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {o.outputVariant.sku}
                              {o.outputBatch ? ` · Lot ${o.outputBatch.batchCode}` : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                o.status === 'COMPLETED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : o.status === 'IN_PROGRESS'
                                    ? 'bg-amber-100 text-amber-800'
                                    : o.status === 'CANCELLED'
                                      ? 'bg-slate-200 text-slate-600'
                                      : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {o.status}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono">
                            {o.plannedQuantity} /{' '}
                            <strong className="text-emerald-700">
                              {o.goodYieldQuantity}
                            </strong>{' '}
                            / <span className="text-rose-600">{o.scrapQuantity}</span>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-[11px] text-slate-600">
                            <div>
                              Raw {formatBdt(o.rawMaterialCostPoisha)} + Pack{' '}
                              {formatBdt(o.packagingCostPoisha)}
                            </div>
                            <div>
                              Lab {formatBdt(o.directLabourPoisha)} + OH{' '}
                              {formatBdt(o.overheadPoisha)}
                            </div>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono font-bold text-slate-900">
                            {o.status === 'COMPLETED'
                              ? formatBdt(o.actualUnitCostPoisha, { showDecimals: true })
                              : '—'}
                          </td>
                          <td className="py-3 text-right">
                            {o.status === 'PLANNED' && (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleStartRun(o.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                                >
                                  <Play className="h-3 w-3" /> Start &amp; Issue
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancelRun(o.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                                >
                                  <XCircle className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                            {o.status === 'IN_PROGRESS' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCompletingId(o.id);
                                  setGoodYieldQty(o.plannedQuantity);
                                  setScrapQty(0);
                                  setDirectLabourBdt('');
                                  setOverheadBdt('');
                                  setAbnormalScrapBdt('0');
                                  setExpiresAt('');
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Log Yield
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Create Versioned BOM */}
            <form
              onSubmit={handleCreateBom}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="mb-3 flex items-center gap-2">
                <Layers className="h-4 w-4 text-teal-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Create Versioned Bill of Materials (BOM Recipe)
                </h3>
              </div>
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Finished Output SKU *
                  </span>
                  <select
                    required
                    value={bomOutputVariantId}
                    onChange={(e) => setBomOutputVariantId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Select Output SKU...</option>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.productName} ({v.sku})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Version Code *
                  </span>
                  <input
                    required
                    value={bomVersionCode}
                    onChange={(e) => setBomVersionCode(e.target.value)}
                    placeholder="v1.0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block lg:col-span-2">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Recipe Title *
                  </span>
                  <input
                    required
                    value={bomTitle}
                    onChange={(e) => setBomTitle(e.target.value)}
                    placeholder="e.g., Standard 500g Mango Pickle Jar Batch"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Base Batch Size (units)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={bomBatchSize}
                    onChange={(e) => setBomBatchSize(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Default Labour (৳/unit)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={bomLabourBdt}
                    onChange={(e) => setBomLabourBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    Default Overhead (৳/unit)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={bomOverheadBdt}
                    onChange={(e) => setBomOverheadBdt(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">
                    FEFO Shelf Life (days)
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={bomShelfLifeDays}
                    onChange={(e) => setBomShelfLifeDays(e.target.value)}
                    placeholder="e.g., 180"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>

              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Raw Material &amp; Packaging Components (per {bomBatchSize} output units)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBomComponents([
                        ...bomComponents,
                        {
                          componentVariantId: '',
                          quantityPerBatch: 1,
                          unitLabel: 'pcs',
                          scrapPct: 0,
                          isPackaging: false,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Ingredient / Part
                  </button>
                </div>

                {bomComponents.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs sm:grid-cols-12"
                  >
                    <select
                      required
                      value={row.componentVariantId}
                      onChange={(e) => {
                        const next = [...bomComponents];
                        next[idx] = { ...row, componentVariantId: e.target.value };
                        setBomComponents(next);
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 sm:col-span-5"
                    >
                      <option value="">Select Raw Material / Packaging SKU...</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.productName} ({v.sku})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0.01}
                      value={row.quantityPerBatch}
                      onChange={(e) => {
                        const next = [...bomComponents];
                        next[idx] = {
                          ...row,
                          quantityPerBatch: Number(e.target.value),
                        };
                        setBomComponents(next);
                      }}
                      placeholder="Qty"
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 sm:col-span-2"
                    />
                    <input
                      value={row.unitLabel}
                      onChange={(e) => {
                        const next = [...bomComponents];
                        next[idx] = { ...row, unitLabel: e.target.value };
                        setBomComponents(next);
                      }}
                      placeholder="Unit"
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 sm:col-span-1"
                    />
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={row.scrapPct}
                      onChange={(e) => {
                        const next = [...bomComponents];
                        next[idx] = { ...row, scrapPct: Number(e.target.value) };
                        setBomComponents(next);
                      }}
                      title="Scrap %"
                      placeholder="Scrap %"
                      className="rounded border border-slate-300 bg-white px-2 py-1.5 sm:col-span-1"
                    />
                    <label className="flex items-center gap-1.5 sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={row.isPackaging}
                        onChange={(e) => {
                          const next = [...bomComponents];
                          next[idx] = { ...row, isPackaging: e.target.checked };
                          setBomComponents(next);
                        }}
                      />
                      <span>Packaging</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setBomComponents(bomComponents.filter((_, i) => i !== idx))
                      }
                      className="flex items-center justify-center text-rose-600 hover:text-rose-800 sm:col-span-1"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Save BOM Version
                </button>
              </div>
            </form>

            {/* BOM List */}
            <div className="grid gap-4 lg:grid-cols-2">
              {boms.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {b.versionCode}
                      </span>
                      <h4 className="mt-1 text-sm font-bold text-slate-900">
                        {b.title}
                      </h4>
                      <p className="text-xs text-slate-500">
                        Output: <strong>{b.outputVariant.product.name}</strong> ({b.outputVariant.sku}) · Batch Size: {b.outputBatchSize}
                        {b.defaultShelfLifeDays ? ` · Shelf Life: ${b.defaultShelfLifeDays}d` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleBom(b.id)}
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        b.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {b.isActive ? 'ACTIVE' : 'ARCHIVED'}
                    </button>
                  </div>
                  <div className="mt-3 space-y-1 border-t border-slate-100 pt-2.5 text-xs">
                    {b.components.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between text-slate-700"
                      >
                        <span>
                          {c.componentVariant.product.name} ({c.componentVariant.sku})
                          {c.isPackaging && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] text-amber-800">
                              PACK
                            </span>
                          )}
                        </span>
                        <span className="font-mono">
                          {c.quantityPerBatch} {c.unitLabel} (+{c.scrapPct}% scrap)
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span>
                      Labour: {formatBdt(b.defaultLabourPerUnitPoisha)}/u
                    </span>
                    <span>
                      Overhead: {formatBdt(b.defaultOverheadPerUnitPoisha)}/u
                    </span>
                    <span>Runs: {b._count.productionOrders}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
