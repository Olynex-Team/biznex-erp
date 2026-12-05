'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRightLeft,
  BookOpen,
  FileSpreadsheet,
  Package,
  PlusCircle,
  Printer,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, formatStockQty } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { CashBoxModal } from '@/components/CashBoxModal';
import {
  Badge,
  Button,
  KpiCard,
  PageHeader,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { apiDownload, apiRequest } from '@/lib/api';

interface PnlData {
  revenueLines: Array<{ code: string; name: string; amountPoisha: string }>;
  cogsLines: Array<{ code: string; name: string; amountPoisha: string }>;
  expenseLines: Array<{ code: string; name: string; amountPoisha: string }>;
  totalRevenuePoisha: string;
  totalCogsPoisha: string;
  grossProfitPoisha: string;
  grossMarginPct: number;
  totalExpensePoisha: string;
  netProfitPoisha: string;
  netMarginPct: number;
}

interface AccountRow {
  id: string;
  code: string;
  name: string;
  type: string;
  netBalancePoisha: string;
}

interface StockLevelRow {
  variantId: string;
  sku: string;
  variantName: string;
  stockUnit: string;
  displayQuantityOnHand: number;
  displayQuantityAvailable: number;
  avgUnitCostPoisha: string;
  product: { name: string; lowStockAlertAt?: number };
}

interface SupplierDueRow {
  id: string;
  name: string;
  phone?: string | null;
  totalBilledPoisha: string;
  totalPaidPoisha: string;
  outstandingPayablePoisha: string;
}

interface CostAnalyticsData {
  manufacturing: {
    totalUnitsProduced: number;
    products: Array<{
      sku: string;
      productName: string;
      unitsProduced: number;
      unitsSold: number;
      variableUnitCostPoisha: string;
      fullLoadedUnitCostPoisha: string;
      avgSellingPricePoisha: string;
      loadedMarginPct: number;
    }>;
  };
  machineHours: {
    totalJobs: number;
    totalAreaSqFt: number;
    totalMachineHours: number;
    totalBilledRevenuePoisha: string;
    scrapRecoveredPoisha: string;
    netContributionPoisha: string;
  };
}

interface MarketingSummaryData {
  summary: {
    totalAdSpendPoisha: string;
    deliveredRevenuePoisha: string;
    deliveredRoas: number;
    costPerDeliveredOrderPoisha: string;
    deliveredOrders: number;
  };
}

type ReportTab = 'PROFIT' | 'CASHBOX' | 'STOCK' | 'DUE' | 'UNIT_ADS';

export function ReportsHubClient({ businessId }: { businessId: string }) {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<ReportTab>('PROFIT');
  const [pnl, setPnl] = useState<PnlData | null>(null);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [levels, setLevels] = useState<StockLevelRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDueRow[]>([]);
  const [costAnalytics, setCostAnalytics] = useState<CostAnalyticsData | null>(null);
  const [marketing, setMarketing] = useState<MarketingSummaryData | null>(null);
  const [cashBoxOpen, setCashBoxOpen] = useState(false);
  const [cashBoxDefault, setCashBoxDefault] = useState<
    'OWNER_DEPOSIT' | 'OWNER_WITHDRAWAL' | 'TRANSFER'
  >('OWNER_DEPOSIT');

  async function loadAll() {
    try {
      const [p, accts, lvls, sups, ca, mkt] = await Promise.all([
        apiRequest<PnlData>(`/businesses/${businessId}/ledger/statements/pnl`).catch(
          () => null,
        ),
        apiRequest<AccountRow[]>(`/businesses/${businessId}/ledger/accounts`).catch(
          () => [],
        ),
        apiRequest<StockLevelRow[]>(`/businesses/${businessId}/inventory/levels`).catch(
          () => [],
        ),
        apiRequest<SupplierDueRow[]>(
          `/businesses/${businessId}/procurement/suppliers`,
        ).catch(() => []),
        apiRequest<CostAnalyticsData>(
          `/businesses/${businessId}/production/cost-analytics?period=THIS_MONTH`,
        ).catch(() => null),
        apiRequest<MarketingSummaryData>(
          `/businesses/${businessId}/marketing/analytics`,
        ).catch(() => null),
      ]);
      setPnl(p);
      setAccounts(accts);
      setLevels(lvls);
      setSuppliers(sups);
      setCostAnalytics(ca);
      setMarketing(mkt);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load reports');
    }
  }

  useEffect(() => {
    void loadAll();
  }, [businessId]);

  useEffect(() => {
    if (searchParams.get('cashbox') === '1') {
      setTab('CASHBOX');
      setCashBoxDefault('OWNER_DEPOSIT');
      setCashBoxOpen(true);
    }
  }, [searchParams]);

  const acctMap = useMemo(
    () => new Map(accounts.map((a) => [a.code, BigInt(a.netBalancePoisha || '0')])),
    [accounts],
  );

  const cashBal = acctMap.get('1000') ?? 0n;
  const bankBal = acctMap.get('1010') ?? 0n;
  const mfsBal = acctMap.get('1020') ?? 0n;
  const totalLiquid = cashBal + bankBal + mfsBal;

  const codReceivable = acctMap.get('1100') ?? 0n;
  const customerDue = acctMap.get('1110') ?? 0n;
  const totalPaona = codReceivable + customerDue;

  const supplierPayable = acctMap.get('2000') ?? 0n;
  const vatPayable = acctMap.get('2300') ?? 0n;
  const totalDena = supplierPayable + vatPayable;

  const rawStockVal = acctMap.get('1200') ?? 0n;
  const wipStockVal = acctMap.get('1210') ?? 0n;
  const finishedStockVal = acctMap.get('1220') ?? 0n;
  const packagingVal = acctMap.get('1230') ?? 0n;
  const gasConsumableVal = acctMap.get('1250') ?? 0n;
  const totalInventoryVal =
    rawStockVal + wipStockVal + finishedStockVal + packagingVal + gasConsumableVal;

  async function handleExportExcel() {
    try {
      await apiDownload(
        `/businesses/${businessId}/reports/export/financials.xlsx`,
        `biznex-reports-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      toast.success('Excel financial workbook downloaded!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Excel export failed');
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="Business Reports & Cash Box (রিপোর্ট ও ক্যাশ বক্স)"
          subtitle="Plain-language Profit & Loss, Cash/Bank/bKash balances, Stock value, Due (বাকি) list & Product cost — zero accounting jargon"
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => {
                  setCashBoxDefault('OWNER_DEPOSIT');
                  setCashBoxOpen(true);
                }}
              >
                <PlusCircle className="h-4 w-4" /> Add / Transfer Cash
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleExportExcel}
                className="bg-emerald-700 text-white hover:bg-emerald-800"
              >
                <FileSpreadsheet className="h-4 w-4" /> Excel (.xlsx)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" /> Print
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href={`/b/${businessId}/accounting`}>
                  <BookOpen className="h-4 w-4" /> Full Accountant / Mushak-6.3
                </Link>
              </Button>
            </div>
          }
        />

        {/* Quick Top Strip */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Cash & Bank in Hand"
            value={formatBdt(totalLiquid)}
            icon={Wallet}
            tone="teal"
            sub={`Cash ${formatBdt(cashBal)} · Bank ${formatBdt(bankBal)}`}
          />
          <KpiCard
            label="Total Stock Value"
            value={formatBdt(totalInventoryVal)}
            icon={Package}
            sub={`Finished ${formatBdt(finishedStockVal)} · Raw ${formatBdt(rawStockVal)}`}
          />
          <KpiCard
            label="People Owe You (পাওনা)"
            value={formatBdt(totalPaona)}
            icon={Users}
            sub={`Courier COD ${formatBdt(codReceivable)} · B2B/Due ${formatBdt(customerDue)}`}
          />
          <KpiCard
            label="You Owe Suppliers (দেনা)"
            value={formatBdt(totalDena)}
            icon={TrendingUp}
            tone={totalDena > 0n ? 'amber' : 'default'}
            sub={`Supplier Baki ${formatBdt(supplierPayable)} · VAT ${formatBdt(vatPayable)}`}
          />
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as ReportTab)} className="print:hidden">
          <TabsList className="flex-wrap">
            <TabsTrigger value="PROFIT">Profit &amp; Loss (লাভ-ক্ষতি)</TabsTrigger>
            <TabsTrigger value="CASHBOX">Cash &amp; Bank Box (ক্যাশ বক্স)</TabsTrigger>
            <TabsTrigger value="STOCK">Stock Report (স্টক)</TabsTrigger>
            <TabsTrigger value="DUE">Due / Baki List (পাওনা ও দেনা)</TabsTrigger>
            <TabsTrigger value="UNIT_ADS">Unit Cost &amp; Ads</TabsTrigger>
          </TabsList>
        </Tabs>

        {/* TAB 1: PLAIN PROFIT & LOSS */}
        {tab === 'PROFIT' && pnl && (
          <div className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Total Sales</p>
                <p className="mt-1 font-mono text-xl font-extrabold text-foreground">
                  {formatBdt(pnl.totalRevenuePoisha)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Product / Material Cost
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-amber-700 dark:text-amber-400">
                  {formatBdt(pnl.totalCogsPoisha)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Rent, Ads &amp; Running Bills
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-rose-700 dark:text-rose-400">
                  {formatBdt(pnl.totalExpensePoisha)}
                </p>
              </div>
              <div className="rounded-xl border border-teal-300 bg-teal-50/50 p-3.5 dark:border-teal-800 dark:bg-teal-950/30">
                <p className="text-xs font-semibold uppercase text-teal-800 dark:text-teal-300">
                  Net Profit ({pnl.netMarginPct.toFixed(1)}%)
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-teal-700 dark:text-teal-300">
                  {formatBdt(pnl.netProfitPoisha)}
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-border p-4">
                <h3 className="mb-2.5 text-sm font-bold text-foreground">Sales Breakdown</h3>
                <div className="space-y-1.5 text-sm">
                  {pnl.revenueLines.length === 0 ? (
                    <p className="text-muted-foreground">No sales recorded yet.</p>
                  ) : (
                    pnl.revenueLines.map((l) => (
                      <div key={l.code} className="flex justify-between">
                        <span className="text-muted-foreground">{l.name}</span>
                        <span className="font-mono font-semibold text-foreground">
                          {formatBdt(l.amountPoisha)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-border p-4">
                <h3 className="mb-2.5 text-sm font-bold text-foreground">
                  Expenses Breakdown (Rent, Ads, Bills)
                </h3>
                <div className="space-y-1.5 text-sm">
                  {pnl.expenseLines.length === 0 ? (
                    <p className="text-muted-foreground">No operating expenses recorded yet.</p>
                  ) : (
                    pnl.expenseLines.map((l) => (
                      <div key={l.code} className="flex justify-between">
                        <span className="text-muted-foreground">{l.name}</span>
                        <span className="font-mono font-semibold text-foreground">
                          {formatBdt(l.amountPoisha)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLAIN CASH & BANK BOX */}
        {tab === 'CASHBOX' && (
          <div className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Your Cash, Bank &amp; bKash/MFS Balances
                </h3>
                <p className="text-sm text-muted-foreground">
                  Add starting cash, owner capital, withdraw drawings, or transfer money between
                  Cash and Bank in 1 click.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => {
                    setCashBoxDefault('OWNER_DEPOSIT');
                    setCashBoxOpen(true);
                  }}
                >
                  <PlusCircle className="h-4 w-4" /> Add Money / Capital
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCashBoxDefault('TRANSFER');
                    setCashBoxOpen(true);
                  }}
                >
                  <ArrowRightLeft className="h-4 w-4" /> Transfer Cash ↔ Bank
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCashBoxDefault('OWNER_WITHDRAWAL');
                    setCashBoxOpen(true);
                  }}
                >
                  <Wallet className="h-4 w-4" /> Withdraw
                </Button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs font-bold uppercase text-muted-foreground">
                  Cash in Hand (ক্যাশ)
                </p>
                <p className="mt-1.5 font-mono text-2xl font-extrabold text-foreground">
                  {formatBdt(cashBal)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs font-bold uppercase text-muted-foreground">
                  Bank Accounts (ব্যাংক)
                </p>
                <p className="mt-1.5 font-mono text-2xl font-extrabold text-foreground">
                  {formatBdt(bankBal)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/35 p-4">
                <p className="text-xs font-bold uppercase text-muted-foreground">
                  bKash / Nagad / MFS
                </p>
                <p className="mt-1.5 font-mono text-2xl font-extrabold text-foreground">
                  {formatBdt(mfsBal)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: STOCK REPORT */}
        {tab === 'STOCK' && (
          <div className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-border bg-muted/35 p-3">
                <p className="text-xs text-muted-foreground">Raw Materials / Sheets</p>
                <p className="mt-1 font-mono text-lg font-extrabold">{formatBdt(rawStockVal)}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-3">
                <p className="text-xs text-muted-foreground">Finished Products Ready</p>
                <p className="mt-1 font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                  {formatBdt(finishedStockVal)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-3">
                <p className="text-xs text-muted-foreground">Packaging Materials</p>
                <p className="mt-1 font-mono text-lg font-extrabold">{formatBdt(packagingVal)}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/35 p-3">
                <p className="text-xs text-muted-foreground">Gas &amp; Consumables</p>
                <p className="mt-1 font-mono text-lg font-extrabold">
                  {formatBdt(gasConsumableVal)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3">Item / SKU</th>
                    <th className="py-2 pr-3 text-right">Available Stock</th>
                    <th className="py-2 pr-3 text-right">Avg Cost / Unit</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {levels.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-muted-foreground">
                        No stock items found yet.
                      </td>
                    </tr>
                  ) : (
                    levels.map((l) => {
                      const threshold = l.product?.lowStockAlertAt ?? 5;
                      const low = l.displayQuantityAvailable <= threshold;
                      return (
                        <tr key={l.variantId}>
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold text-foreground">{l.product?.name}</p>
                            <p className="font-mono text-xs text-muted-foreground">{l.sku}</p>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold">
                            {formatStockQty(l.displayQuantityAvailable, l.stockUnit)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {formatBdt(l.avgUnitCostPoisha, { showDecimals: true })}
                          </td>
                          <td className="py-2.5 text-right">
                            <Badge variant={low ? 'destructive' : 'secondary'}>
                              {low ? 'Low Stock' : 'Healthy'}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: DUE / BAKI LIST */}
        {tab === 'DUE' && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
              <h3 className="mb-3 text-base font-bold text-foreground">
                You Owe Suppliers — Supplier Baki (মহাজন দেনা)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3">Supplier</th>
                      <th className="py-2 pr-3 text-right">Total Billed</th>
                      <th className="py-2 pr-3 text-right">Paid</th>
                      <th className="py-2 text-right">Due (বাকি)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 font-mono">
                    {suppliers.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center font-sans text-muted-foreground">
                          No suppliers added yet.
                        </td>
                      </tr>
                    ) : (
                      suppliers.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2.5 pr-3 font-sans">
                            <p className="font-semibold text-foreground">{s.name}</p>
                            {s.phone && <p className="text-xs text-muted-foreground">{s.phone}</p>}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {formatBdt(s.totalBilledPoisha)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-teal-700 dark:text-teal-400">
                            {formatBdt(s.totalPaidPoisha)}
                          </td>
                          <td className="py-2.5 text-right font-bold text-amber-700 dark:text-amber-400">
                            {formatBdt(s.outstandingPayablePoisha)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 shadow-xs space-y-4">
              <h3 className="text-base font-bold text-foreground">
                People Owe You — Market Receivable (পাওনা)
              </h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/35 p-3.5">
                  <div>
                    <p className="font-semibold text-foreground">Courier COD Receivable</p>
                    <p className="text-xs text-muted-foreground">
                      Delivered parcels waiting for Steadfast / Pathao / Rider payout
                    </p>
                  </div>
                  <span className="font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                    {formatBdt(codReceivable)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/35 p-3.5">
                  <div>
                    <p className="font-semibold text-foreground">Customer &amp; Dealer Baki</p>
                    <p className="text-xs text-muted-foreground">
                      Unpaid B2B dealer invoices &amp; showroom credit sales
                    </p>
                  </div>
                  <span className="font-mono text-lg font-extrabold text-foreground">
                    {formatBdt(customerDue)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/b/${businessId}/couriers`}>Settle Courier COD</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/b/${businessId}/procurement`}>Pay Suppliers</Link>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: UNIT COST & AD ROAS */}
        {tab === 'UNIT_ADS' && (
          <div className="space-y-5">
            {costAnalytics && costAnalytics.manufacturing.products.length > 0 && (
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Factory Unit Costing (Making Cost vs. Selling Price)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Product</th>
                        <th className="py-2 pr-3 text-right">Made / Sold</th>
                        <th className="py-2 pr-3 text-right">Direct Cost / Unit</th>
                        <th className="py-2 pr-3 text-right">Full Loaded Cost</th>
                        <th className="py-2 text-right">Avg Selling Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 font-mono">
                      {costAnalytics.manufacturing.products.map((p) => (
                        <tr key={p.sku}>
                          <td className="py-2.5 pr-3 font-sans font-bold text-foreground">
                            {p.productName} ({p.sku})
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {p.unitsProduced} / {p.unitsSold}
                          </td>
                          <td className="py-2.5 pr-3 text-right">
                            {formatBdt(p.variableUnitCostPoisha, { showDecimals: true })}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold text-amber-700 dark:text-amber-400">
                            {formatBdt(p.fullLoadedUnitCostPoisha, { showDecimals: true })}
                          </td>
                          <td className="py-2.5 text-right font-bold text-teal-700 dark:text-teal-400">
                            {formatBdt(p.avgSellingPricePoisha, { showDecimals: true })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {costAnalytics && costAnalytics.machineHours.totalJobs > 0 && (
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Laser Cutting &amp; Fabrication Summary (This Month)
                </h3>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Total Jobs / Area</p>
                    <p className="mt-1 font-mono font-bold">
                      {costAnalytics.machineHours.totalJobs} jobs ·{' '}
                      {costAnalytics.machineHours.totalAreaSqFt} sqft
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Billed Laser Revenue</p>
                    <p className="mt-1 font-mono font-bold text-teal-700 dark:text-teal-400">
                      {formatBdt(costAnalytics.machineHours.totalBilledRevenuePoisha)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Scrap Recovered</p>
                    <p className="mt-1 font-mono font-bold">
                      {formatBdt(costAnalytics.machineHours.scrapRecoveredPoisha)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Net Machine Contribution</p>
                    <p className="mt-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatBdt(costAnalytics.machineHours.netContributionPoisha)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {marketing && (
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-base font-bold text-foreground">
                    Facebook / Marketing Ad Performance
                  </h3>
                  <Button asChild size="xs" variant="outline">
                    <Link href={`/b/${businessId}/marketing`}>Open Full Ad ROAS</Link>
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Total Ad Spend</p>
                    <p className="mt-1 font-mono font-bold text-amber-700 dark:text-amber-400">
                      {formatBdt(marketing.summary.totalAdSpendPoisha)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Delivered Revenue</p>
                    <p className="mt-1 font-mono font-bold">
                      {formatBdt(marketing.summary.deliveredRevenuePoisha)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Delivered ROAS</p>
                    <p className="mt-1 font-mono font-bold text-teal-700 dark:text-teal-400">
                      {marketing.summary.deliveredRoas.toFixed(2)}x
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/35 p-3">
                    <p className="text-xs text-muted-foreground">Cost / Delivered Order</p>
                    <p className="mt-1 font-mono font-bold">
                      {formatBdt(marketing.summary.costPerDeliveredOrderPoisha, {
                        showDecimals: true,
                      })}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <CashBoxModal
        businessId={businessId}
        open={cashBoxOpen}
        onClose={() => setCashBoxOpen(false)}
        onSuccess={() => void loadAll()}
        defaultAction={cashBoxDefault}
      />
    </AppShell>
  );
}
