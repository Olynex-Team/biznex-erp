'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Megaphone, PlusCircle, Trash2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  ConfirmDialog,
  KpiCard,
  PageHeader,
  SlideOver,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface AdEntry {
  id: string;
  spendDate: string;
  platform: string;
  campaignName?: string | null;
  usdAmountCents?: number | null;
  exchangeRatePoishaPerUsd?: number | null;
  bdtAmountPoisha: string;
  product?: { name: string } | null;
}

interface AnalyticsData {
  summary: {
    totalAdSpendPoisha: string;
    rawOrders: number;
    confirmedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    confirmationRatePct: number;
    deliverySuccessPct: number;
    deliveredRevenuePoisha: string;
    costPerRawOrderPoisha: string;
    costPerConfirmedOrderPoisha: string;
    costPerDeliveredOrderPoisha: string;
    deliveredRoas: number;
  };
  byProduct: Array<{
    productId: string;
    productName: string;
    adSpendPoisha: string;
    deliveredUnits: number;
    deliveredRevenuePoisha: string;
    cogsPoisha: string;
    netContributionPoisha: string;
    roas: number;
  }>;
}

interface ProductOption {
  id: string;
  name: string;
}

export function MarketingClient({ businessId }: { businessId: string }) {
  const [entries, setEntries] = useState<AdEntry[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [spendDate, setSpendDate] = useState(new Date().toISOString().slice(0, 10));
  const [platform, setPlatform] = useState('META');
  const [productId, setProductId] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [currencyMode, setCurrencyMode] = useState<'USD' | 'BDT'>('USD');
  const [usdAmount, setUsdAmount] = useState(50);
  const [dollarRate, setDollarRate] = useState(125.5);
  const [bdtAmount, setBdtAmount] = useState(5000);
  const [paymentAccountCode, setPaymentAccountCode] = useState('1010');

  async function load() {
    try {
      const [adRes, anRes, prRes] = await Promise.all([
        apiRequest<{ entries: AdEntry[] }>(`/businesses/${businessId}/marketing/ad-spend`),
        apiRequest<AnalyticsData>(`/businesses/${businessId}/marketing/analytics`),
        apiRequest<ProductOption[]>(`/businesses/${businessId}/catalog/products`),
      ]);
      setEntries(adRes.entries);
      setAnalytics(anRes);
      setProducts(prRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load marketing data');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  const filteredEntries = useMemo(() => {
    if (platformFilter === 'ALL') return entries;
    return entries.filter((e) => e.platform === platformFilter);
  }, [entries, platformFilter]);

  const productChartData = useMemo(
    () =>
      (analytics?.byProduct ?? []).slice(0, 8).map((p) => ({
        name: p.productName.slice(0, 14),
        revenue: Math.round(poishaToBdt(p.deliveredRevenuePoisha)),
        adSpend: Math.round(poishaToBdt(p.adSpendPoisha)),
        contribution: Math.round(poishaToBdt(p.netContributionPoisha)),
      })),
    [analytics],
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(`/businesses/${businessId}/marketing/ad-spend`, {
        method: 'POST',
        body: {
          spendDate,
          platform,
          productId: productId || undefined,
          campaignName: campaignName || undefined,
          paymentAccountCode,
          ...(currencyMode === 'USD'
            ? { usdAmount: Number(usdAmount), exchangeRateBdtPerUsd: Number(dollarRate) }
            : { bdtAmount: Number(bdtAmount) }),
        },
      });
      toast.success('Ad spend recorded & posted to Account 6000 (Marketing)');
      setCampaignName('');
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save ad spend');
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/marketing/ad-spend/${deleteTarget.id}`,
        { method: 'DELETE' },
      );
      toast.success('Ad spend deleted & balanced journal reversal posted');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  }

  const computedBdtPreview =
    currencyMode === 'USD'
      ? Math.round((usdAmount || 0) * (dollarRate || 0))
      : bdtAmount;

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Marketing, Ad Spend & True Delivered ROAS"
          subtitle="Manual BDT & USD × Bank Dollar Rate ad spend attribution without fragile Meta tokens"
          actions={
            <>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'ad-spend-log.csv',
                    ['Date', 'Platform', 'Campaign', 'Product', 'USD', 'Rate', 'BDT Spend'],
                    filteredEntries.map((e) => [
                      new Date(e.spendDate).toLocaleDateString(),
                      e.platform,
                      e.campaignName || '',
                      e.product?.name || 'All Products',
                      e.usdAmountCents ? (e.usdAmountCents / 100).toFixed(2) : '',
                      e.exchangeRatePoishaPerUsd ? (e.exchangeRatePoishaPerUsd / 100).toFixed(2) : '',
                      poishaToBdt(e.bdtAmountPoisha),
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <PlusCircle className="h-4 w-4" /> Log Ad Spend
              </button>
            </>
          }
        />

        {analytics && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Total Ad Spend"
              value={formatBdt(analytics.summary.totalAdSpendPoisha)}
              icon={Megaphone}
              sub={`Delivered Rev: ${formatBdt(analytics.summary.deliveredRevenuePoisha)}`}
            />
            <KpiCard
              label="True Delivered ROAS"
              value={`${analytics.summary.deliveredRoas.toFixed(2)}x`}
              tone="teal"
              sub={`Confirm: ${analytics.summary.confirmationRatePct}% · Deliver: ${analytics.summary.deliverySuccessPct}%`}
            />
            <KpiCard
              label="CPA / Raw & Confirmed"
              value={formatBdt(analytics.summary.costPerRawOrderPoisha, { showDecimals: true })}
              sub={`Confirmed CPA: ${formatBdt(analytics.summary.costPerConfirmedOrderPoisha, { showDecimals: true })}`}
            />
            <KpiCard
              label="Cost / Delivered Order"
              value={formatBdt(analytics.summary.costPerDeliveredOrderPoisha, { showDecimals: true })}
              tone="amber"
              sub={`${analytics.summary.deliveredOrders} delivered / ${analytics.summary.rawOrders} raw`}
            />
          </div>
        )}

        {productChartData.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              Product Ad Spend vs. Delivered Revenue &amp; Contribution (BDT)
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={productChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="revenue" name="Delivered Revenue" fill="#0d9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="adSpend" name="Ad Spend" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="contribution" name="Net Contribution" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {analytics && analytics.byProduct.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              Product-Wise Ad Spend vs. Delivered Contribution
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3 text-right">Units</th>
                    <th className="py-2 pr-3 text-right">Revenue</th>
                    <th className="py-2 pr-3 text-right">COGS</th>
                    <th className="py-2 pr-3 text-right">Ad Spend</th>
                    <th className="py-2 pr-3 text-right">ROAS</th>
                    <th className="py-2 text-right">Net Contrib.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {analytics.byProduct.map((p) => (
                    <tr key={p.productId}>
                      <td className="py-2 pr-3 font-sans font-bold text-slate-900">{p.productName}</td>
                      <td className="py-2 pr-3 text-right">{p.deliveredUnits}</td>
                      <td className="py-2 pr-3 text-right">{formatBdt(p.deliveredRevenuePoisha)}</td>
                      <td className="py-2 pr-3 text-right">{formatBdt(p.cogsPoisha)}</td>
                      <td className="py-2 pr-3 text-right text-amber-700">{formatBdt(p.adSpendPoisha)}</td>
                      <td className="py-2 pr-3 text-right">{p.roas.toFixed(2)}x</td>
                      <td className="py-2 text-right font-bold text-teal-700">
                        {formatBdt(p.netContributionPoisha)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Logged Ad Spend History</h3>
            <select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium"
            >
              <option value="ALL">All Platforms</option>
              <option value="META">Facebook / Meta</option>
              <option value="TIKTOK">TikTok</option>
              <option value="GOOGLE">Google</option>
              <option value="INFLUENCER">Influencer</option>
              <option value="BOOST">Agency Boost</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Platform / Campaign</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3 text-right">USD / Rate</th>
                  <th className="py-2 pr-3 text-right">BDT Spend</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 font-mono">{new Date(e.spendDate).toLocaleDateString()}</td>
                    <td className="py-2 pr-3">
                      <span className="font-bold text-slate-900">{e.platform}</span>
                      {e.campaignName && (
                        <span className="block text-[11px] text-slate-500">{e.campaignName}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-slate-600">{e.product?.name || 'All Products'}</td>
                    <td className="py-2 pr-3 text-right font-mono text-slate-500">
                      {e.usdAmountCents
                        ? `$${(e.usdAmountCents / 100).toFixed(2)} @ ৳${((e.exchangeRatePoishaPerUsd || 0) / 100).toFixed(2)}`
                        : 'Direct BDT'}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono font-bold text-slate-900">
                      {formatBdt(e.bdtAmountPoisha)}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(e)}
                        className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        title="Delete & Reverse Journal"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Log Ad Spend SlideOver */}
      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Log Daily / Monthly Ad Spend"
        subtitle="Supports USD × Bank Card Rate or Direct BDT with auto double-entry posting"
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={spendDate}
              onChange={(e) => setSpendDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2"
            />
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-2 font-semibold"
            >
              <option value="META">Facebook / Meta</option>
              <option value="TIKTOK">TikTok Ads</option>
              <option value="GOOGLE">Google Ads</option>
              <option value="INFLUENCER">Influencer</option>
              <option value="BOOST">Agency Boost</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="">All Products / Brand Campaign</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            value={campaignName}
            onChange={(e) => setCampaignName(e.target.value)}
            placeholder="Campaign Name (optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCurrencyMode('USD')}
              className={`flex-1 rounded-lg py-1.5 font-bold ${
                currencyMode === 'USD' ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-600'
              }`}
            >
              USD × Dollar Rate
            </button>
            <button
              type="button"
              onClick={() => setCurrencyMode('BDT')}
              className={`flex-1 rounded-lg py-1.5 font-bold ${
                currencyMode === 'BDT' ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-600'
              }`}
            >
              Direct BDT (৳)
            </button>
          </div>
          {currencyMode === 'USD' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-600">USD Spend ($)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={usdAmount}
                  onChange={(e) => setUsdAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-semibold text-slate-600">Bank Rate (৳/$)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  required
                  value={dollarRate}
                  onChange={(e) => setDollarRate(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                />
              </label>
            </div>
          ) : (
            <input
              type="number"
              min={1}
              required
              value={bdtAmount}
              onChange={(e) => setBdtAmount(Number(e.target.value))}
              placeholder="Total BDT Spend"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          )}
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-right font-mono font-bold text-teal-800">
            Converted Cost: ৳{computedBdtPreview.toLocaleString('en-IN')}
          </div>
          <select
            value={paymentAccountCode}
            onChange={(e) => setPaymentAccountCode(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          >
            <option value="1010">1010 — Dual-Currency Bank Card</option>
            <option value="1020">1020 — bKash / Nagad MFS</option>
            <option value="1000">1000 — Cash in Hand</option>
          </select>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-5 py-2 font-semibold text-white hover:bg-teal-700"
            >
              Save &amp; Post Ledger
            </button>
          </div>
        </form>
      </SlideOver>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Ad Spend & Post Reversal?"
        description={
          deleteTarget
            ? `Deleting ${deleteTarget.platform} (${formatBdt(deleteTarget.bdtAmountPoisha)}) will also post a balanced reversing journal entry in the General Ledger.`
            : ''
        }
        confirmLabel="Delete & Reverse"
      />
    </AppShell>
  );
}
