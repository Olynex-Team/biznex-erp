'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Download,
  FileSpreadsheet,
  LayoutGrid,
  List,
  PlusCircle,
  Search,
  ShieldAlert,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { SmartInsightsPanel } from '@/components/SmartInsightsPanel';
import {
  AppSelect,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  KpiCard,
  PageHeader,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
import { useLocale } from '@/i18n/LocaleProvider';
import { apiDownload, apiRequest } from '@/lib/api';

interface MotherOverview {
  counts: {
    businesses: number;
    activeBusinesses: number;
    activeUsers: number;
    masterFraudEntries: number;
  };
  orderFunnel?: {
    rawOrders: number;
    confirmedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    offlinePosSales: number;
  };
  consolidated: {
    totalRevenuePoisha: string;
    totalCogsPoisha: string;
    totalExpensePoisha: string;
    totalHqExpensePoisha?: string;
    totalNetProfitPoisha: string;
    totalOperatingProfitPoisha?: string;
    totalFixedInvestmentPoisha?: string;
    totalRecoveredCapexPoisha?: string;
    groupNetProfitAfterHqPoisha?: string;
    totalProfitMarginPct: number;
    totalCashBankMfsPoisha: string;
    totalCourierReceivablePoisha: string;
    totalB2bReceivablePoisha?: string;
    totalInventoryAssetPoisha?: string;
    totalPayablePoisha: string;
    netLiquidPositionPoisha?: string;
  };
  businesses: Array<{
    id: string;
    name: string;
    slug: string;
    invoicePrefix: string;
    templateKey: string;
    isActive: boolean;
    counts: {
      memberships: number;
      warehouses: number;
      websiteConnectors: number;
      journalEntries: number;
      fraudBlacklistEntries: number;
    };
    financials: {
      revenuePoisha: string;
      operatingProfitPoisha?: string;
      netProfitPoisha: string;
      profitMarginPct: number;
      totalInvestedPoisha?: string;
      totalRecoveredPoisha?: string;
      paybackPct?: number;
      cashBankMfsPoisha: string;
      courierReceivablePoisha: string;
      inventoryAssetPoisha?: string;
    };
  }>;
  recentAudits: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
    actor?: { fullName: string; email: string } | null;
    business?: { name: string } | null;
  }>;
}

interface MotherAnalytics {
  months: number;
  monthlySeries: Array<{
    monthKey: string;
    label: string;
    revenuePoisha: string;
    cogsPoisha: string;
    expensePoisha: string;
    hqExpensePoisha: string;
    netProfitPoisha: string;
    ordersCount: number;
    deliveredCount: number;
    returnedCount: number;
  }>;
  businessComparison: Array<{
    id: string;
    name: string;
    invoicePrefix: string;
    templateKey: string;
    counts: { memberships: number; websiteConnectors: number; journalEntries: number };
    financials: {
      revenuePoisha: string;
      cogsPoisha: string;
      expensePoisha: string;
      netProfitPoisha: string;
      profitMarginPct: number;
      cashBankMfsPoisha: string;
      courierReceivablePoisha: string;
      inventoryAssetPoisha: string;
    };
    orderStats: {
      online: number;
      delivered: number;
      returned: number;
      pos: number;
      deliveryRatePct: number;
      returnRatePct: number;
    };
  }>;
}

