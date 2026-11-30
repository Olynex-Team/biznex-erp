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
  AppSelect,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  KpiCard,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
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
              <Button
                type="button"
                variant="outline"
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
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button
                type="button"
                variant="brand"
                onClick={() => {
                  setTab('COD');
                  setCsvDrawerOpen(true);
                }}
              >
                <FileSpreadsheet className="h-4 w-4" /> Import COD Payout CSV
              </Button>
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
        <Tabs value={tab} onValueChange={(val) => setTab(val as 'SHIPMENTS' | 'RETURNS' | 'COD')}>
          <TabsList>
            <TabsTrigger value="SHIPMENTS">Shipments ({shipments.length})</TabsTrigger>
            <TabsTrigger value="RETURNS">Gated Return QC ({pendingReturnsCount} pending)</TabsTrigger>
            <TabsTrigger value="COD">COD Reconciliation ({cod?.pendingCount ?? 0} pending)</TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Tab 1: Active Shipments */}
        {tab === 'SHIPMENTS' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  value={shipSearch}
                  onChange={(e) => setShipSearch(e.target.value)}
                  placeholder="Search order #, tracking code, phone..."
                  className="pl-9"
                />
              </div>
              <AppSelect
                value={providerFilter}
                onValueChange={setProviderFilter}
                options={[
                  { value: 'ALL', label: 'All Couriers' },
                  { value: 'STEADFAST', label: 'Steadfast' },
                  { value: 'PATHAO', label: 'Pathao' },
                  { value: 'REDX', label: 'RedX' },
                  { value: 'MANUAL', label: 'Manual Rider' },
                ]}
                triggerClassName="w-48"
              />
            </div>

            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Order / Customer</th>
                    <th className="px-4 py-3 font-semibold">Courier / Tracking</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">COD / Fees</th>
                    <th className="px-4 py-3 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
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
                      <tr key={s.id} className="transition-colors hover:bg-muted/40">
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-foreground">
                            {s.order.orderNumber}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {s.order.customerName} · {s.order.customerPhone}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary" className="font-mono font-bold">
                            {s.provider}
                          </Badge>
                          <div className="mt-1 flex items-center gap-1.5 font-mono text-sm text-teal-700 dark:text-teal-400">
                            <span>{s.trackingCode || '-'}</span>
                            {s.trackingUrl && (
                              <a href={s.trackingUrl} target="_blank" rel="noreferrer">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={s.status} />
                            {s.isCodSettled && <Badge variant="success">COD PAID</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono">
                          <p className="font-bold text-foreground">{formatBdt(s.codAmountPoisha)}</p>
                          <p className="text-xs text-muted-foreground">
                            Fee: {formatBdt(BigInt(s.deliveryFeePoisha) + BigInt(s.codFeePoisha))}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => syncOne(s.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Sync
                          </Button>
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
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 shadow-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold text-foreground">
                        {ins.order.orderNumber}
                      </span>
                      <StatusBadge status={ins.status} />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {ins.order.customerName} · Items:{' '}
                      {ins.order.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                    </p>
                  </div>
                  {ins.status === 'PENDING_INSPECTION' ? (
                    <Button type="button" variant="brand" onClick={() => openReturnModal(ins)}>
                      <PackageCheck className="h-4 w-4" /> Inspect Items (Restock / Damage)
                    </Button>
                  ) : (
                    <span className="text-sm text-muted-foreground">{ins.inspectionNote}</span>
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
              <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">Select</th>
                      <th className="px-4 py-3">Order / Tracking</th>
                      <th className="px-4 py-3">Delivered</th>
                      <th className="px-4 py-3 text-right">Expected Net</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {cod.pendingShipments.map((s) => (
                      <tr key={s.id} className="hover:bg-muted/40">
                        <td className="px-4 py-3">
                          <Checkbox
                            checked={selectedIds.includes(s.id)}
                            onCheckedChange={() => toggleCodSelect(s.id)}
                            aria-label={`Select ${s.order.orderNumber}`}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-foreground">
                            {s.order.orderNumber} ({s.provider})
                          </p>
                          <p className="font-mono text-sm text-muted-foreground">
                            {s.trackingCode}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {s.isOverdue && (
                            <Badge variant="destructive" className="mb-1 gap-1">
                              <AlertTriangle className="h-3 w-3" /> OVERDUE
                            </Badge>
                          )}
                          <span className="block text-sm text-muted-foreground">
                            {s.deliveredAt
                              ? new Date(s.deliveredAt).toLocaleDateString()
                              : '-'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-foreground">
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
              className="h-fit rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-4"
            >
              <h3 className="mb-3 text-base font-bold text-foreground">
                Settle Selected COD ({selectedIds.length})
              </h3>
              <div className="space-y-3 text-sm">
                <AppSelect
                  value={settleProvider}
                  onValueChange={setSettleProvider}
                  options={[
                    { value: 'STEADFAST', label: 'Steadfast' },
                    { value: 'PATHAO', label: 'Pathao' },
                    { value: 'REDX', label: 'RedX' },
                    { value: 'MANUAL', label: 'Manual Rider' },
                  ]}
                />
                <Input
                  required
                  value={settleRef}
                  onChange={(e) => setSettleRef(e.target.value)}
                  placeholder="Payout Statement / Bank Trx Ref *"
                />
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={netReceivedBdt}
                  onChange={(e) => setNetReceivedBdt(Number(e.target.value))}
                  placeholder="Net BDT Received in Bank/Cash *"
                  className="font-mono"
                />
                <AppSelect
                  value={settledAccount}
                  onValueChange={setSettledAccount}
                  options={[
                    { value: '1010', label: '1010 — Bank Accounts' },
                    { value: '1000', label: '1000 — Cash in Hand' },
                    { value: '1020', label: '1020 — bKash / Nagad MFS' },
                  ]}
                />
                <Button type="submit" variant="brand" className="w-full">
                  Settle Payout &amp; Post Ledger
                </Button>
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
        <form onSubmit={submitGranularReturn} className="space-y-4 text-sm">
          <div className="space-y-2.5">
            {decisions.map((d, idx) => (
              <div key={d.orderItemId} className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="font-bold text-foreground">
                  {d.title} <span className="font-mono text-muted-foreground">(Returned Qty: {d.orderedQty})</span>
                </p>
                <div className="mt-2.5 grid grid-cols-3 gap-3">
                  <div>
                    <Label className="mb-1.5 block text-teal-700 dark:text-teal-400">Restockable</Label>
                    <Input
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
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-rose-700 dark:text-rose-400">Damaged</Label>
                    <Input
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
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block text-amber-700 dark:text-amber-400">Wastage / Scrap</Label>
                    <Input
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
                      className="font-mono"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <Input
            value={inspectNote}
            onChange={(e) => setInspectNote(e.target.value)}
            placeholder="Warehouse QC note (e.g., 1 box crushed in transit, 1 mint condition)"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setInspectModal(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              Complete Return QC &amp; Post Journal
            </Button>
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
        <div className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <AppSelect
              value={csvProvider}
              onValueChange={setCsvProvider}
              options={[
                { value: 'STEADFAST', label: 'Steadfast' },
                { value: 'PATHAO', label: 'Pathao' },
                { value: 'REDX', label: 'RedX' },
              ]}
            />
            <Input
              value={csvRef}
              onChange={(e) => setCsvRef(e.target.value)}
              placeholder="Payout Ref (e.g. SF-NOV-30)"
            />
            <AppSelect
              value={csvAccount}
              onValueChange={setCsvAccount}
              options={[
                { value: '1010', label: '1010 — Bank Accounts' },
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1020', label: '1020 — bKash / Nagad MFS' },
              ]}
            />
          </div>

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-4 font-semibold text-foreground transition hover:bg-muted/70">
            <Upload className="h-4 w-4 text-teal-600" />
            <span>Choose .csv file from computer</span>
            <Input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
          </label>

          <Textarea
            rows={6}
            value={csvText}
            onChange={(e) => {
              setCsvText(e.target.value);
              setCsvPreview(null);
            }}
            placeholder={'Consignment ID,COD Amount,Delivery Charge,Net Payable\nSF-90124,1500,110,1390'}
            className="font-mono text-sm"
          />

          <div className="flex gap-2">
            <Button
              type="button"
              disabled={csvBusy}
              onClick={() => runCsvImport(true)}
            >
              {csvBusy ? 'Parsing...' : 'Preview & Match CSV'}
            </Button>
            {csvPreview && csvPreview.preview.matchedCount > 0 && (
              <Button
                type="button"
                variant="brand"
                disabled={csvBusy}
                onClick={() => runCsvImport(false)}
              >
                Confirm &amp; Settle {csvPreview.preview.matchedCount} Parcel(s) (
                {formatBdt(csvPreview.preview.totalCsvNetPoisha)})
              </Button>
            )}
          </div>

          {csvPreview && (
            <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-lg bg-card p-2.5">
                  <p className="text-xs text-muted-foreground">Matched</p>
                  <p className="font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                    {csvPreview.preview.matchedCount}
                  </p>
                </div>
                <div className="rounded-lg bg-card p-2.5">
                  <p className="text-xs text-muted-foreground">Discrepancies</p>
                  <p className="font-mono text-lg font-extrabold text-amber-700 dark:text-amber-400">
                    {csvPreview.preview.discrepancyCount}
                  </p>
                </div>
                <div className="rounded-lg bg-card p-2.5">
                  <p className="text-xs text-muted-foreground">Unmatched</p>
                  <p className="font-mono text-lg font-extrabold text-rose-600 dark:text-rose-400">
                    {csvPreview.preview.unmatchedCount}
                  </p>
                </div>
                <div className="rounded-lg bg-card p-2.5">
                  <p className="text-xs text-muted-foreground">CSV Net Total</p>
                  <p className="font-mono text-sm font-extrabold text-foreground">
                    {formatBdt(csvPreview.preview.totalCsvNetPoisha)}
                  </p>
                </div>
              </div>

              {csvPreview.preview.matched.length > 0 && (
                <div className="max-h-52 overflow-y-auto rounded-lg border border-border bg-card">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Order / ID</th>
                        <th className="px-3 py-2 text-right">CSV Net</th>
                        <th className="px-3 py-2 text-right">Expected</th>
                        <th className="px-3 py-2 text-right">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 font-mono">
                      {csvPreview.preview.matched.map((m) => (
                        <tr key={m.shipmentId}>
                          <td className="px-3 py-2 font-semibold">
                            {m.orderNumber} ({m.identifier})
                          </td>
                          <td className="px-3 py-2 text-right">{formatBdt(m.csvNetPoisha)}</td>
                          <td className="px-3 py-2 text-right">{formatBdt(m.expectedNetPoisha)}</td>
                          <td
                            className={`px-3 py-2 text-right font-bold ${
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
