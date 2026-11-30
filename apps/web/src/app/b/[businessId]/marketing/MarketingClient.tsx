'use client';

import React, { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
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

  const [spendDate, setSpendDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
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
        apiRequest<{ entries: AdEntry[] }>(
          `/businesses/${businessId}/marketing/ad-spend`,
        ),
        apiRequest<AnalyticsData>(
          `/businesses/${businessId}/marketing/analytics`,
        ),
        apiRequest<ProductOption[]>(
          `/businesses/${businessId}/catalog/products`,
        ),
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
            ? {
                usdAmount: Number(usdAmount),
                exchangeRateBdtPerUsd: Number(dollarRate),
              }
            : { bdtAmount: Number(bdtAmount) }),
        },
      });
      toast.success('Ad spend recorded & posted to Account 6000 (Marketing)');
      setCampaignName('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save ad spend');
    }
  }

  const computedBdtPreview =
    currencyMode === 'USD'
      ? Math.round((usdAmount || 0) * (dollarRate || 0))
      : bdtAmount;

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        {/* True Delivered ROAS & CPA Strip */}
        {analytics && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Total Ad Spend</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
                {formatBdt(analytics.summary.totalAdSpendPoisha)}
              </p>
              <p className="text-[11px] text-slate-500">
                Delivered Revenue: {formatBdt(analytics.summary.deliveredRevenuePoisha)}
              </p>
            </div>
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
              <p className="text-xs text-teal-800">True Delivered ROAS</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-teal-900">
                {analytics.summary.deliveredRoas.toFixed(2)}x
              </p>
              <p className="text-[11px] text-teal-700">
                Confirm: {analytics.summary.confirmationRatePct}% · Deliver:{' '}
                {analytics.summary.deliverySuccessPct}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Cost / Raw & Confirmed</p>
              <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                {formatBdt(analytics.summary.costPerRawOrderPoisha, { showDecimals: true })}{' '}
                <span className="text-xs font-normal text-slate-400">raw</span>
              </p>
              <p className="font-mono text-xs text-slate-600">
                {formatBdt(analytics.summary.costPerConfirmedOrderPoisha, { showDecimals: true })}{' '}
                confirmed
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Cost / Delivered Order</p>
              <p className="mt-1 font-mono text-2xl font-extrabold text-amber-700">
                {formatBdt(analytics.summary.costPerDeliveredOrderPoisha, { showDecimals: true })}
              </p>
              <p className="text-[11px] text-slate-500">
                {analytics.summary.deliveredOrders} delivered / {analytics.summary.rawOrders} raw
              </p>
            </div>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Manual Ad Spend Entry Form */}
          <form
            onSubmit={handleSave}
            className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
          >
            <div className="mb-4 flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-teal-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Log Daily / Monthly Ad Spend
              </h2>
            </div>

            <div className="space-y-3 text-xs">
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
                    currencyMode === 'USD'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 text-slate-600'
                  }`}
                >
                  USD × Dollar Rate
                </button>
                <button
                  type="button"
                  onClick={() => setCurrencyMode('BDT')}
                  className={`flex-1 rounded-lg py-1.5 font-bold ${
                    currencyMode === 'BDT'
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 text-slate-600'
                  }`}
                >
                  Direct BDT (৳)
                </button>
              </div>

              {currencyMode === 'USD' ? (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">
                      USD Spend ($)
                    </span>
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
                    <span className="mb-1 block font-semibold text-slate-600">
                      Card/Bank Rate (৳/$)
                    </span>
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

              <button
                type="submit"
                className="w-full rounded-lg bg-teal-600 py-2.5 font-semibold text-white hover:bg-teal-700"
              >
                Save Ad Spend & Post Ledger
              </button>
            </div>
          </form>

          {/* Product ROI + Spend History */}
          <div className="space-y-5 lg:col-span-8">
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
                        <th className="py-2 text-right">Net Contrib.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {analytics.byProduct.map((p) => (
                        <tr key={p.productId}>
                          <td className="py-2 pr-3 font-sans font-bold text-slate-900">
                            {p.productName}
                          </td>
                          <td className="py-2 pr-3 text-right">{p.deliveredUnits}</td>
                          <td className="py-2 pr-3 text-right">
                            {formatBdt(p.deliveredRevenuePoisha)}
                          </td>
                          <td className="py-2 pr-3 text-right">
                            {formatBdt(p.cogsPoisha)}
                          </td>
                          <td className="py-2 pr-3 text-right text-amber-700">
                            {formatBdt(p.adSpendPoisha)}
                          </td>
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
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Logged Ad Spend History
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Platform / Campaign</th>
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">USD / Rate</th>
                      <th className="py-2 text-right">BDT Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 pr-3 font-mono">
                          {new Date(e.spendDate).toLocaleDateString()}
                        </td>
                        <td className="py-2 pr-3">
                          <span className="font-bold text-slate-900">{e.platform}</span>
                          {e.campaignName && (
                            <span className="block text-[11px] text-slate-500">
                              {e.campaignName}
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-slate-600">
                          {e.product?.name || 'All Products'}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono text-slate-500">
                          {e.usdAmountCents
                            ? `$${(e.usdAmountCents / 100).toFixed(2)} @ ৳${((e.exchangeRatePoishaPerUsd || 0) / 100).toFixed(2)}`
                            : 'Direct BDT'}
                        </td>
                        <td className="py-2 text-right font-mono font-bold text-slate-900">
                          {formatBdt(e.bdtAmountPoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
