'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Factory,
  Layers,
  Play,
  Plus,
  Ruler,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  computePiecesPerSheet,
  computeRectAreaSqFt,
  DimensionUnit,
  formatBdt,
  poishaToBdt,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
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
  const [bomBatchSize, setBomBatchSize] = useState(50);
  const [bomLabourBdt, setBomLabourBdt] = useState(0);
  const [bomOverheadBdt, setBomOverheadBdt] = useState(0);
  const [bomShelfLifeDays, setBomShelfLifeDays] = useState('');
  const [calcLength, setCalcLength] = useState('12');
  const [calcWidth, setCalcWidth] = useState('3');
  const [calcUnit, setCalcUnit] = useState<DimensionUnit>('inch');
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
  const [orderDrawerOpen, setOrderDrawerOpen] = useState(false);
  const [bomDrawerOpen, setBomDrawerOpen] = useState(false);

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
      setOrderDrawerOpen(false);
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
      setBomDrawerOpen(false);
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
              <Button
                type="button"
                variant="outline"
                size="sm"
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
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setTab('BOMS');
                  setBomDrawerOpen(true);
                }}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>New BOM</span>
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => {
                  setTab('ORDERS');
                  setOrderDrawerOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Production Run</span>
              </Button>
              <Tabs value={tab} onValueChange={(v) => setTab(v as 'ORDERS' | 'BOMS')}>
                <TabsList>
                  <TabsTrigger value="ORDERS">Production Runs ({orders.length})</TabsTrigger>
                  <TabsTrigger value="BOMS">BOM Recipes ({boms.length})</TabsTrigger>
                </TabsList>
              </Tabs>
            </>
          }
        />

        {tab === 'ORDERS' ? (
          <div className="space-y-6">
            {/* Complete Run Drawer */}
            {completingId && (
              <form
                onSubmit={handleCompleteRun}
                className="rounded-xl border-2 border-teal-500 bg-teal-50/60 p-5 shadow-sm dark:bg-teal-950/30"
              >
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-base font-bold text-teal-950 dark:text-teal-200">
                    Complete Production Batch &amp; Compute Dynamic Actual Unit Cost
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCompletingId(null)}
                  >
                    Close
                  </Button>
                </div>
                <div className="grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
                  <div>
                    <Label className="mb-1.5 block">Good Yield Qty *</Label>
                    <Input
                      type="number"
                      min={1}
                      required
                      value={goodYieldQty}
                      onChange={(e) => setGoodYieldQty(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Rejected / Scrap Qty</Label>
                    <Input
                      type="number"
                      min={0}
                      value={scrapQty}
                      onChange={(e) => setScrapQty(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Direct Labour (৳ total)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      value={directLabourBdt}
                      onChange={(e) => setDirectLabourBdt(e.target.value)}
                      placeholder="Auto from BOM/piece"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Electricity / Overhead (৳)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      value={overheadBdt}
                      onChange={(e) => setOverheadBdt(e.target.value)}
                      placeholder="Auto from BOM"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Scrap Write-Off (৳ to 5200)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      value={abnormalScrapBdt}
                      onChange={(e) => setAbnormalScrapBdt(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">FEFO Expiry Date (Optional)</Label>
                    <Input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                    />
                  </div>
                </div>
                <div className="mt-4 flex justify-end">
                  <Button type="submit" variant="brand" disabled={submitting}>
                    <CheckCircle2 className="h-4 w-4" />
                    Finalize Yield, Stamp Batch Cost &amp; Post Ledger
                  </Button>
                </div>
              </form>
            )}

            {/* Production Orders Table */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h3 className="mb-3 text-base font-bold text-foreground">
                Shop-Floor Production Orders
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Order # / BOM</th>
                      <th className="py-2.5 pr-3">Output SKU</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 pr-3 text-right">Plan / Yield / Scrap</th>
                      <th className="py-2.5 pr-3 text-right">Raw + Pack + Lab + OH</th>
                      <th className="py-2.5 pr-3 text-right">Actual Unit Cost</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {orders.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-muted-foreground">
                          No production orders yet. Create a BOM recipe or plan your first run above.
                        </td>
                      </tr>
                    ) : (
                      orders.map((o) => (
                        <tr key={o.id} className="hover:bg-muted/40">
                          <td className="py-3 pr-3">
                            <p className="font-mono font-bold text-foreground">
                              {o.orderNumber}
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {o.bomVersion
                                ? `${o.bomVersion.title} (${o.bomVersion.versionCode})`
                                : 'Custom run'}
                              {o.assignedEmployee
                                ? ` · ${o.assignedEmployee.fullName}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-foreground">
                              {o.outputVariant.product.name}
                            </p>
                            <p className="font-mono text-sm text-muted-foreground">
                              {o.outputVariant.sku}
                              {o.outputBatch ? ` · Lot ${o.outputBatch.batchCode}` : ''}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <StatusBadge status={o.status} />
                          </td>
                          <td className="py-3 pr-3 text-right font-mono">
                            {o.plannedQuantity} /{' '}
                            <strong className="text-emerald-700 dark:text-emerald-400">
                              {o.goodYieldQuantity}
                            </strong>{' '}
                            / <span className="text-rose-600 dark:text-rose-400">{o.scrapQuantity}</span>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono text-sm text-muted-foreground">
                            <div>
                              Raw {formatBdt(o.rawMaterialCostPoisha)} + Pack{' '}
                              {formatBdt(o.packagingCostPoisha)}
                            </div>
                            <div>
                              Lab {formatBdt(o.directLabourPoisha)} + OH{' '}
                              {formatBdt(o.overheadPoisha)}
                            </div>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono font-bold text-foreground">
                            {o.status === 'COMPLETED'
                              ? formatBdt(o.actualUnitCostPoisha, { showDecimals: true })
                              : '—'}
                          </td>
                          <td className="py-3 text-right">
                            {o.status === 'PLANNED' && (
                              <div className="inline-flex gap-1.5">
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={submitting}
                                  onClick={() => handleStartRun(o.id)}
                                >
                                  <Play className="h-3.5 w-3.5" /> Start &amp; Issue
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon-sm"
                                  onClick={() => handleCancelRun(o.id)}
                                  title="Cancel Run"
                                >
                                  <XCircle className="h-4 w-4 text-rose-600" />
                                </Button>
                              </div>
                            )}
                            {o.status === 'IN_PROGRESS' && (
                              <Button
                                type="button"
                                variant="brand"
                                size="xs"
                                onClick={() => {
                                  setCompletingId(o.id);
                                  setGoodYieldQty(o.plannedQuantity);
                                  setScrapQty(0);
                                  setDirectLabourBdt('');
                                  setOverheadBdt('');
                                  setAbnormalScrapBdt('0');
                                  setExpiresAt('');
                                }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Log Yield
                              </Button>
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
            {/* BOM List */}
            <div className="grid gap-4 lg:grid-cols-2">
              {boms.map((b) => (
                <div
                  key={b.id}
                  className="rounded-xl border border-border bg-card p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Badge variant="secondary" className="font-mono font-bold">
                        {b.versionCode}
                      </Badge>
                      <h4 className="mt-1.5 text-base font-bold text-foreground">
                        {b.title}
                      </h4>
                      <p className="text-sm text-muted-foreground">
                        Output: <strong className="text-foreground">{b.outputVariant.product.name}</strong> ({b.outputVariant.sku}) · Batch Size: {b.outputBatchSize}
                        {b.defaultShelfLifeDays ? ` · Shelf Life: ${b.defaultShelfLifeDays}d` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant={b.isActive ? 'secondary' : 'outline'}
                      onClick={() => handleToggleBom(b.id)}
                      className={
                        b.isActive
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : ''
                      }
                    >
                      {b.isActive ? 'ACTIVE' : 'ARCHIVED'}
                    </Button>
                  </div>
                  <div className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
                    {b.components.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between text-foreground"
                      >
                        <span className="flex items-center gap-1.5">
                          {c.componentVariant.product.name} ({c.componentVariant.sku})
                          {c.isPackaging && <Badge variant="warning">PACK</Badge>}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {c.quantityPerBatch} {c.unitLabel} (+{c.scrapPct}% scrap)
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-4 border-t border-border pt-2.5 text-sm text-muted-foreground">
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

      {/* SlideOver 1: Plan New Batch Production Run */}
      <SlideOver
        open={orderDrawerOpen}
        onClose={() => setOrderDrawerOpen(false)}
        title="Plan New Batch Production Run (MTS)"
        subtitle="Select a versioned BOM recipe or output SKU with piece-rate assignment."
        width="lg"
      >
        <form onSubmit={handleCreateOrder} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 flex items-center gap-1.5">
              <Factory className="h-4 w-4 text-teal-600" />
              BOM Recipe (auto-calculates raw materials)
            </Label>
            <AppSelect
              value={selBomId}
              onValueChange={(val) => {
                setSelBomId(val);
                const found = boms.find((b) => b.id === val);
                if (found) setSelOutputVariantId(found.outputVariant.id);
              }}
              options={[
                { value: '', label: '— No BOM (Manual Output) —' },
                ...boms
                  .filter((b) => b.isActive)
                  .map((b) => ({
                    value: b.id,
                    label: `${b.title} (${b.versionCode}) → ${b.outputVariant.sku}`,
                  })),
              ]}
            />
          </div>

          <div>
            <Label className="mb-1.5 block">Output SKU *</Label>
            <AppSelect
              value={selOutputVariantId}
              onValueChange={setSelOutputVariantId}
              disabled={Boolean(selBomId)}
              options={[
                { value: '', label: 'Select SKU...' },
                ...variants.map((v) => ({
                  value: v.id,
                  label: `${v.productName} (${v.sku})`,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Planned Qty *</Label>
              <Input
                type="number"
                min={1}
                required
                value={plannedQty}
                onChange={(e) => setPlannedQty(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Piece Rate (৳/unit)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={pieceRateBdt}
                onChange={(e) => setPieceRateBdt(e.target.value)}
                placeholder="Auto from staff/BOM"
              />
            </div>
          </div>

          <div>
            <Label className="mb-1.5 block">Assigned Worker (Piece-Rate)</Label>
            <AppSelect
              value={assignedEmpId}
              onValueChange={setAssignedEmpId}
              options={[
                { value: '', label: 'Unassigned' },
                ...employees.map((emp) => ({
                  value: emp.id,
                  label: `${emp.fullName} (${emp.employeeCode})`,
                })),
              ]}
            />
          </div>

          <div>
            <Label className="mb-1.5 block">Batch Notes</Label>
            <Input
              value={runNote}
              onChange={(e) => setRunNote(e.target.value)}
              placeholder="Shift A, Line 2..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOrderDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Planning...' : 'Create Production Order'}
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Create Versioned BOM */}
      <SlideOver
        open={bomDrawerOpen}
        onClose={() => setBomDrawerOpen(false)}
        title="Create Versioned Bill of Materials (BOM Recipe)"
        subtitle="Define raw materials, packaging, scrap %, labour & overhead per batch."
        width="2xl"
      >
        <form onSubmit={handleCreateBom} className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Finished Output SKU *</Label>
              <AppSelect
                value={bomOutputVariantId}
                onValueChange={setBomOutputVariantId}
                options={[
                  { value: '', label: 'Select Output SKU...' },
                  ...variants.map((v) => ({
                    value: v.id,
                    label: `${v.productName} (${v.sku})`,
                  })),
                ]}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Version Code *</Label>
              <Input
                required
                value={bomVersionCode}
                onChange={(e) => setBomVersionCode(e.target.value)}
                placeholder="v1.0"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="mb-1.5 block">Recipe Title *</Label>
              <Input
                required
                value={bomTitle}
                onChange={(e) => setBomTitle(e.target.value)}
                placeholder="e.g., Standard 500g Mango Pickle Jar Batch"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Base Batch Size (units)</Label>
              <Input
                type="number"
                min={1}
                value={bomBatchSize}
                onChange={(e) => setBomBatchSize(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">FEFO Shelf Life (days)</Label>
              <Input
                type="number"
                min={1}
                value={bomShelfLifeDays}
                onChange={(e) => setBomShelfLifeDays(e.target.value)}
                placeholder="e.g., 180"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Default Labour (৳/unit)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={bomLabourBdt}
                onChange={(e) => setBomLabourBdt(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Default Overhead (৳/unit)</Label>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={bomOverheadBdt}
                onChange={(e) => setBomOverheadBdt(Number(e.target.value))}
              />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Keep Labour &amp; Overhead at 0 if staff receive monthly salaries and rent/electricity is logged in Daily Bills (prevents double-counting).
            </p>
          </div>

          {(() => {
            const perUnitSqFt = computeRectAreaSqFt(
              Number(calcLength),
              Number(calcWidth),
              calcUnit,
            );
            const batchSqFt = Number((perUnitSqFt * Math.max(1, bomBatchSize)).toFixed(2));
            const perSheetPcs = computePiecesPerSheet(perUnitSqFt, 32);
            return (
              <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3.5 space-y-2.5 dark:border-teal-900 dark:bg-teal-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-foreground">
                    <Ruler className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span>Sheet Cut-Size Calculator (L × W → Sq.Ft.)</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={perUnitSqFt <= 0}
                    onClick={() => {
                      const targetIdx = Math.max(
                        0,
                        bomComponents.findIndex(
                          (c) => c.unitLabel.trim().toLowerCase() === 'sqft',
                        ),
                      );
                      setBomComponents((prev) =>
                        prev.map((c, idx) =>
                          idx === targetIdx
                            ? {
                                ...c,
                                quantityPerBatch: batchSqFt,
                                unitLabel: 'sqft',
                              }
                            : c,
                        ),
                      );
                      toast.success(
                        `Applied ${batchSqFt} sqft for ${bomBatchSize} units to row ${targetIdx + 1}`,
                      );
                    }}
                  >
                    Apply {batchSqFt} sqft to Sheet Row
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label className="mb-1 block text-xs">Cut Length</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={calcLength}
                      onChange={(e) => setCalcLength(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-xs">Cut Width</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={calcWidth}
                      onChange={(e) => setCalcWidth(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1 block text-xs">Unit</Label>
                    <AppSelect
                      value={calcUnit}
                      onValueChange={(v) => setCalcUnit(v as DimensionUnit)}
                      options={[
                        { value: 'inch', label: 'Inches (in)' },
                        { value: 'ft', label: 'Feet (ft)' },
                      ]}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  <strong>{calcLength || 0} × {calcWidth || 0} {calcUnit}</strong> ={' '}
                  <strong>{perUnitSqFt} sqft / unit</strong> →{' '}
                  <strong>{batchSqFt} sqft</strong> per {bomBatchSize}-unit batch
                  {perSheetPcs > 0 ? ` (~${perSheetPcs} pcs per 4×8 sheet)` : ''}
                </p>
              </div>
            );
          })()}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">
                Raw Material &amp; Packaging Components (per {bomBatchSize} units)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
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
              >
                <Plus className="h-3.5 w-3.5" /> Add Ingredient / Part
              </Button>
            </div>

            {bomComponents.map((row, idx) => (
              <div
                key={idx}
                className="grid items-center gap-2 rounded-lg border border-border bg-muted/40 p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <AppSelect
                    value={row.componentVariantId}
                    onValueChange={(val) => {
                      const next = [...bomComponents];
                      next[idx] = { ...row, componentVariantId: val };
                      setBomComponents(next);
                    }}
                    options={[
                      { value: '', label: 'Select Raw Material / Packaging...' },
                      ...variants.map((v) => ({
                        value: v.id,
                        label: `${v.productName} (${v.sku})`,
                      })),
                    ]}
                  />
                </div>
                <Input
                  type="number"
                  step="0.01"
                  min={0.01}
                  value={row.quantityPerBatch}
                  onChange={(e) => {
                    const next = [...bomComponents];
                    next[idx] = { ...row, quantityPerBatch: Number(e.target.value) };
                    setBomComponents(next);
                  }}
                  placeholder="Qty"
                  className="px-2 sm:col-span-2"
                />
                <Input
                  value={row.unitLabel}
                  onChange={(e) => {
                    const next = [...bomComponents];
                    next[idx] = { ...row, unitLabel: e.target.value };
                    setBomComponents(next);
                  }}
                  placeholder="Unit"
                  className="px-2 sm:col-span-1"
                />
                <Input
                  type="number"
                  step="0.5"
                  min={0}
                  value={row.scrapPct}
                  onChange={(e) => {
                    const next = [...bomComponents];
                    next[idx] = { ...row, scrapPct: Number(e.target.value) };
                    setBomComponents(next);
                  }}
                  placeholder="Scrap %"
                  className="px-2 sm:col-span-1"
                />
                <label className="flex cursor-pointer items-center gap-2 sm:col-span-2">
                  <Checkbox
                    checked={row.isPackaging}
                    onCheckedChange={(checked) => {
                      const next = [...bomComponents];
                      next[idx] = { ...row, isPackaging: checked === true };
                      setBomComponents(next);
                    }}
                  />
                  <span>Packaging</span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() =>
                    setBomComponents(bomComponents.filter((_, i) => i !== idx))
                  }
                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-800 sm:col-span-1"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setBomDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save BOM Version'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