export default function MotherDashboardPage() {
  const { t } = useLocale();
  const [data, setData] = useState<MotherOverview | null>(null);
  const [analytics, setAnalytics] = useState<MotherAnalytics | null>(null);
  const [period, setPeriod] = useState<string>('ALL');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [months, setMonths] = useState(6);
  const [viewMode, setViewMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [auditSearch, setAuditSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (period && period !== 'ALL') qs.set('period', period);
    if (period === 'CUSTOM') {
      if (customFrom) qs.set('from', customFrom);
      if (customTo) qs.set('to', customTo);
    }
    const overviewUrl = qs.toString()
      ? `/mother/overview?${qs.toString()}`
      : '/mother/overview';

    Promise.all([
      apiRequest<MotherOverview>(overviewUrl),
      apiRequest<MotherAnalytics>(`/mother/analytics?months=${months}`),
    ])
      .then(([ov, an]) => {
        setData(ov);
        setAnalytics(an);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load overview'),
      );
  }, [months, period, customFrom, customTo]);

  const chartSeries = useMemo(() => {
    if (!analytics) return [];
    return analytics.monthlySeries.map((m) => ({
      label: m.label,
      revenue: Math.round(poishaToBdt(m.revenuePoisha)),
      costs: Math.round(
        poishaToBdt(
          BigInt(m.cogsPoisha) + BigInt(m.expensePoisha) + BigInt(m.hqExpensePoisha),
        ),
      ),
      netProfit: Math.round(poishaToBdt(m.netProfitPoisha)),
      orders: m.ordersCount,
    }));
  }, [analytics]);

  const bizChartData = useMemo(() => {
    if (!analytics) return [];
    return analytics.businessComparison.slice(0, 8).map((b) => ({
      name: b.invoicePrefix || b.name.slice(0, 10),
      fullName: b.name,
      revenue: Math.round(poishaToBdt(b.financials.revenuePoisha)),
      netProfit: Math.round(poishaToBdt(b.financials.netProfitPoisha)),
    }));
  }, [analytics]);

  const filteredAudits = useMemo(() => {
    if (!data) return [];
    const q = auditSearch.trim().toLowerCase();
    if (!q) return data.recentAudits;
    return data.recentAudits.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        (a.business?.name || 'Mother HQ').toLowerCase().includes(q) ||
        (a.actor?.fullName || '').toLowerCase().includes(q),
    );
  }, [data, auditSearch]);

  function handleExportLeaderboardCsv() {
    if (!analytics) return;
    exportToCsv(
      'biznex-portfolio-comparison.csv',
      [
        'Business',
        'Prefix',
        'Template',
        'Revenue (BDT)',
        'Net Profit (BDT)',
        'Margin %',
        'Online Orders',
        'POS Sales',
        'Delivery Rate %',
        'Return Rate %',
        'Cash/Bank (BDT)',
        'Pending COD (BDT)',
        'Inventory Asset (BDT)',
      ],
      analytics.businessComparison.map((b) => [
        b.name,
        b.invoicePrefix,
        b.templateKey,
        poishaToBdt(b.financials.revenuePoisha),
        poishaToBdt(b.financials.netProfitPoisha),
        b.financials.profitMarginPct.toFixed(2),
        b.orderStats.online,
        b.orderStats.pos,
        b.orderStats.deliveryRatePct,
        b.orderStats.returnRatePct,
        poishaToBdt(b.financials.cashBankMfsPoisha),
        poishaToBdt(b.financials.courierReceivablePoisha),
        poishaToBdt(b.financials.inventoryAssetPoisha),
      ]),
    );
    toast.success('Exported business leaderboard CSV');
  }

  return (
    <AppShell>
      {error && (
        <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={t.mother.title}
            subtitle={t.mother.subtitle}
            badge={`${data.counts.activeBusinesses} Active Business(es)`}
            actions={
              <>
                <AppSelect
                  value={period}
                  onValueChange={(v) => setPeriod(v)}
                  triggerClassName="w-40"
                  options={[
                    { value: 'ALL', label: 'All Time (P&L)' },
                    { value: 'TODAY', label: 'Today' },
                    { value: 'THIS_MONTH', label: 'This Month' },
                    { value: 'LAST_MONTH', label: 'Last Month' },
                    { value: 'THIS_QUARTER', label: 'This Quarter' },
                    { value: 'CUSTOM', label: 'Custom Dates' },
                  ]}
                />
                {period === 'CUSTOM' && (
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="h-9 w-36 text-xs"
                    />
                    <Input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="h-9 w-36 text-xs"
                    />
                  </div>
                )}
                <AppSelect
                  value={String(months)}
                  onValueChange={(v) => setMonths(Number(v))}
                  triggerClassName="w-40"
                  options={[
                    { value: '3', label: 'Last 3 Months' },
                    { value: '6', label: 'Last 6 Months' },
                    { value: '12', label: 'Last 12 Months' },
                  ]}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportLeaderboardCsv}
                >
                  <Download className="h-4 w-4" />
                  <span>{t.common.exportCsv}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  onClick={async () => {
                    try {
                      await apiDownload(
                        '/mother/reports/export/portfolio.xlsx',
                        'biznex-mother-portfolio.xlsx',
                      );
                      toast.success('Downloaded Mother Portfolio Excel (.xlsx)');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Export failed');
                    }
                  }}
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Portfolio (.xlsx)</span>
                </Button>
                <Button asChild variant="brand" size="sm">
                  <Link href="/mother/businesses/new">
                    <PlusCircle className="h-4 w-4" />
                    <span>{t.nav.createBusiness}</span>
                  </Link>
                </Button>
              </>
            }
          />

          {/* Smart Holding Intelligence: Group Health Score, Insights & Setup Checklist */}
          <SmartInsightsPanel mode="mother" />

          {/* Consolidated Financial KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label={t.mother.consolidatedRevenue}
              value={formatBdt(data.consolidated.totalRevenuePoisha)}
              icon={TrendingUp}
              sub={
                <>
                  COGS + Expenses:{' '}
                  <strong className="text-slate-700">
                    {formatBdt(
                      BigInt(data.consolidated.totalCogsPoisha) +
                        BigInt(data.consolidated.totalExpensePoisha),
                    )}
                  </strong>
                </>
              }
            />
            <KpiCard
              label={t.mother.groupNetProfit}
              value={formatBdt(
                data.consolidated.totalOperatingProfitPoisha ??
                  data.consolidated.groupNetProfitAfterHqPoisha ??
                  data.consolidated.totalNetProfitPoisha,
              )}
              tone="teal"
              icon={Wallet}
              badge={`${data.consolidated.totalProfitMarginPct.toFixed(1)}%`}
              sub={
                <span className="text-teal-800 dark:text-teal-300">
                  CAPEX: {formatBdt(data.consolidated.totalRecoveredCapexPoisha ?? '0')} /{' '}
                  {formatBdt(data.consolidated.totalFixedInvestmentPoisha ?? '0')} · HQ{' '}
                  {formatBdt(data.consolidated.totalHqExpensePoisha ?? '0')}
                </span>
              }
            />
            <KpiCard
              label={t.mother.cashBridge}
              value={formatBdt(data.consolidated.totalCashBankMfsPoisha)}
              icon={Truck}
              sub={
                <>
                  COD {formatBdt(data.consolidated.totalCourierReceivablePoisha)} · B2B{' '}
                  {formatBdt(data.consolidated.totalB2bReceivablePoisha ?? '0')} · Payables{' '}
                  {formatBdt(data.consolidated.totalPayablePoisha)}
                </>
              }
            />
            <KpiCard
              label={t.mother.activeFootprint}
              value={`${data.counts.activeBusinesses} Businesses`}
              tone="indigo"
              icon={Building2}
              sub={
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" /> {data.counts.activeUsers} staff
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-600">
                    <ShieldAlert className="h-3.5 w-3.5" />{' '}
                    {data.counts.masterFraudEntries} fraud entries
                  </span>
                </div>
              }
            />
          </div>

          {/* Interactive Recharts BI Section */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {t.mother.revenueVsExpensesChart}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Monthly ledger revenue vs. COGS + OpEx + HQ Overhead (BDT)
                  </p>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      tickFormatter={(v) => `৳${Number(v).toLocaleString('en-IN')}`}
                    />
                    <Tooltip
                      formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                      contentStyle={{ fontSize: '13px', borderRadius: '10px', borderColor: '#e2e8f0' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="revenue" name="Revenue (৳)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="costs" name="COGS & OpEx (৳)" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="netProfit"
                      name="Net Profit (৳)"
                      stroke="#0f172a"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-4">
              <h3 className="text-base font-bold text-foreground">
                {t.mother.businessComparison}
              </h3>
              <p className="mb-3 text-sm text-muted-foreground">
                Revenue &amp; Net Profit contribution by brand
              </p>
              {bizChartData.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                  Create your first business to compare performance
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={bizChartData} layout="vertical" margin={{ top: 5, right: 16, left: 8, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis dataKey="name" type="category" width={54} tick={{ fontSize: 12, fill: '#0f172a', fontWeight: 700 }} />
                      <Tooltip
                        formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                        contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                      />
                      <Bar dataKey="revenue" name="Revenue" fill="#0f172a" radius={[0, 4, 4, 0]} />
                      <Bar dataKey="netProfit" name="Net Profit" fill="#10b981" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Consolidated Order Funnel Strip */}
          {data.orderFunnel && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: 'Raw Online Orders', val: data.orderFunnel.rawOrders, tone: 'text-foreground' },
                { label: 'Confirmed', val: data.orderFunnel.confirmedOrders, tone: 'text-blue-700 dark:text-blue-400' },
                { label: 'Delivered', val: data.orderFunnel.deliveredOrders, tone: 'text-teal-700 dark:text-teal-400' },
                { label: 'Returned', val: data.orderFunnel.returnedOrders, tone: 'text-rose-600 dark:text-rose-400' },
                { label: 'Offline POS Sales', val: data.orderFunnel.offlinePosSales, tone: 'text-indigo-700 dark:text-indigo-400' },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs">
                  <p className="text-sm font-medium text-muted-foreground">{s.label}</p>
                  <p className={`mt-1 font-mono text-xl font-extrabold tabular-nums ${s.tone}`}>{s.val}</p>
                </div>
              ))}
            </div>
          )}

          {/* Business Workspaces / Leaderboard */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {t.mother.workspacesHeading}
                </h2>
                <p className="text-xs text-slate-500">
                  Each business maintains isolated stock, couriers, storefront keys, and its own 37-account ledger.
                </p>
              </div>
              <Tabs
                value={viewMode}
                onValueChange={(v) => setViewMode(v as 'CARDS' | 'TABLE')}
              >
                <TabsList>
                  <TabsTrigger value="CARDS">
                    <LayoutGrid className="h-4 w-4" />
                    <span>Cards</span>
                  </TabsTrigger>
                  <TabsTrigger value="TABLE">
                    <List className="h-4 w-4" />
                    <span>Leaderboard</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            {data.businesses.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="Your ERP Starts Completely Fresh"
                description="Create your first business profile (e.g., Khamari Agro, Axvoro BD, Cutnex, or Asfa Food). Biznex automatically provisions its warehouse, 37-account Chart of Accounts, and Website Connector keys."
                action={
                  <Button asChild variant="default" size="sm">
                    <Link href="/mother/businesses/new">
                      <PlusCircle className="h-4 w-4" />
                      <span>Launch Business Setup Wizard</span>
                    </Link>
                  </Button>
                }
              />
            ) : viewMode === 'CARDS' ? (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.businesses.map((biz) => {
                  const comp = analytics?.businessComparison.find((c) => c.id === biz.id);
                  return (
                    <Link
                      key={biz.id}
                      href={`/b/${biz.id}`}
                      className="group rounded-xl border border-border bg-card p-5 transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-500 hover:shadow-md"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <Badge variant="secondary" className="font-mono">
                            {biz.invoicePrefix}
                          </Badge>
                          <h3 className="mt-2 text-base font-bold text-foreground group-hover:text-teal-700 dark:group-hover:text-teal-400">
                            {biz.name}
                          </h3>
                          <p className="text-sm text-muted-foreground">
                            {biz.templateKey.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-teal-600" />
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-3 text-sm">
                        <div>
                          <span className="text-xs text-muted-foreground">Revenue</span>
                          <p className="font-mono font-bold text-foreground tabular-nums">
                            {formatBdt(biz.financials.revenuePoisha)}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Operating Profit</span>
                          <p
                            className={`font-mono font-bold tabular-nums ${
                              BigInt(
                                biz.financials.operatingProfitPoisha ??
                                  biz.financials.netProfitPoisha,
                              ) >= 0n
                                ? 'text-teal-700 dark:text-teal-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {formatBdt(
                              biz.financials.operatingProfitPoisha ??
                                biz.financials.netProfitPoisha,
                            )}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-muted-foreground">Margin</span>
                          <p className="font-mono font-bold text-foreground tabular-nums">
                            {biz.financials.profitMarginPct.toFixed(1)}%
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span>{biz.counts.websiteConnectors} stores</span>
                        <span>·</span>
                        <span>{biz.counts.memberships} staff</span>
                        {BigInt(biz.financials.totalInvestedPoisha ?? '0') > 0n && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                              CAPEX {(biz.financials.paybackPct ?? 0).toFixed(1)}%
                            </span>
                          </>
                        )}
                        {comp && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-teal-700 dark:text-teal-400">
                              {comp.orderStats.deliveryRatePct}% deliv
                            </span>
                          </>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-3 font-semibold">Business</th>
                      <th className="px-3 py-3 text-right font-semibold">Revenue</th>
                      <th className="px-3 py-3 text-right font-semibold">Net Profit</th>
                      <th className="px-3 py-3 text-right font-semibold">Margin %</th>
                      <th className="px-3 py-3 text-right font-semibold">Deliv / Ret</th>
                      <th className="px-3 py-3 text-right font-semibold">Cash &amp; Bank</th>
                      <th className="px-3 py-3 text-right font-semibold">Pending COD</th>
                      <th className="px-3 py-3 text-right font-semibold">Inventory</th>
                      <th className="px-3 py-3 text-right font-semibold">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {(analytics?.businessComparison ?? []).map((b) => (
                      <tr key={b.id} className="hover:bg-muted/30">
                        <td className="px-3 py-3">
                          <Badge variant="secondary" className="mr-2 font-mono">
                            {b.invoicePrefix}
                          </Badge>
                          <span className="font-bold text-foreground">{b.name}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                          {formatBdt(b.financials.revenuePoisha)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${
                            BigInt(b.financials.netProfitPoisha) >= 0n
                              ? 'text-teal-700 dark:text-teal-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {formatBdt(b.financials.netProfitPoisha)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {b.financials.profitMarginPct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-3 text-right font-mono">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {b.orderStats.deliveryRatePct}%
                          </span>
                          {' / '}
                          <span className="text-rose-600 dark:text-rose-400">
                            {b.orderStats.returnRatePct}%
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {formatBdt(b.financials.cashBankMfsPoisha)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                          {formatBdt(b.financials.courierReceivablePoisha)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          {formatBdt(b.financials.inventoryAssetPoisha)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <Button asChild variant="default" size="xs">
                            <Link href={`/b/${b.id}`}>
                              <span>Open</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Searchable Audit Trail */}
          <Card>
            <CardContent className="pt-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-foreground">
                  {t.mother.auditTrail}
                </h2>
                <div className="relative w-full max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter action, business, actor..."
                    className="pl-9"
                  />
                </div>
              </div>
              {filteredAudits.length === 0 ? (
                <p className="text-sm text-muted-foreground">No audit events match your filter.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-4 font-semibold">Action</th>
                        <th className="py-2.5 pr-4 font-semibold">Business</th>
                        <th className="py-2.5 pr-4 font-semibold">Actor</th>
                        <th className="py-2.5 font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {filteredAudits.map((log) => (
                        <tr key={log.id} className="hover:bg-muted/30">
                          <td className="py-2.5 pr-4 font-mono font-semibold text-foreground">
                            {log.action}
                          </td>
                          <td className="py-2.5 pr-4 text-muted-foreground">
                            {log.business?.name || 'Mother HQ'}
                          </td>
                          <td className="py-2.5 pr-4 text-muted-foreground">
                            {log.actor?.fullName || 'System'}
                          </td>
                          <td className="py-2.5 text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
