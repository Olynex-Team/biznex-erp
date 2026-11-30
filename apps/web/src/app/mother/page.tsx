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
import { EmptyState, KpiCard, PageHeader, exportToCsv } from '@/components/ui';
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
      netProfitPoisha: string;
      profitMarginPct: number;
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
  const [months, setMonths] = useState(6);
  const [viewMode, setViewMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [auditSearch, setAuditSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<MotherOverview>('/mother/overview'),
      apiRequest<MotherAnalytics>(`/mother/analytics?months=${months}`),
    ])
      .then(([ov, an]) => {
        setData(ov);
        setAnalytics(an);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load overview'),
      );
  }, [months]);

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
                <select
                  value={months}
                  onChange={(e) => setMonths(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <option value={3}>Last 3 Months</option>
                  <option value={6}>Last 6 Months</option>
                  <option value={12}>Last 12 Months</option>
                </select>
                <button
                  type="button"
                  onClick={handleExportLeaderboardCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t.common.exportCsv}
                </button>
                <button
                  type="button"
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Portfolio (.xlsx)
                </button>
                <Link
                  href="/mother/businesses/new"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <PlusCircle className="h-4 w-4" />
                  {t.nav.createBusiness}
                </Link>
              </>
            }
          />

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
                data.consolidated.groupNetProfitAfterHqPoisha ??
                  data.consolidated.totalNetProfitPoisha,
              )}
              tone="teal"
              icon={Wallet}
              badge={`${data.consolidated.totalProfitMarginPct.toFixed(1)}%`}
              sub={
                <span className="text-teal-800">
                  HQ Overhead: {formatBdt(data.consolidated.totalHqExpensePoisha ?? '0')}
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
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {t.mother.revenueVsExpensesChart}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Monthly ledger revenue vs. COGS + OpEx + HQ Overhead (BDT)
                  </p>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickFormatter={(v) => `৳${Number(v).toLocaleString('en-IN')}`}
                    />
                    <Tooltip
                      formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                      contentStyle={{ fontSize: '12px', borderRadius: '10px', borderColor: '#e2e8f0' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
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

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4">
              <h3 className="text-sm font-bold text-slate-900">
                {t.mother.businessComparison}
              </h3>
              <p className="mb-3 text-[11px] text-slate-500">
                Revenue &amp; Net Profit contribution by brand
              </p>
              {bizChartData.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                  Create your first business to compare performance
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={bizChartData} layout="vertical" margin={{ top: 5, right: 16, left: 8, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} />
                      <YAxis dataKey="name" type="category" width={54} tick={{ fontSize: 11, fill: '#0f172a', fontWeight: 700 }} />
                      <Tooltip
                        formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                        contentStyle={{ fontSize: '12px', borderRadius: '10px' }}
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
                { label: 'Raw Online Orders', val: data.orderFunnel.rawOrders, tone: 'text-slate-900' },
                { label: 'Confirmed', val: data.orderFunnel.confirmedOrders, tone: 'text-blue-700' },
                { label: 'Delivered', val: data.orderFunnel.deliveredOrders, tone: 'text-teal-700' },
                { label: 'Returned', val: data.orderFunnel.returnedOrders, tone: 'text-rose-600' },
                { label: 'Offline POS Sales', val: data.orderFunnel.offlinePosSales, tone: 'text-indigo-700' },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
                  <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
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
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setViewMode('CARDS')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                    viewMode === 'CARDS' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> Cards
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('TABLE')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${
                    viewMode === 'TABLE' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <List className="h-3.5 w-3.5" /> Leaderboard
                </button>
              </div>
            </div>

            {data.businesses.length === 0 ? (
              <EmptyState
                icon={Building2}
                title="Your ERP Starts Completely Fresh"
                description="Create your first business profile (e.g., Khamari Agro, Axvoro BD, Cutnex, or Asfa Food). Biznex automatically provisions its warehouse, 37-account Chart of Accounts, and Website Connector keys."
                action={
                  <Link
                    href="/mother/businesses/new"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <PlusCircle className="h-4 w-4" />
                    Launch Business Setup Wizard
                  </Link>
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
                      className="group rounded-xl border border-slate-200 p-4 transition hover:border-teal-500 hover:shadow-sm"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            {biz.invoicePrefix}
                          </span>
                          <h3 className="mt-1.5 text-base font-bold text-slate-900 group-hover:text-teal-700">
                            {biz.name}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {biz.templateKey.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-teal-600" />
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                        <div>
                          <span className="text-slate-500">Revenue</span>
                          <p className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatBdt(biz.financials.revenuePoisha)}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Net Profit</span>
                          <p
                            className={`font-mono font-bold tabular-nums ${
                              BigInt(biz.financials.netProfitPoisha) >= 0n
                                ? 'text-teal-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {formatBdt(biz.financials.netProfitPoisha)}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Margin</span>
                          <p className="font-mono font-bold text-slate-800 tabular-nums">
                            {biz.financials.profitMarginPct.toFixed(1)}%
                          </p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{biz.counts.websiteConnectors} stores</span>
                        <span>·</span>
                        <span>{biz.counts.memberships} staff</span>
                        {comp && (
                          <>
                            <span>·</span>
                            <span className="font-semibold text-teal-700">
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
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Business</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Revenue</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Net Profit</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Margin %</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Deliv / Ret</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Cash &amp; Bank</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Pending COD</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Inventory</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(analytics?.businessComparison ?? []).map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5">
                          <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold">
                            {b.invoicePrefix}
                          </span>
                          <span className="font-bold text-slate-900">{b.name}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatBdt(b.financials.revenuePoisha)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                            BigInt(b.financials.netProfitPoisha) >= 0n
                              ? 'text-teal-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {formatBdt(b.financials.netProfitPoisha)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {b.financials.profitMarginPct.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          <span className="text-emerald-700">{b.orderStats.deliveryRatePct}%</span>
                          {' / '}
                          <span className="text-rose-600">{b.orderStats.returnRatePct}%</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatBdt(b.financials.cashBankMfsPoisha)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-700 tabular-nums">
                          {formatBdt(b.financials.courierReceivablePoisha)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatBdt(b.financials.inventoryAssetPoisha)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link
                            href={`/b/${b.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Open <ArrowRight className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Searchable Audit Trail */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                {t.mother.auditTrail}
              </h2>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter action, business, actor..."
                  className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
            </div>
            {filteredAudits.length === 0 ? (
              <p className="text-xs text-slate-500">No audit events match your filter.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Action</th>
                      <th className="py-2 pr-4 font-semibold">Business</th>
                      <th className="py-2 pr-4 font-semibold">Actor</th>
                      <th className="py-2 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAudits.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60">
                        <td className="py-2 pr-4 font-mono font-semibold text-slate-800">
                          {log.action}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">
                          {log.business?.name || 'Mother HQ'}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">
                          {log.actor?.fullName || 'System'}
                        </td>
                        <td className="py-2 text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
