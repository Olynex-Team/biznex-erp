'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Factory,
  Handshake,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Package,
  Receipt,
  Search,
  ShoppingCart,
  Sliders,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  Wallet,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { BusinessFeatureFlags, formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { KpiCard, PageHeader, exportToCsv } from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface BusinessDetail {
  id: string;
  name: string;
  slug: string;
  invoicePrefix: string;
  templateKey: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  buildingInfo?: string | null;
  featureFlags: BusinessFeatureFlags;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  websiteConnectors: Array<{
    id: string;
    name: string;
    platform?: 'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY';
    domain: string;
    apiKeyPrefix: string;
    isActive: boolean;
  }>;
  integrationCredentials: Array<{
    id: string;
    provider: string;
    label: string;
    isActive: boolean;
  }>;
  _count: {
    memberships: number;
    accounts: number;
    journalEntries: number;
    fraudBlacklistEntries: number;
  };
}

interface BusinessOverview {
  financials: {
    revenuePoisha: string;
    cogsPoisha: string;
    expensePoisha: string;
    netProfitPoisha: string;
    profitMarginPct: number;
    cashBankMfsPoisha: string;
    courierReceivablePoisha: string;
    inventoryAssetPoisha: string;
    payablePoisha: string;
    adSpendPoisha: string;
  };
  orders: {
    totalRawOrders: number;
    confirmedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    offlinePosSales: number;
  };
  alerts: {
    lowStockSkus: number;
    pendingReturnInspections: number;
    overdueCodParcels: number;
    expiringSoonBatches?: number;
  };
  operations?: {
    activeProductionOrders: number;
    openMtoJobs: number;
    openPurchaseOrders: number;
    activeEmployees: number;
  };
}

interface BusinessAnalytics {
  months: number;
  monthlySeries: Array<{
    monthKey: string;
    label: string;
    revenuePoisha: string;
    cogsPoisha: string;
    expensePoisha: string;
    adSpendPoisha: string;
    netProfitPoisha: string;
    ordersCount: number;
    deliveredCount: number;
    returnedCount: number;
  }>;
  expenseBreakdown: Array<{ category: string; amountPoisha: string }>;
  courierPerformance: Array<{
    provider: string;
    total: number;
    delivered: number;
    returned: number;
    inTransit: number;
    deliveryRatePct: number;
    returnRatePct: number;
    totalCodPoisha: string;
    totalFeesPoisha: string;
  }>;
  sourceBreakdown: Array<{
    source: string;
    ordersCount: number;
    deliveredCount: number;
    revenuePoisha: string;
  }>;
  topProducts: Array<{
    key: string;
    name: string;
    sku: string;
    units: number;
    revenuePoisha: string;
    cogsPoisha: string;
    grossProfitPoisha: string;
  }>;
}

interface TrialBalance {
  isBalanced: boolean;
  totalDebitPoisha: string;
  totalCreditPoisha: string;
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    netBalancePoisha: string;
  }>;
}

type WorkspaceTab = 'OVERVIEW' | 'INTEGRATIONS' | 'SETTINGS' | 'COA';

const PIE_COLORS = ['#0d9488', '#0f172a', '#f59e0b', '#6366f1', '#ec4899', '#ef4444'];

const FLAG_DESCRIPTIONS: Record<keyof BusinessFeatureFlags, string> = {
  manufacturing: 'BOM recipes, WIP raw-material issue & factory yield costing',
  fefoExpiry: 'Perishable lot expiry dates & <30d/60d/90d FEFO dispatch priority',
  mtoJobs: 'Custom Make-to-Order shop-floor fabrication tickets & specs',
  courierCod: 'Steadfast, Pathao & RedX booking, gated return QC & COD payouts',
  offlinePos: 'Showroom Quick POS counter with barcode scan & split payments',
  b2bDealers: 'Wholesale dealer credit limits, challans & aging ledgers',
  landedCost: 'Import PO USD/CNY exchange rates & freight/customs allocation',
  autoDeductOnCourierBooking: 'Physical stock-out boundary triggered when courier books',
};

