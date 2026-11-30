'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  PackageCheck,
  RefreshCw,
  Search,
  Truck,
  Upload,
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

interface CsvPreviewResult {
  dryRun: boolean;
  preview: {
    totalRowsParsed: number;
    matchedCount: number;
    alreadySettledCount: number;
    unmatchedCount: number;
    discrepancyCount: number;
    totalCsvNetPoisha: string;
    totalExpectedNetPoisha: string;
    matched: Array<{
      shipmentId: string;
      orderNumber: string;
      identifier: string;
      csvNetPoisha: string;
      expectedNetPoisha: string;
      variancePoisha: string;
    }>;
    unmatched: Array<{ rowNumber: number; identifier: string; csvNetPoisha: string }>;
  };
}

export function CouriersClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'SHIPMENTS' | 'RETURNS' | 'COD'>('SHIPMENTS');
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [returns, setReturns] = useState<ReturnInspectionRow[]>([]);
  const [cod, setCod] = useState<CodReconciliationData | null>(null);

  const [shipSearch, setShipSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState('ALL');

  // Granular Per-Item Return Inspection Modal
  const [inspectModal, setInspectModal] = useState<ReturnInspectionRow | null>(null);
  const [inspectNote, setInspectNote] = useState('');
  const [decisions, setDecisions] = useState<
    Array<{
      orderItemId: string;
      variantId?: string | null;
      title: string;
      orderedQty: number;
      restockableQty: number;
      damagedQty: number;
      wastageQty: number;
    }>
  >([]);

  // COD settlement selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [settleProvider, setSettleProvider] = useState('STEADFAST');
  const [settleRef, setSettleRef] = useState('');
  const [netReceivedBdt, setNetReceivedBdt] = useState(0);
  const [settledAccount, setSettledAccount] = useState('1010');

  // COD CSV Importer SlideOver
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false);
  const [csvProvider, setCsvProvider] = useState('STEADFAST');
  const [csvRef, setCsvRef] = useState('');
  const [csvAccount, setCsvAccount] = useState('1010');
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreviewResult | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  async function load() {
    try {
      const [sh, rt, cr] = await Promise.all([
        apiRequest<ShipmentRow[]>(`/businesses/${businessId}/couriers/shipments`),
        apiRequest<ReturnInspectionRow[]>(`/businesses/${businessId}/couriers/returns`),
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

  const filteredShipments = useMemo(() => {
    const q = shipSearch.trim().toLowerCase();
    return shipments.filter((s) => {
      if (providerFilter !== 'ALL' && s.provider !== providerFilter) return false;
      if (q) {
        return (
          s.order.orderNumber.toLowerCase().includes(q) ||
          s.order.customerName.toLowerCase().includes(q) ||
          s.order.customerPhone.includes(q) ||
          (s.trackingCode || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [shipments, shipSearch, providerFilter]);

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

  function openReturnModal(ins: ReturnInspectionRow) {
    setInspectModal(ins);
    setInspectNote('');
    setDecisions(
      ins.order.items.map((it) => ({
        orderItemId: it.id,
        variantId: it.variantId,
        title: it.title,
        orderedQty: it.quantity,
        restockableQty: it.quantity,
        damagedQty: 0,
        wastageQty: 0,
      })),
    );
  }

  async function submitGranularReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!inspectModal) return;
    for (const d of decisions) {
      if (d.restockableQty + d.damagedQty + d.wastageQty > d.orderedQty) {
        return toast.error(
          `${d.title}: Restockable + Damaged + Wastage exceeds ordered qty (${d.orderedQty})`,
        );
      }
    }
    try {
      await apiRequest(
        `/businesses/${businessId}/couriers/returns/${inspectModal.id}/complete`,
        {
          method: 'POST',
          body: {
            inspectionNote: inspectNote || 'Warehouse QC completed',
            decisions: decisions.map((d) => ({
              orderItemId: d.orderItemId,
              variantId: d.variantId || undefined,
              restockableQty: Number(d.restockableQty),
              damagedQty: Number(d.damagedQty),
              wastageQty: Number(d.wastageQty),
            })),
          },
        },
      );
      toast.success('Return inspection completed & double-entry ledger updated!');
      setInspectModal(null);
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

  async function runCsvImport(dryRun: boolean) {
    if (!csvText.trim()) return toast.error('Paste or upload a COD payout CSV first');
    setCsvBusy(true);
    try {
      const res = await apiRequest<CsvPreviewResult>(
        `/businesses/${businessId}/couriers/cod-reconciliation/import-csv`,
        {
          method: 'POST',
          body: {
            provider: csvProvider,
            referenceCode: csvRef || `${csvProvider}-CSV-${new Date().toISOString().slice(0, 10)}`,
            csvText,
            settledAccountCode: csvAccount,
            dryRun,
          },
        },
      );
      setCsvPreview(res);
      if (!dryRun) {
        toast.success(`Settled ${res.preview.matchedCount} matched COD shipments via CSV!`);
        setCsvDrawerOpen(false);
        setCsvText('');
        setCsvPreview(null);
        await load();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CSV import failed');
    } finally {
      setCsvBusy(false);
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setCsvPreview(null);
    };
    reader.readAsText(file);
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
        <PageHeader
          title="Couriers, Gated Return QC & COD Reconciliation"
          subtitle="Track Steadfast/Pathao/RedX consignments, inspect returned parcels before restocking & auto-match COD payout CSVs"
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'courier-shipments.csv',
                    ['Order #', 'Provider', 'Tracking', 'Customer', 'Phone', 'Status', 'COD (BDT)', 'Fee (BDT)', 'Settled'],
                    filteredShipments.map((s) => [
                      s.order.orderNumber,
                      s.provider,
                      s.trackingCode || '',
                      s.order.customerName,
                      s.order.customerPhone,
                      s.status,
                      poishaToBdt(s.codAmountPoisha),
                      poishaToBdt(BigInt(s.deliveryFeePoisha) + BigInt(s.codFeePoisha)),
                      s.isCodSettled ? 'YES' : 'NO',
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('COD');
                  setCsvDrawerOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <FileSpreadsheet className="h-4 w-4" /> Import COD Payout CSV
              </button>
            </>
          }
        />

        {/* KPI Summary Strip */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Total Dispatched" value={shipments.length} icon={Truck} />
          <KpiCard
            label="Pending Return QC"
            value={pendingReturnsCount}
            icon={PackageCheck}
            tone={pendingReturnsCount > 0 ? 'amber' : 'default'}
          />
          <KpiCard
            label="Pending COD Receivable"
            value={formatBdt(cod?.totalPendingCodPoisha ?? '0')}
            icon={CheckCircle2}
            tone="teal"
          />
          <KpiCard
            label={`Overdue COD (>${cod?.overdueThresholdDays ?? 5}d)`}
            value={`${cod?.overdueCount ?? 0} parcels`}
            icon={AlertTriangle}
            tone={(cod?.overdueCount ?? 0) > 0 ? 'rose' : 'default'}
          />
        </div>

        {/* Navigation Tabs */}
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
            Gated Return QC ({pendingReturnsCount} pending)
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
            COD Reconciliation ({cod?.pendingCount ?? 0} pending)
          </button>
        </div>

        {/* Tab 1: Active Shipments */}
        {tab === 'SHIPMENTS' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={shipSearch}
                  onChange={(e) => setShipSearch(e.target.value)}
                  placeholder="Search order #, tracking code, phone..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Couriers</option>
                <option value="STEADFAST">Steadfast</option>
                <option value="PATHAO">Pathao</option>
                <option value="REDX">RedX</option>
                <option value="MANUAL">Manual Rider</option>
              </select>
            </div>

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
                  {filteredShipments.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6">
                        <EmptyState
                          icon={Truck}
                          title="No shipments match filter"
                          description="Dispatch confirmed orders from the Order Desk to create live consignments."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredShipments.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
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
                              <a href={s.trackingUrl} target="_blank" rel="noreferrer">
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <StatusBadge status={s.status} />
                            {s.isCodSettled && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                COD PAID
                              </span>
                            )}
                          </div>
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
          </div>
        )}

        {/* Tab 2: Gated Return Inspection */}
        {tab === 'RETURNS' && (
          <div className="space-y-3">
            {returns.length === 0 ? (
              <EmptyState
                icon={PackageCheck}
                title="No returned parcels awaiting inspection"
                description="Returned courier parcels queue here first before any stock can be restocked or written off."
              />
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
                      <StatusBadge status={ins.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {ins.order.customerName} · Items:{' '}
                      {ins.order.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                    </p>
                  </div>
                  {ins.status === 'PENDING_INSPECTION' ? (
                    <button
                      type="button"
                      onClick={() => openReturnModal(ins)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <PackageCheck className="h-4 w-4" /> Inspect Items (Restock / Damage)
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500">{ins.inspectionNote}</span>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: COD Reconciliation */}
        {tab === 'COD' && cod && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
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
                Settle Selected COD ({selectedIds.length})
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
                  placeholder="Net BDT Received in Bank/Cash *"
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
                  Settle Payout &amp; Post Ledger
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Granular Return Inspection Modal */}
      <Modal
        open={Boolean(inspectModal)}
        onClose={() => setInspectModal(null)}
        title={inspectModal ? `Gated Return QC — ${inspectModal.order.orderNumber}` : ''}
        subtitle="Split exact quantities into Restockable, Damaged Loss, or Wastage per item"
        size="lg"
      >
        <form onSubmit={submitGranularReturn} className="space-y-4 text-xs">
          <div className="space-y-2">
            {decisions.map((d, idx) => (
              <div key={d.orderItemId} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="font-bold text-slate-900">
                  {d.title} <span className="font-mono text-slate-500">(Returned Qty: {d.orderedQty})</span>
                </p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-teal-700">Restockable</span>
                    <input
                      type="number"
                      min={0}
                      max={d.orderedQty}
                      value={d.restockableQty}
                      onChange={(e) =>
                        setDecisions((prev) =>
                          prev.map((r, rIdx) =>
                            rIdx === idx ? { ...r, restockableQty: Number(e.target.value) } : r,
                          ),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-rose-700">Damaged</span>
                    <input
                      type="number"
                      min={0}
                      max={d.orderedQty}
                      value={d.damagedQty}
                      onChange={(e) =>
                        setDecisions((prev) =>
                          prev.map((r, rIdx) =>
                            rIdx === idx ? { ...r, damagedQty: Number(e.target.value) } : r,
                          ),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-amber-700">Wastage / Scrap</span>
                    <input
                      type="number"
                      min={0}
                      max={d.orderedQty}
                      value={d.wastageQty}
                      onChange={(e) =>
                        setDecisions((prev) =>
                          prev.map((r, rIdx) =>
                            rIdx === idx ? { ...r, wastageQty: Number(e.target.value) } : r,
                          ),
                        )
                      }
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <input
            value={inspectNote}
            onChange={(e) => setInspectNote(e.target.value)}
            placeholder="Warehouse QC note (e.g., 1 box crushed in transit, 1 mint condition)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setInspectModal(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-5 py-2 font-semibold text-white"
            >
              Complete Return QC &amp; Post Journal
            </button>
          </div>
        </form>
      </Modal>

      {/* COD Payout CSV Importer SlideOver */}
      <SlideOver
        open={csvDrawerOpen}
        onClose={() => setCsvDrawerOpen(false)}
        title="Import Courier COD Payout CSV"
        subtitle="Upload or paste Steadfast / Pathao / RedX payout export to preview discrepancies and auto-settle"
        width="xl"
      >
        <div className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={csvProvider}
              onChange={(e) => setCsvProvider(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 font-semibold"
            >
              <option value="STEADFAST">Steadfast</option>
              <option value="PATHAO">Pathao</option>
              <option value="REDX">RedX</option>
            </select>
            <input
              value={csvRef}
              onChange={(e) => setCsvRef(e.target.value)}
              placeholder="Payout Ref (e.g. SF-NOV-30)"
              className="rounded-lg border border-slate-300 px-3 py-2"
            />
            <select
              value={csvAccount}
              onChange={(e) => setCsvAccount(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2"
            >
              <option value="1010">1010 — Bank Accounts</option>
              <option value="1000">1000 — Cash in Hand</option>
              <option value="1020">1020 — bKash / Nagad MFS</option>
            </select>
          </div>

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 font-semibold text-slate-700 hover:bg-slate-100">
            <Upload className="h-4 w-4 text-teal-600" />
            <span>Choose .csv file from computer</span>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
          </label>

          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
            placeholder={'Consignment ID,COD Amount,Delivery Charge,Net Payable\nSF-90124,1500,110,1390'}
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-[11px]"
          />

          <div className="flex gap-2">
            <button
              type="button"
              disabled={csvBusy}
              onClick={() => runCsvImport(true)}
              className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
            >
              {csvBusy ? 'Parsing...' : 'Preview & Match CSV'}
            </button>
            {csvPreview && csvPreview.preview.matchedCount > 0 && (
              <button
                type="button"
                disabled={csvBusy}
                onClick={() => runCsvImport(false)}
                className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700"
              >
                Confirm &amp; Settle {csvPreview.preview.matchedCount} Parcel(s) (
                {formatBdt(csvPreview.preview.totalCsvNetPoisha)})
              </button>
            )}
          </div>

          {csvPreview && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-lg bg-white p-2">
                  <p className="text-[10px] text-slate-500">Matched</p>
                  <p className="font-mono text-base font-extrabold text-teal-700">
                    {csvPreview.preview.matchedCount}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <p className="text-[10px] text-slate-500">Discrepancies</p>
                  <p className="font-mono text-base font-extrabold text-amber-700">
                    {csvPreview.preview.discrepancyCount}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <p className="text-[10px] text-slate-500">Unmatched</p>
                  <p className="font-mono text-base font-extrabold text-rose-600">
                    {csvPreview.preview.unmatchedCount}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2">
                  <p className="text-[10px] text-slate-500">CSV Net Total</p>
                  <p className="font-mono text-sm font-extrabold text-slate-900">
                    {formatBdt(csvPreview.preview.totalCsvNetPoisha)}
                  </p>
                </div>
              </div>

              {csvPreview.preview.matched.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-2.5 py-1.5">Order / ID</th>
                        <th className="px-2.5 py-1.5 text-right">CSV Net</th>
                        <th className="px-2.5 py-1.5 text-right">Expected</th>
                        <th className="px-2.5 py-1.5 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {csvPreview.preview.matched.map((m) => (
                        <tr key={m.shipmentId}>
                          <td className="px-2.5 py-1.5 font-semibold">
                            {m.orderNumber} ({m.identifier})
                          </td>
                          <td className="px-2.5 py-1.5 text-right">{formatBdt(m.csvNetPoisha)}</td>
                          <td className="px-2.5 py-1.5 text-right">{formatBdt(m.expectedNetPoisha)}</td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-bold ${
                              BigInt(m.variancePoisha) !== 0n ? 'text-amber-700' : 'text-teal-700'
                            }`}
                          >
                            {formatBdt(m.variancePoisha)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </SlideOver>
    </AppShell>
  );
}
