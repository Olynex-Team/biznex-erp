'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowRightLeft,
  Building,
  ClipboardCheck,
  Download,
  History,
  Package,
  PackagePlus,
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
import { formatBdt, formatStockQty, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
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
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface StockLevelRow {
  variantId: string;
  sku: string;
  variantName: string;
  stockUnit?: string;
  purchaseUnit?: string | null;
  purchaseUnitMultiplier?: number;
  quantityScale?: number;
  product: { name: string; trackExpiry: boolean };
  quantityOnHand: number;
  quantityAllocated: number;
  quantityAvailable: number;
  displayQuantityOnHand?: number;
  displayQuantityAvailable?: number;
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

interface ReorderForecastRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  availableQty: number;
  lowStockAlertAt: number;
  sold30d: number;
  dailyVelocity: number;
  daysRemaining: number | null;
  suggestedReorderQty: number;
  urgency: 'CRITICAL' | 'SOON' | 'DEAD_STOCK' | 'HEALTHY';
}

type InventoryTab = 'LEVELS' | 'FORECAST' | 'WAREHOUSES' | 'AUDIT' | 'EXPIRY' | 'LEDGER';

export function InventoryClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<InventoryTab>('LEVELS');
  const [levels, setLevels] = useState<StockLevelRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [expiryRisk, setExpiryRisk] = useState<ExpiryRiskResponse | null>(null);
  const [forecast, setForecast] = useState<ReorderForecastRow[]>([]);
  const [search, setSearch] = useState('');

  // SlideOvers: Receive & Adjust
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [variantId, setVariantId] = useState('');
  const [whId, setWhId] = useState('');
  const [quantity, setQuantity] = useState(50);
  const [purchasePacks, setPurchasePacks] = useState<number>(0);
  const [totalPurchaseCostBdt, setTotalPurchaseCostBdt] = useState<number>(0);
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
      const [lv, wh, mv, exp, ins] = await Promise.all([
        apiRequest<StockLevelRow[]>(`/businesses/${businessId}/inventory/levels`),
        apiRequest<WarehouseRow[]>(`/businesses/${businessId}/inventory/warehouses`),
        apiRequest<{ items: MovementRow[] }>(
          `/businesses/${businessId}/inventory/movements?limit=60`,
        ),
        apiRequest<ExpiryRiskResponse>(
          `/businesses/${businessId}/inventory/expiry-risk`,
        ).catch(() => null),
        apiRequest<{ reorderForecast: ReorderForecastRow[] }>(
          `/businesses/${businessId}/insights`,
        ).catch(() => ({ reorderForecast: [] })),
      ]);
      setLevels(lv);
      setWarehouses(wh);
      setMovements(mv.items);
      setExpiryRisk(exp);
      setForecast(ins.reorderForecast || []);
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
          ...(purchasePacks > 0 ? { purchasePacks: Number(purchasePacks) } : {}),
          unitCostBdt: Number(unitCostBdt),
          ...(totalPurchaseCostBdt > 0
            ? { totalPurchaseCostBdt: Number(totalPurchaseCostBdt) }
            : {}),
          batchCode: batchCode || undefined,
          expiresAt: expiresAt || undefined,
          creditAccountCode,
          note: note || undefined,
        },
      });
      toast.success('Stock batch received & auto-posted to Double-Entry Ledger');
      setPurchasePacks(0);
      setTotalPurchaseCostBdt(0);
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
              <Button
                type="button"
                variant="outline"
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
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button type="button" variant="outline" onClick={() => setAdjustOpen(true)}>
                <SlidersHorizontal className="h-4 w-4 text-amber-600" /> Adjust / Damage
              </Button>
              <Button type="button" variant="brand" onClick={() => setReceiveOpen(true)}>
                <ArrowDownCircle className="h-4 w-4" /> Receive Stock Batch
              </Button>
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
        <Tabs value={tab} onValueChange={(v) => setTab(v as InventoryTab)}>
          <TabsList>
            <TabsTrigger value="LEVELS">
              <Package className="h-4 w-4" />
              <span>Stock Levels</span>
            </TabsTrigger>
            <TabsTrigger value="FORECAST">
              <PackagePlus className="h-4 w-4" />
              <span>Smart Reorder Forecast ({forecast.filter((f) => f.urgency === 'CRITICAL' || f.urgency === 'SOON').length})</span>
            </TabsTrigger>
            <TabsTrigger value="WAREHOUSES">
              <Building className="h-4 w-4" />
              <span>Warehouses &amp; Transfers ({warehouses.length})</span>
            </TabsTrigger>
            <TabsTrigger value="AUDIT">
              <ClipboardCheck className="h-4 w-4" />
              <span>Cycle-Count Audit</span>
            </TabsTrigger>
            <TabsTrigger value="EXPIRY">
              <AlertTriangle className="h-4 w-4" />
              <span>FEFO Expiry Risk</span>
            </TabsTrigger>
            <TabsTrigger value="LEDGER">
              <History className="h-4 w-4" />
              <span>Movement Ledger</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* SMART REORDER FORECAST TAB */}
        {tab === 'FORECAST' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  30-Day Sales Velocity &amp; Stockout Reorder Forecaster
                </h3>
                <p className="text-sm text-muted-foreground">
                  Automatically calculates daily sell-through velocity, estimated cover days, dead stock (&gt;60d), and 1-click draft PO quantities.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'smart-reorder-forecast.csv',
                    ['SKU', 'Product', 'Variant', 'Available', 'Sold 30d', 'Velocity/Day', 'Days Cover', 'Urgency', 'Suggested Reorder Qty'],
                    forecast.map((f) => [
                      f.sku,
                      f.productName,
                      f.variantName,
                      f.availableQty,
                      f.sold30d,
                      f.dailyVelocity,
                      f.daysRemaining ?? 'N/A',
                      f.urgency,
                      f.suggestedReorderQty,
                    ]),
                  )
                }
              >
                <Download className="h-4 w-4" />
                <span>Export Forecast CSV</span>
              </Button>
            </div>
            {forecast.length === 0 ? (
              <EmptyState
                icon={PackagePlus}
                title="No SKUs in Reorder Forecast yet"
                description="Add catalog SKUs and receive opening warehouse stock to activate velocity forecasting."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-3">SKU / Product</th>
                      <th className="px-3 py-3 text-right">Available</th>
                      <th className="px-3 py-3 text-right">Sold (30d)</th>
                      <th className="px-3 py-3 text-right">Velocity / Day</th>
                      <th className="px-3 py-3 text-right">Est. Cover</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3 text-right">Recommended PO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {forecast.map((row) => (
                      <tr key={row.variantId} className="hover:bg-muted/30">
                        <td className="px-3 py-3">
                          <p className="font-bold text-foreground">
                            {row.productName}{' '}
                            <span className="font-normal text-muted-foreground">
                              ({row.variantName})
                            </span>
                          </p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {row.sku}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold">
                          {row.availableQty}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          {row.sold30d}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          {row.dailyVelocity}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          {row.daysRemaining === null ? '—' : `${row.daysRemaining} days`}
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge status={row.urgency} />
                        </td>
                        <td className="px-3 py-3 text-right">
                          {row.suggestedReorderQty > 0 ? (
                            <Button asChild variant="brand" size="xs">
                              <Link
                                href={`/b/${businessId}/procurement?reorderVariantId=${row.variantId}&qty=${row.suggestedReorderQty}`}
                              >
                                Create Draft PO (+{row.suggestedReorderQty})
                              </Link>
                            </Button>
                          ) : (
                            <span className="text-sm text-muted-foreground">Sufficient</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: STOCK LEVELS */}
        {tab === 'LEVELS' && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="relative min-w-[240px] max-w-sm flex-1">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by SKU or product name..."
                  className="pl-9"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Product / SKU</th>
                    <th className="px-3 py-3 text-right">On Hand</th>
                    <th className="px-3 py-3 text-right">Reserved</th>
                    <th className="px-3 py-3 text-right">Available</th>
                    <th className="px-3 py-3 text-right">Damaged</th>
                    <th className="px-3 py-3 text-right">Avg Batch Cost</th>
                    <th className="px-3 py-3 text-right">Valuation</th>
                    <th className="px-3 py-3 text-right">Quick</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filteredLevels.map((l) => (
                    <tr key={l.variantId} className="transition-colors hover:bg-muted/40">
                      <td className="px-3 py-3">
                        <p className="font-bold text-foreground">{l.product.name}</p>
                        <p className="font-mono text-sm text-muted-foreground">
                          {l.sku} · {l.variantName}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold">
                        {formatStockQty(
                          l.quantityOnHand,
                          l.stockUnit || 'pcs',
                          l.quantityScale || 1,
                          l.purchaseUnit,
                          l.purchaseUnitMultiplier || 1,
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-amber-700 dark:text-amber-400">
                        {l.quantityAllocated}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                        {formatStockQty(
                          l.quantityAvailable,
                          l.stockUnit || 'pcs',
                          l.quantityScale || 1,
                          l.purchaseUnit,
                          l.purchaseUnitMultiplier || 1,
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-rose-600 dark:text-rose-400">
                        {l.quantityDamaged}
                      </td>
                      <td className="px-3 py-3 text-right font-mono">
                        {formatBdt(l.avgUnitCostPoisha, { showDecimals: true })}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-foreground">
                        {formatBdt(l.inventoryValuePoisha)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setVariantId(l.variantId);
                            setReceiveOpen(true);
                          }}
                          className="text-teal-700 dark:text-teal-400"
                        >
                          + Receive
                        </Button>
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
              <p className="text-sm text-muted-foreground">
                Create factory stores, Dhaka dark-stores, or showroom hubs and transfer batches preserving FIFO/FEFO unit cost.
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={() => setTransferOpen(true)}
                  disabled={warehouses.length < 2}
                >
                  <ArrowRightLeft className="h-4 w-4" /> Transfer Stock
                </Button>
                <Button type="button" variant="brand" onClick={() => setNewWhOpen(true)}>
                  <PlusCircle className="h-4 w-4" /> New Warehouse
                </Button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {warehouses.map((w) => (
                <div
                  key={w.id}
                  className="rounded-xl border border-border bg-card p-5 shadow-xs"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <Badge variant="secondary" className="font-mono font-bold">
                        {w.code}
                      </Badge>
                      <h3 className="mt-2 text-base font-bold text-foreground">{w.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {w.address || 'No street address specified'}
                      </p>
                    </div>
                    {w.isDefault && <Badge variant="success">PRIMARY</Badge>}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">SKUs</span>
                      <p className="font-mono font-bold text-foreground">{w.skuCount}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Available</span>
                      <p className="font-mono font-bold text-teal-700 dark:text-teal-400">{w.totalAvailable}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Valuation</span>
                      <p className="font-mono font-bold text-foreground">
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
            className="rounded-xl border border-border bg-card p-5 shadow-xs"
          >
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap gap-3 text-sm">
                <div>
                  <Label className="mb-1.5 block">Warehouse to Audit</Label>
                  <AppSelect
                    value={auditWhId}
                    onValueChange={setAuditWhId}
                    options={warehouses.map((w) => ({
                      value: w.id,
                      label: `${w.name} (${w.code})`,
                    }))}
                    triggerClassName="w-56"
                  />
                </div>
                <div>
                  <Label className="mb-1.5 block">Audit Reason / Session Note *</Label>
                  <Input
                    required
                    value={auditReason}
                    onChange={(e) => setAuditReason(e.target.value)}
                    className="min-w-64"
                  />
                </div>
              </div>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Posting...' : 'Post Physical Variances & Ledger'}
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3">Product / SKU</th>
                    <th className="px-3 py-3 text-right">System On-Hand</th>
                    <th className="px-3 py-3 text-right">Physical Counted</th>
                    <th className="px-3 py-3 text-right">Variance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {levels.map((l) => {
                    const whStock =
                      l.warehouses?.find((w) => w.warehouseId === auditWhId)?.quantityOnHand ?? 0;
                    const counted = countedMap[l.variantId];
                    const diff = counted !== undefined ? counted - whStock : 0;
                    return (
                      <tr key={l.variantId}>
                        <td className="px-3 py-3">
                          <span className="font-bold text-foreground">{l.product.name}</span>{' '}
                          <span className="font-mono text-sm text-muted-foreground">({l.sku})</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold">{whStock}</td>
                        <td className="px-3 py-3 text-right">
                          <Input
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
                            className="ml-auto h-9 w-28 text-right font-mono"
                          />
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-bold ${
                            diff > 0
                              ? 'text-teal-700 dark:text-teal-400'
                              : diff < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-muted-foreground'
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
                <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                  <h3 className="mb-3 text-base font-bold text-foreground">
                    At-Risk Inventory Value by FEFO Expiry Bucket (BDT)
                  </h3>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={expiryChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                        <Tooltip
                          formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`}
                          contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                        />
                        <Bar dataKey="value" name="At-Risk Value (৳)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-border bg-card p-5 shadow-xs">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Batch Code</th>
                        <th className="py-2.5 pr-3">Product / SKU</th>
                        <th className="py-2.5 pr-3">Warehouse</th>
                        <th className="py-2.5 pr-3 text-right">Remaining</th>
                        <th className="py-2.5 pr-3 text-right">At-Risk Value</th>
                        <th className="py-2.5 pr-3">Expires</th>
                        <th className="py-2.5">Bucket</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {expiryRisk.items.map((b) => (
                        <tr key={b.batchId}>
                          <td className="py-2.5 pr-3 font-mono font-bold">{b.batchCode}</td>
                          <td className="py-2.5 pr-3">
                            <strong>{b.productName}</strong> ({b.sku})
                          </td>
                          <td className="py-2.5 pr-3 text-muted-foreground">{b.warehouseName}</td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold">
                            {b.remainingQuantity}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {formatBdt(b.valuePoisha)}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-muted-foreground">
                            {new Date(b.expiresAt).toLocaleDateString()}
                          </td>
                          <td className="py-2.5">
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
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Type</th>
                    <th className="py-2.5 pr-3">Warehouse</th>
                    <th className="py-2.5 pr-3">SKU</th>
                    <th className="py-2.5 pr-3 text-right">Delta</th>
                    <th className="py-2.5 pr-3 text-right">Balance</th>
                    <th className="py-2.5 pr-3 text-right">Cost</th>
                    <th className="py-2.5 pr-3">Note</th>
                    <th className="py-2.5">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {movements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-foreground">
                        {m.movementType}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-muted-foreground">
                        {m.warehouse?.code || '-'}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{m.variant.sku}</td>
                      <td
                        className={`py-2.5 pr-3 text-right font-mono font-bold ${
                          m.quantityDelta >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">{m.balanceAfter}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {formatBdt(m.totalCostPoisha)}
                      </td>
                      <td className="py-2.5 pr-3 text-muted-foreground">{m.note || '-'}</td>
                      <td className="py-2.5 text-muted-foreground">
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
        <form onSubmit={handleReceive} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">SKU / Variant *</Label>
            <AppSelect
              value={variantId}
              onValueChange={setVariantId}
              options={[
                { value: '', label: 'Select SKU...' },
                ...levels.map((l) => ({
                  value: l.variantId,
                  label: `${l.product.name} — ${l.sku} (${l.variantName})`,
                })),
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Warehouse</Label>
            <AppSelect
              value={whId}
              onValueChange={setWhId}
              options={warehouses.map((w) => ({
                value: w.id,
                label: `${w.name} (${w.code})`,
              }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Quantity (Base Unit) *</Label>
              <Input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Or Purchase Packs (e.g. Sheets)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={purchasePacks || ''}
                onChange={(e) => setPurchasePacks(Number(e.target.value))}
                placeholder="0 = use base qty"
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Unit Cost (৳) *</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                required
                value={unitCostBdt}
                onChange={(e) => setUnitCostBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Or Total Bill (৳)</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={totalPurchaseCostBdt || ''}
                onChange={(e) => setTotalPurchaseCostBdt(Number(e.target.value))}
                placeholder="Auto-calculates unit cost"
                className="font-mono"
              />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">Funding / Credit Account</Label>
            <AppSelect
              value={creditAccountCode}
              onValueChange={setCreditAccountCode}
              options={[
                { value: '2000', label: '2000 — Supplier Payable (Credit)' },
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1010', label: '1010 — Bank Accounts' },
                { value: '3000', label: '3000 — Owner Opening Capital' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Expiry Date (FEFO)</Label>
              <Input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Batch Code</Label>
              <Input
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                placeholder="Auto if blank"
                className="font-mono"
              />
            </div>
          </div>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Supplier invoice / reference note"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setReceiveOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Receive &amp; Post Batch
            </Button>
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
        <form onSubmit={handleAdjust} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">SKU / Variant *</Label>
            <AppSelect
              value={variantId}
              onValueChange={setVariantId}
              options={levels.map((l) => ({
                value: l.variantId,
                label: `${l.product.name} — ${l.sku}`,
              }))}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Adjustment Type</Label>
            <AppSelect
              value={adjAction}
              onValueChange={setAdjAction}
              options={[
                { value: 'DAMAGE_EXPIRY', label: 'Damaged / Expired Write-Off' },
                { value: 'ADJUSTMENT_SUB', label: 'Audit Shortage (Subtract)' },
                { value: 'ADJUSTMENT_ADD', label: 'Audit Surplus (Add)' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Quantity *</Label>
            <Input
              type="number"
              min={0.01}
              step="0.01"
              required
              value={adjQty}
              onChange={(e) => setAdjQty(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Reason *</Label>
            <Input
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Reason (required for audit log)"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Record Adjustment
            </Button>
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
        <form onSubmit={handleCreateWarehouse} className="space-y-4 text-sm">
          <Input
            required
            value={whName}
            onChange={(e) => setWhName(e.target.value)}
            placeholder="Warehouse Name (e.g., Dhaka Mirpur Hub) *"
          />
          <Input
            required
            value={whCode}
            onChange={(e) => setWhCode(e.target.value.toUpperCase())}
            placeholder="Code (e.g., DHK-WH2) *"
            className="font-mono uppercase"
          />
          <Input
            value={whAddress}
            onChange={(e) => setWhAddress(e.target.value)}
            placeholder="Address (optional)"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setNewWhOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Create Warehouse
            </Button>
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
        <form onSubmit={handleTransfer} className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">From Warehouse *</Label>
              <AppSelect
                value={fromWhId}
                onValueChange={setFromWhId}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.code})`,
                }))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">To Warehouse *</Label>
              <AppSelect
                value={toWhId}
                onValueChange={setToWhId}
                options={warehouses.map((w) => ({
                  value: w.id,
                  label: `${w.name} (${w.code})`,
                }))}
              />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">SKU / Variant *</Label>
            <AppSelect
              value={transferVarId}
              onValueChange={setTransferVarId}
              options={levels.map((l) => ({
                value: l.variantId,
                label: `${l.product.name} (${l.sku})`,
              }))}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Quantity *</Label>
            <Input
              type="number"
              min={1}
              required
              value={transferQty}
              onChange={(e) => setTransferQty(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <Input
            value={transferNote}
            onChange={(e) => setTransferNote(e.target.value)}
            placeholder="Transfer challan / driver note (optional)"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setTransferOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Execute Transfer
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