export function BusinessWorkspaceClient({ businessId }: { businessId: string }) {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('OVERVIEW');
  const [months, setMonths] = useState(6);

  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [overview, setOverview] = useState<BusinessOverview | null>(null);
  const [analytics, setAnalytics] = useState<BusinessAnalytics | null>(null);
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [coaSearch, setCoaSearch] = useState('');

  // Vault state (including dynamic Pathao / RedX fields)
  const [provider, setProvider] = useState('STEADFAST');
  const [credLabel, setCredLabel] = useState('Primary Account');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [pathaoUsername, setPathaoUsername] = useState('');
  const [pathaoPassword, setPathaoPassword] = useState('');
  const [pathaoStoreId, setPathaoStoreId] = useState('');
  const [redxArea, setRedxArea] = useState('Dhaka');

  // Storefront connector state
  const [newConnDomain, setNewConnDomain] = useState('');
  const [newConnPlatform, setNewConnPlatform] = useState<'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY'>('CUSTOM');
  const [newConnWebhook, setNewConnWebhook] = useState('');
  const [freshConnKey, setFreshConnKey] = useState<{
    apiKeyOnce: string;
    webhookSecretOnce: string;
    platform?: string;
  } | null>(null);

  // Business profile edit state
  const [pName, setPName] = useState('');
  const [pPrefix, setPPrefix] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pBuilding, setPBuilding] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    const qTab = searchParams.get('tab')?.toUpperCase();
    if (qTab === 'INTEGRATIONS') setActiveTab('INTEGRATIONS');
    else if (qTab === 'SETTINGS') setActiveTab('SETTINGS');
    else if (qTab === 'COA') setActiveTab('COA');
    else if (qTab === 'OVERVIEW') setActiveTab('OVERVIEW');
  }, [searchParams]);

  async function load(m = months) {
    try {
      const [detail, ov, an, tb] = await Promise.all([
        apiRequest<BusinessDetail>(`/businesses/${businessId}`),
        apiRequest<BusinessOverview>(`/businesses/${businessId}/overview`).catch(() => null),
        apiRequest<BusinessAnalytics>(`/businesses/${businessId}/analytics?months=${m}`).catch(
          () => null,
        ),
        apiRequest<TrialBalance>(`/businesses/${businessId}/ledger/trial-balance`).catch(
          () => null,
        ),
      ]);
      setBiz(detail);
      setOverview(ov);
      setAnalytics(an);
      setTrial(tb);
      setPName(detail.name);
      setPPrefix(detail.invoicePrefix);
      setPPhone(detail.phone || '');
      setPEmail(detail.email || '');
      setPAddress(detail.address || '');
      setPBuilding(detail.buildingInfo || '');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load business');
    }
  }

  useEffect(() => {
    load(months);
  }, [businessId, months]);

  async function toggleFlag(key: keyof BusinessFeatureFlags) {
    if (!biz) return;
    const nextVal = !biz.featureFlags[key];
    try {
      await apiRequest(`/businesses/${businessId}/features`, {
        method: 'PATCH',
        body: { [key]: nextVal },
      });
      toast.success(`Updated module setting (${key})`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function saveBusinessProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiRequest(`/businesses/${businessId}`, {
        method: 'PATCH',
        body: {
          name: pName,
          invoicePrefix: pPrefix,
          phone: pPhone,
          email: pEmail,
          address: pAddress,
          buildingInfo: pBuilding,
        },
      });
      toast.success('Business profile updated');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveCourierCredential(e: React.FormEvent) {
    e.preventDefault();
    try {
      const secrets: Record<string, string> =
        provider === 'PATHAO'
          ? {
              clientId: apiKeyInput,
              clientSecret: secretKeyInput,
              username: pathaoUsername,
              password: pathaoPassword,
              storeId: pathaoStoreId,
            }
          : provider === 'REDX'
            ? {
                apiKey: apiKeyInput,
                defaultDeliveryArea: redxArea || 'Dhaka',
              }
            : { apiKey: apiKeyInput, ...(secretKeyInput ? { secretKey: secretKeyInput } : {}) };

      await apiRequest(`/businesses/${businessId}/credentials`, {
        method: 'POST',
        body: { provider, label: credLabel, secrets },
      });
      toast.success(`${provider} credentials encrypted & saved in vault`);
      setApiKeyInput('');
      setSecretKeyInput('');
      setPathaoUsername('');
      setPathaoPassword('');
      setPathaoStoreId('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save credential');
    }
  }

  async function generateConnector(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        apiKeyOnce: string;
        webhookSecretOnce: string;
      }>(`/businesses/${businessId}/connectors`, {
        method: 'POST',
        body: {
          name: `${biz?.name || 'Store'} (${newConnPlatform})`,
          platform: newConnPlatform,
          domain: newConnDomain,
          webhookUrl: newConnWebhook || undefined,
        },
      });
      setFreshConnKey({ ...res, platform: newConnPlatform });
      setNewConnDomain('');
      setNewConnWebhook('');
      toast.success('Generated new Website Connector API key');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate key');
    }
  }

  const monthlyChartData = useMemo(
    () =>
      (analytics?.monthlySeries ?? []).map((m) => ({
        label: m.label,
        revenue: Math.round(poishaToBdt(m.revenuePoisha)),
        costs: Math.round(poishaToBdt(BigInt(m.cogsPoisha) + BigInt(m.expensePoisha))),
        netProfit: Math.round(poishaToBdt(m.netProfitPoisha)),
      })),
    [analytics],
  );

  const expensePieData = useMemo(
    () =>
      (analytics?.expenseBreakdown ?? []).slice(0, 6).map((e) => ({
        name: e.category.replace(/_/g, ' '),
        value: Math.round(poishaToBdt(e.amountPoisha)),
      })),
    [analytics],
  );

  const filteredCoa = useMemo(() => {
    if (!trial) return [];
    const q = coaSearch.trim().toLowerCase();
    if (!q) return trial.accounts;
    return trial.accounts.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q),
    );
  }, [trial, coaSearch]);

  return (
    <AppShell activeBusinessId={businessId}>
      {!biz ? (
        <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={`${biz.name} (${biz.invoicePrefix})`}
            subtitle={`${biz.templateKey.replace(/_/g, ' ')} · ${biz.warehouses.length} Warehouse(s) · ${biz._count.accounts} CoA Accounts`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {activeTab === 'OVERVIEW' && (
                  <select
                    value={months}
                    onChange={(e) => setMonths(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value={3}>3 Months</option>
                    <option value={6}>6 Months</option>
                    <option value={12}>12 Months</option>
                  </select>
                )}
                <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-bold">
                  {(
                    [
                      ['OVERVIEW', 'Overview & BI', LayoutDashboard],
                      ['INTEGRATIONS', 'Vault & Stores', KeyRound],
                      ['SETTINGS', 'Modules & Profile', Sliders],
                      ['COA', 'Trial Balance', BookOpen],
                    ] as Array<[WorkspaceTab, string, React.ComponentType<{ className?: string }>]>
                  ).map(([key, label, Icon]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveTab(key)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                        activeTab === key
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            }
          />

          {/* TAB 1: EXECUTIVE OVERVIEW & BI */}
          {activeTab === 'OVERVIEW' && (
            <div className="space-y-6">
              {overview && (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label="Total Revenue"
                    value={formatBdt(overview.financials.revenuePoisha)}
                    icon={TrendingUp}
                    sub={
                      <>
                        COGS: {formatBdt(overview.financials.cogsPoisha)} · Ads:{' '}
                        {formatBdt(overview.financials.adSpendPoisha)}
                      </>
                    }
                  />
                  <KpiCard
                    label="Net Profit"
                    value={formatBdt(overview.financials.netProfitPoisha)}
                    tone="teal"
                    icon={Wallet}
                    badge={`${overview.financials.profitMarginPct.toFixed(1)}%`}
                    sub={
                      <span className="text-teal-800">
                        Expenses: {formatBdt(overview.financials.expensePoisha)}
                      </span>
                    }
                  />
                  <KpiCard
                    label="Cash, Bank & MFS"
                    value={formatBdt(overview.financials.cashBankMfsPoisha)}
                    icon={Truck}
                    sub={
                      <>
                        Pending COD:{' '}
                        <strong className="text-slate-700">
                          {formatBdt(overview.financials.courierReceivablePoisha)}
                        </strong>
                      </>
                    }
                  />
                  <KpiCard
                    label="Inventory Value"
                    value={formatBdt(overview.financials.inventoryAssetPoisha)}
                    icon={Package}
                    sub={
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span className="text-amber-700">
                          {overview.alerts.lowStockSkus} low
                        </span>
                        <span>·</span>
                        <span className="text-rose-700">
                          {overview.alerts.pendingReturnInspections} returns QC
                        </span>
                        <span>·</span>
                        <span className="text-rose-700">
                          {overview.alerts.overdueCodParcels} overdue COD
                        </span>
                      </div>
                    }
                  />
                </div>
              )}

              {/* Alerts Banner */}
              {overview &&
                (overview.alerts.pendingReturnInspections > 0 ||
                  overview.alerts.overdueCodParcels > 0 ||
                  (overview.alerts.expiringSoonBatches ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span>
                        Action Needed: {overview.alerts.pendingReturnInspections} return(s) awaiting QC ·{' '}
                        {overview.alerts.overdueCodParcels} overdue COD payout(s)
                        {(overview.alerts.expiringSoonBatches ?? 0) > 0
                          ? ` · ${overview.alerts.expiringSoonBatches} FEFO batch(es) <30d`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(overview.alerts.expiringSoonBatches ?? 0) > 0 && (
                        <Link
                          href={`/b/${businessId}/inventory`}
                          className="rounded-lg border border-amber-800 px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-100"
                        >
                          FEFO Expiry
                        </Link>
                      )}
                      <Link
                        href={`/b/${businessId}/couriers`}
                        className="rounded-lg bg-amber-900 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                      >
                        Courier &amp; COD Desk
                      </Link>
                    </div>
                  </div>
                )}

              {/* Charts Row */}
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
                  <h3 className="text-sm font-bold text-slate-900">
                    Monthly Revenue vs. Costs &amp; Net Profit
                  </h3>
                  <p className="mb-3 text-[11px] text-slate-500">
                    Live double-entry ledger performance for {biz.name}
                  </p>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={monthlyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickFormatter={(v) => `৳${Number(v).toLocaleString('en-IN')}`}
                        />
                        <Tooltip
                          formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                          contentStyle={{ fontSize: '12px', borderRadius: '10px' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="revenue" name="Revenue" fill="#0d9488" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="costs" name="COGS + OpEx" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                        <Line
                          type="monotone"
                          dataKey="netProfit"
                          name="Net Profit"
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
                    Expense &amp; Ad Spend Mix
                  </h3>
                  <p className="mb-3 text-[11px] text-slate-500">
                    Operating overhead + marketing spend breakdown
                  </p>
                  {expensePieData.length === 0 ? (
                    <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                      No expenses or ad spend logged yet
                    </div>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={expensePieData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={48}
                            outerRadius={82}
                            paddingAngle={3}
                          >
                            {expensePieData.map((_, idx) => (
                              <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: unknown) => `৳${Number(val || 0).toLocaleString('en-IN')}`}
                            contentStyle={{ fontSize: '12px', borderRadius: '10px' }}
                          />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Courier Provider Performance + Top Products */}
              {analytics && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                    <h3 className="mb-3 text-sm font-bold text-slate-900">
                      Courier Delivery vs. Return Rate by Provider
                    </h3>
                    {analytics.courierPerformance.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-400">
                        No shipments dispatched yet.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {analytics.courierPerformance.map((cp) => (
                          <div key={cp.provider} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-slate-900">
                                {cp.provider} ({cp.total} parcels)
                              </span>
                              <span className="font-mono font-bold text-teal-700">
                                {cp.deliveryRatePct}% Delivered ·{' '}
                                <span className="text-rose-600">{cp.returnRatePct}% Ret</span>
                              </span>
                            </div>
                            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="bg-teal-600"
                                style={{ width: `${cp.deliveryRatePct}%` }}
                              />
                              <div
                                className="bg-rose-500"
                                style={{ width: `${cp.returnRatePct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                    <h3 className="mb-3 text-sm font-bold text-slate-900">
                      Top Products (Delivered &amp; POS)
                    </h3>
                    {analytics.topProducts.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-400">
                        No delivered orders or POS sales yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 text-slate-500">
                            <tr>
                              <th className="py-2 pr-2">Product</th>
                              <th className="py-2 pr-2 text-right">Units</th>
                              <th className="py-2 pr-2 text-right">Revenue</th>
                              <th className="py-2 text-right">Gross Profit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {analytics.topProducts.map((p) => (
                              <tr key={p.key}>
                                <td className="py-2 pr-2 font-semibold text-slate-900">
                                  {p.name}
                                </td>
                                <td className="py-2 pr-2 text-right font-mono">{p.units}</td>
                                <td className="py-2 pr-2 text-right font-mono">
                                  {formatBdt(p.revenuePoisha)}
                                </td>
                                <td className="py-2 text-right font-mono font-bold text-teal-700">
                                  {formatBdt(p.grossProfitPoisha)}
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

              {/* Quick Operations Launchpad */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { href: `/b/${businessId}/orders`, title: 'Orders & Fraud Queue', sub: `${overview?.orders.totalRawOrders ?? 0} online · ${overview?.orders.deliveredOrders ?? 0} delivered`, icon: ShoppingCart },
                  { href: `/b/${businessId}/pos`, title: 'Offline Quick POS', sub: `${overview?.orders.offlinePosSales ?? 0} showroom sales`, icon: Store, show: biz.featureFlags.offlinePos },
                  { href: `/b/${businessId}/catalog`, title: 'Catalog & Bundles', sub: 'Products, SKUs & Combos', icon: Boxes },
                  { href: `/b/${businessId}/inventory`, title: 'Warehouses & FEFO', sub: 'Multi-hub transfers & audits', icon: Package },
                  { href: `/b/${businessId}/procurement`, title: 'Procurement & GRN', sub: `${overview?.operations?.openPurchaseOrders ?? 0} open POs · Landed Cost`, icon: ClipboardList },
                  { href: `/b/${businessId}/production`, title: 'Production & BOM', sub: `${overview?.operations?.activeProductionOrders ?? 0} active factory runs`, icon: Factory, show: biz.featureFlags.manufacturing },
                  { href: `/b/${businessId}/mto`, title: 'Custom MTO Jobs', sub: `${overview?.operations?.openMtoJobs ?? 0} open shop-floor tickets`, icon: Wrench, show: biz.featureFlags.mtoJobs },
                  { href: `/b/${businessId}/workforce`, title: 'Workforce & Payroll', sub: `${overview?.operations?.activeEmployees ?? 0} staff · KPIs & Wages`, icon: UserCheck },
                  { href: `/b/${businessId}/couriers`, title: 'Couriers, QC & COD', sub: 'Steadfast, Pathao, RedX CSV', icon: Truck, show: biz.featureFlags.courierCod },
                  { href: `/b/${businessId}/marketing`, title: 'Ad Spend & ROAS', sub: 'BDT & USD×Rate ROI', icon: Megaphone },
                  { href: `/b/${businessId}/profitability`, title: 'Real Profit Engine', sub: 'Live Actual + What-If Sim', icon: TrendingUp },
                  { href: `/b/${businessId}/b2b`, title: 'B2B Dealers & Challans', sub: 'Credit limits & wholesale', icon: Handshake, show: biz.featureFlags.b2bDealers },
                  { href: `/b/${businessId}/accounting`, title: 'CFO Accounting Suite', sub: 'P&L, BS, Cash Flow, Excel', icon: BookOpen },
                  { href: `/b/${businessId}/expenses`, title: 'Rent & Expenses', sub: 'Auto double-entry ledger', icon: Receipt },
                ]
                  .filter((c) => c.show !== false)
                  .map((card) => {
                    const Icon = card.icon;
                    return (
                      <Link
                        key={card.href}
                        href={card.href}
                        className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-teal-500"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-400">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">
                            {card.title}
                          </p>
                          <p className="truncate text-xs text-slate-500">{card.sub}</p>
                        </div>
                      </Link>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 2: INTEGRATIONS & CREDENTIAL VAULT */}
          {activeTab === 'INTEGRATIONS' && (
            <section className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={saveCourierCredential}
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
              >
                <div className="mb-3 flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Encrypted Courier &amp; BDCourier Vault (AES-256-GCM)
                  </h2>
                </div>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
                    >
                      <option value="STEADFAST">Steadfast Courier</option>
                      <option value="PATHAO">Pathao Courier</option>
                      <option value="REDX">RedX Courier</option>
                      <option value="BDCOURIER">BDCourier Fraud API</option>
                      <option value="SMS_GATEWAY">BD SMS Gateway</option>
                      <option value="PAYMENT_GATEWAY">EPS / bKash / SSLCommerz</option>
                    </select>
                    <input
                      required
                      value={credLabel}
                      onChange={(e) => setCredLabel(e.target.value)}
                      placeholder="Label"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <input
                    required
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      provider === 'PATHAO'
                        ? 'Client ID *'
                        : provider === 'REDX'
                          ? 'RedX API Access Token *'
                          : 'API Key / Bearer Token *'
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  {provider !== 'BDCOURIER' && provider !== 'REDX' && (
                    <input
                      type="password"
                      value={secretKeyInput}
                      onChange={(e) => setSecretKeyInput(e.target.value)}
                      placeholder={
                        provider === 'PATHAO'
                          ? 'Client Secret *'
                          : 'Secret Key (encrypted at rest)'
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  )}
                  {provider === 'PATHAO' && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        required
                        value={pathaoUsername}
                        onChange={(e) => setPathaoUsername(e.target.value)}
                        placeholder="Pathao Username *"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        type="password"
                        value={pathaoPassword}
                        onChange={(e) => setPathaoPassword(e.target.value)}
                        placeholder="Password *"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                      <input
                        required
                        value={pathaoStoreId}
                        onChange={(e) => setPathaoStoreId(e.target.value)}
                        placeholder="Store ID *"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  )}
                  {provider === 'REDX' && (
                    <input
                      value={redxArea}
                      onChange={(e) => setRedxArea(e.target.value)}
                      placeholder="Default Delivery Area (e.g. Dhaka)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  )}
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Encrypt &amp; Save Credentials
                  </button>
                </div>
                {biz.integrationCredentials.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {biz.integrationCredentials.map((c) => (
                      <span
                        key={c.id}
                        className="rounded bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800"
                      >
                        {c.provider} · {c.label}
                      </span>
                    ))}
                  </div>
                )}
              </form>

              <form
                onSubmit={generateConnector}
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
              >
                <h2 className="mb-3 text-sm font-bold text-slate-900">
                  Storefront Connectors (Custom SDK · WooCommerce · Shopify)
                </h2>
                <div className="space-y-2.5">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select
                      value={newConnPlatform}
                      onChange={(e) =>
                        setNewConnPlatform(e.target.value as 'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY')
                      }
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      <option value="CUSTOM">Custom Next.js / SDK</option>
                      <option value="WOOCOMMERCE">WooCommerce Plugin</option>
                      <option value="SHOPIFY">Shopify Webhook</option>
                    </select>
                    <input
                      required
                      value={newConnDomain}
                      onChange={(e) => setNewConnDomain(e.target.value)}
                      placeholder="Store URL (e.g. https://khamariagro.com)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                    />
                  </div>
                  <input
                    value={newConnWebhook}
                    onChange={(e) => setNewConnWebhook(e.target.value)}
                    placeholder="Optional Outbound Webhook URL (https://.../api/webhooks/biznex)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    Generate Connector Key
                  </button>
                </div>
                {freshConnKey && (
                  <div className="mt-3 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="truncate">Key: {freshConnKey.apiKeyOnce}</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(freshConnKey.apiKeyOnce);
                          toast.success('Copied API key');
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="truncate">
                        Webhook: {freshConnKey.webhookSecretOnce}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(freshConnKey.webhookSecretOnce);
                          toast.success('Copied Webhook Secret');
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
                <ul className="mt-4 space-y-2 text-xs">
                  {biz.websiteConnectors.map((wc) => (
                    <li
                      key={wc.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                    >
                      <span className="font-semibold text-slate-800">{wc.domain}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {wc.platform || 'CUSTOM'} · {wc.apiKeyPrefix}...
                      </span>
                    </li>
                  ))}
                </ul>
              </form>
            </section>
          )}

          {/* TAB 3: MODULES & PROFILE SETTINGS */}
          {activeTab === 'SETTINGS' && (
            <div className="space-y-6">
              <form
                onSubmit={saveBusinessProfile}
                className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
              >
                <h2 className="mb-3 text-sm font-bold text-slate-900">
                  Business Identity &amp; Invoice Header Settings
                </h2>
                <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Business Name *</span>
                    <input
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Invoice Prefix *</span>
                    <input
                      required
                      value={pPrefix}
                      onChange={(e) => setPPrefix(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Hotline / Phone</span>
                    <input
                      value={pPhone}
                      onChange={(e) => setPPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Support Email</span>
                    <input
                      value={pEmail}
                      onChange={(e) => setPEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Address</span>
                    <input
                      value={pAddress}
                      onChange={(e) => setPAddress(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Building / Factory Info</span>
                    <input
                      value={pBuilding}
                      onChange={(e) => setPBuilding(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {savingProfile ? 'Saving...' : 'Save Business Profile'}
                </button>
              </form>

              <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
                <div className="mb-4 flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Active Module Toggles (Live Per-Business Configuration)
                  </h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {(Object.keys(biz.featureFlags) as Array<keyof BusinessFeatureFlags>).map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleFlag(key)}
                        className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                          biz.featureFlags[key]
                            ? 'border-teal-500 bg-teal-50/70 text-teal-950'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{key}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              biz.featureFlags[key]
                                ? 'bg-teal-600 text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {biz.featureFlags[key] ? 'ON' : 'OFF'}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-snug opacity-80">
                          {FLAG_DESCRIPTIONS[key]}
                        </p>
                      </button>
                    ),
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: CHART OF ACCOUNTS & TRIAL BALANCE */}
          {activeTab === 'COA' && trial && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Auto Double-Entry Chart of Accounts
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Dr: {formatBdt(trial.totalDebitPoisha)} · Cr: {formatBdt(trial.totalCreditPoisha)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      value={coaSearch}
                      onChange={(e) => setCoaSearch(e.target.value)}
                      placeholder="Search code or account..."
                      className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      exportToCsv(
                        `${biz.slug}-trial-balance.csv`,
                        ['Code', 'Account Name', 'Type', 'Net Balance (BDT)'],
                        filteredCoa.map((a) => [a.code, a.name, a.type, poishaToBdt(a.netBalancePoisha)]),
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </button>
                  <Link
                    href={`/b/${businessId}/accounting`}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Open Full CFO Accounting
                  </Link>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Code</th>
                      <th className="px-3 py-2 font-semibold">Account Name</th>
                      <th className="px-3 py-2 font-semibold">Type</th>
                      <th className="px-3 py-2 text-right font-semibold">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCoa.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono font-bold text-slate-700">
                          {a.code}
                        </td>
                        <td className="px-3 py-2 text-slate-900">{a.name}</td>
                        <td className="px-3 py-2">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {a.type}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatBdt(a.netBalancePoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}
