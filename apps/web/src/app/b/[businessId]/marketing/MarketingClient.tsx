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
  AppSelect,
  Badge,
  Button,
  ConfirmDialog,
  Input,
  KpiCard,
  Label,
  PageHeader,
  SlideOver,
  Tabs,
  TabsList,
  TabsTrigger,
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

interface AttributionData {
  periodDays: number;
  summary: {
    totalAdSpendPoisha: string;
    totalDeliveredRevenuePoisha: string;
    totalDeliveredOrders: number;
    blendedMer: number;
    blendedDeliveredCpaPoisha: string;
  };
  byPlatform: Array<{
    platform: string;
    adSpendPoisha: string;
    attributedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    deliveredRevenuePoisha: string;
    roas: number;
    deliveredCpaPoisha: string;
    returnRatePct: number;
  }>;
  byCampaign: Array<{
    campaign: string;
    platform: string;
    adSpendPoisha: string;
    rawOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    deliveredRevenuePoisha: string;
    roas: number;
    deliveredCpaPoisha: string;
    returnRatePct: number;
  }>;
}

export function MarketingClient({ businessId }: { businessId: string }) {
  const [entries, setEntries] = useState<AdEntry[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [attribution, setAttribution] = useState<AttributionData | null>(null);
  const [attributionDays, setAttributionDays] = useState('90');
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

  async function load(days = attributionDays) {
    try {
      const [adRes, anRes, prRes, attrRes] = await Promise.all([
        apiRequest<{ entries: AdEntry[] }>(`/businesses/${businessId}/marketing/ad-spend`),
        apiRequest<AnalyticsData>(`/businesses/${businessId}/marketing/analytics`),
        apiRequest<ProductOption[]>(`/businesses/${businessId}/catalog/products`),
        apiRequest<AttributionData>(
          `/businesses/${businessId}/marketing/attribution?days=${days}`,
        ).catch(() => null),
      ]);
      setEntries(adRes.entries);
      setAnalytics(anRes);
      setProducts(prRes);
      setAttribution(attrRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load marketing data');
    }
  }

  useEffect(() => {
    load(attributionDays);
  }, [businessId, attributionDays]);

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
              <Button
                type="button"
                variant="outline"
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
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button type="button" variant="brand" onClick={() => setDrawerOpen(true)}>
                <PlusCircle className="h-4 w-4" /> Log Ad Spend
              </Button>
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
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <h3 className="mb-3 text-base font-bold text-foreground">
              Product Ad Spend vs. Delivered Revenue &amp; Contribution (BDT)
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={productChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`}
                    contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="revenue" name="Delivered Revenue" fill="#0d9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="adSpend" name="Ad Spend" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="contribution" name="Net Contribution" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {analytics && analytics.byProduct.length > 0 && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
            <h3 className="mb-3 text-base font-bold text-foreground">
              Product-Wise Ad Spend vs. Delivered Contribution
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">Product</th>
                    <th className="py-2.5 pr-3 text-right">Units</th>
                    <th className="py-2.5 pr-3 text-right">Revenue</th>
                    <th className="py-2.5 pr-3 text-right">COGS</th>
                    <th className="py-2.5 pr-3 text-right">Ad Spend</th>
                    <th className="py-2.5 pr-3 text-right">ROAS</th>
                    <th className="py-2.5 text-right">Net Contrib.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 font-mono">
                  {analytics.byProduct.map((p) => (
                    <tr key={p.productId}>
                      <td className="py-2.5 pr-3 font-sans font-bold text-foreground">{p.productName}</td>
                      <td className="py-2.5 pr-3 text-right">{p.deliveredUnits}</td>
                      <td className="py-2.5 pr-3 text-right">{formatBdt(p.deliveredRevenuePoisha)}</td>
                      <td className="py-2.5 pr-3 text-right">{formatBdt(p.cogsPoisha)}</td>
                      <td className="py-2.5 pr-3 text-right text-amber-700 dark:text-amber-400">
                        {formatBdt(p.adSpendPoisha)}
                      </td>
                      <td className="py-2.5 pr-3 text-right">{p.roas.toFixed(2)}x</td>
                      <td className="py-2.5 text-right font-bold text-teal-700 dark:text-teal-400">
                        {formatBdt(p.netContributionPoisha)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {attribution && (
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Campaign &amp; Platform Attribution (Ad-ROAS &amp; Blended MER)
                </h3>
                <p className="text-sm text-muted-foreground">
                  Matches online order UTM tags (<code>utm_source</code>,{' '}
                  <code>utm_campaign</code>, <code>fbclid</code>) against logged ad spend
                </p>
              </div>
              <AppSelect
                value={attributionDays}
                onValueChange={setAttributionDays}
                options={[
                  { value: '30', label: 'Last 30 Days' },
                  { value: '90', label: 'Last 90 Days' },
                  { value: '180', label: 'Last 180 Days' },
                  { value: '0', label: 'All Time' },
                ]}
                triggerClassName="w-40"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Blended MER (Delivered Rev ÷ Ad Spend)
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-teal-700 dark:text-teal-400">
                  {attribution.summary.blendedMer.toFixed(2)}x
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Blended Delivered CPA
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-foreground">
                  {formatBdt(attribution.summary.blendedDeliveredCpaPoisha, {
                    showDecimals: true,
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3.5">
                <p className="text-xs font-semibold uppercase text-muted-foreground">
                  Delivered Revenue ({attribution.summary.totalDeliveredOrders} orders)
                </p>
                <p className="mt-1 font-mono text-xl font-extrabold text-foreground">
                  {formatBdt(attribution.summary.totalDeliveredRevenuePoisha)}
                </p>
              </div>
            </div>

            {attribution.byPlatform.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {attribution.byPlatform.map((plat) => (
                  <div
                    key={plat.platform}
                    className="rounded-xl border border-border bg-card p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="secondary" className="font-bold">
                        {plat.platform}
                      </Badge>
                      <Badge
                        variant={
                          plat.roas >= 3
                            ? 'default'
                            : plat.roas >= 1.5
                              ? 'secondary'
                              : 'outline'
                        }
                        className="font-mono"
                      >
                        {plat.roas.toFixed(2)}x ROAS
                      </Badge>
                    </div>
                    <div className="mt-2.5 space-y-1 text-xs text-muted-foreground">
                      <div className="flex justify-between">
                        <span>Spend</span>
                        <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                          {formatBdt(plat.adSpendPoisha)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Delivered Rev</span>
                        <span className="font-mono font-semibold text-foreground">
                          {formatBdt(plat.deliveredRevenuePoisha)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Delivered / RTO</span>
                        <span className="font-mono text-foreground">
                          {plat.deliveredOrders} / {plat.returnedOrders} ({plat.returnRatePct}%)
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Delivered CPA</span>
                        <span className="font-mono text-foreground">
                          {formatBdt(plat.deliveredCpaPoisha, { showDecimals: true })}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {attribution.byCampaign.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">UTM Campaign</th>
                      <th className="py-2.5 pr-3">Platform</th>
                      <th className="py-2.5 pr-3 text-right">Ad Spend</th>
                      <th className="py-2.5 pr-3 text-right">Raw / Delivered</th>
                      <th className="py-2.5 pr-3 text-right">Return %</th>
                      <th className="py-2.5 pr-3 text-right">Delivered Rev</th>
                      <th className="py-2.5 pr-3 text-right">ROAS</th>
                      <th className="py-2.5 text-right">Delivered CPA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 font-mono">
                    {attribution.byCampaign.map((c) => (
                      <tr key={`${c.platform}:${c.campaign}`} className="hover:bg-muted/40">
                        <td className="py-2.5 pr-3 font-sans font-semibold text-foreground">
                          {c.campaign}
                        </td>
                        <td className="py-2.5 pr-3 font-sans">
                          <Badge variant="outline">{c.platform}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-right text-amber-700 dark:text-amber-400">
                          {formatBdt(c.adSpendPoisha)}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          {c.rawOrders} / {c.deliveredOrders}
                        </td>
                        <td className="py-2.5 pr-3 text-right">
                          <span
                            className={
                              c.returnRatePct >= 20
                                ? 'font-bold text-rose-600 dark:text-rose-400'
                                : 'text-muted-foreground'
                            }
                          >
                            {c.returnRatePct}%
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-foreground">
                          {formatBdt(c.deliveredRevenuePoisha)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold text-teal-700 dark:text-teal-400">
                          {c.roas.toFixed(2)}x
                        </td>
                        <td className="py-2.5 text-right">
                          {formatBdt(c.deliveredCpaPoisha, { showDecimals: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-foreground">Logged Ad Spend History</h3>
            <AppSelect
              value={platformFilter}
              onValueChange={setPlatformFilter}
              options={[
                { value: 'ALL', label: 'All Platforms' },
                { value: 'META', label: 'Facebook / Meta' },
                { value: 'TIKTOK', label: 'TikTok' },
                { value: 'GOOGLE', label: 'Google' },
                { value: 'INFLUENCER', label: 'Influencer' },
                { value: 'BOOST', label: 'Agency Boost' },
              ]}
              triggerClassName="w-48"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Platform / Campaign</th>
                  <th className="py-2.5 pr-3">Product</th>
                  <th className="py-2.5 pr-3 text-right">USD / Rate</th>
                  <th className="py-2.5 pr-3 text-right">BDT Spend</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredEntries.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/40">
                    <td className="py-2.5 pr-3 font-mono">{new Date(e.spendDate).toLocaleDateString()}</td>
                    <td className="py-2.5 pr-3">
                      <Badge variant="secondary" className="font-bold">{e.platform}</Badge>
                      {e.campaignName && (
                        <span className="mt-1 block text-sm text-muted-foreground">{e.campaignName}</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-muted-foreground">{e.product?.name || 'All Products'}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-muted-foreground">
                      {e.usdAmountCents
                        ? `$${(e.usdAmountCents / 100).toFixed(2)} @ ৳${((e.exchangeRatePoishaPerUsd || 0) / 100).toFixed(2)}`
                        : 'Direct BDT'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-foreground">
                      {formatBdt(e.bdtAmountPoisha)}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDeleteTarget(e)}
                        className="text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                        title="Delete & Reverse Journal"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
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
        <form onSubmit={handleSave} className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">Spend Date *</Label>
              <Input
                type="date"
                required
                value={spendDate}
                onChange={(e) => setSpendDate(e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Platform</Label>
              <AppSelect
                value={platform}
                onValueChange={setPlatform}
                options={[
                  { value: 'META', label: 'Facebook / Meta' },
                  { value: 'TIKTOK', label: 'TikTok Ads' },
                  { value: 'GOOGLE', label: 'Google Ads' },
                  { value: 'INFLUENCER', label: 'Influencer' },
                  { value: 'BOOST', label: 'Agency Boost' },
                  { value: 'OTHER', label: 'Other' },
                ]}
              />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">Attributed Product</Label>
            <AppSelect
              value={productId}
              onValueChange={setProductId}
              options={[
                { value: '', label: 'All Products / Brand Campaign' },
                ...products.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
          <Input
            value={campaignName}
            onChange={(e) => setCampaignName(e.target.value)}
            placeholder="Campaign Name (optional)"
          />
          <Tabs
            value={currencyMode}
            onValueChange={(v) => setCurrencyMode(v as 'USD' | 'BDT')}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="USD">USD × Dollar Rate</TabsTrigger>
              <TabsTrigger value="BDT">Direct BDT (৳)</TabsTrigger>
            </TabsList>
          </Tabs>
          {currencyMode === 'USD' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1.5 block">USD Spend ($)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  required
                  value={usdAmount}
                  onChange={(e) => setUsdAmount(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
              <div>
                <Label className="mb-1.5 block">Bank Rate (৳/$)</Label>
                <Input
                  type="number"
                  step="0.1"
                  min={0}
                  required
                  value={dollarRate}
                  onChange={(e) => setDollarRate(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            </div>
          ) : (
            <Input
              type="number"
              min={1}
              required
              value={bdtAmount}
              onChange={(e) => setBdtAmount(Number(e.target.value))}
              placeholder="Total BDT Spend"
              className="font-mono"
            />
          )}
          <div className="rounded-lg bg-muted/60 px-3.5 py-2.5 text-right font-mono font-bold text-teal-800 dark:text-teal-300">
            Converted Cost: ৳{computedBdtPreview.toLocaleString('en-IN')}
          </div>
          <div>
            <Label className="mb-1.5 block">Payment Account</Label>
            <AppSelect
              value={paymentAccountCode}
              onValueChange={setPaymentAccountCode}
              options={[
                { value: '1010', label: '1010 — Dual-Currency Bank Card' },
                { value: '1020', label: '1020 — bKash / Nagad MFS' },
                { value: '1000', label: '1000 — Cash in Hand' },
              ]}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              Save &amp; Post Ledger
            </Button>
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
