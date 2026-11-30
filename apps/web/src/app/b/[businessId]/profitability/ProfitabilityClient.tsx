'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, TrendingUp } from 'lucide-react';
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
import {
  bdtToPoisha,
  calculateProfitProjection,
  formatBdt,
  poishaToBdt,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Button,
  Input,
  KpiCard,
  Label,
  PageHeader,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface LiveProfitabilityResponse {
  periodDays: number;
  channels: {
    online: {
      rawOrders: number;
      confirmedOrders: number;
      deliveredOrders: number;
      returnedOrders: number;
      revenuePoisha: string;
      cogsPoisha: string;
      adSpendPoisha: string;
      logisticsFeesPoisha: string;
      netProfitPoisha: string;
      marginPct: number;
    };
    offlinePos: {
      salesCount: number;
      revenuePoisha: string;
      cogsPoisha: string;
      netProfitPoisha: string;
      marginPct: number;
    };
    damageLossPoisha: string;
    operatingExpensePoisha: string;
  };
  products: Array<{
    productId: string;
    productName: string;
    sourcingMode: string;
    onlineDeliveredUnits: number;
    posSoldUnits: number;
    returnedUnits: number;
    totalSoldUnits: number;
    revenuePoisha: string;
    cogsPoisha: string;
    adSpendPoisha: string;
    logisticsFeesPoisha: string;
    damageLossPoisha: string;
    netProfitPoisha: string;
    marginPct: number;
    avgSellingPricePoisha: string;
    avgUnitCogsPoisha: string;
    deliveredCpaPoisha: string;
    breakEvenCpaPoisha: string;
  }>;
  simulatorDefaults: {
    sellingPriceBdt: number;
    productCostBdt: number;
    rawOrders: number;
    confirmationRatePct: number;
    deliverySuccessRatePct: number;
    adCpaPerRawOrderBdt: number;
    deliveryChargePerShippedBdt: number;
    extraReturnChargePerReturnBdt: number;
    packagingPerShippedBdt: number;
    codChargeBps: number;
    operationalOverheadPerRawOrderBdt: number;
    callSmsPerRawOrderBdt: number;
    batchDamageLossBdt: number;
  };
}

export function ProfitabilityClient({ businessId }: { businessId: string }) {
  const [mode, setMode] = useState<'LIVE' | 'SIMULATOR'>('LIVE');
  const [days, setDays] = useState(30);
  const [data, setData] = useState<LiveProfitabilityResponse | null>(null);

  const [sim, setSim] = useState({
    sellingPriceBdt: 1200,
    productCostBdt: 450,
    rawOrders: 1000,
    confirmationRatePct: 85,
    deliverySuccessRatePct: 80,
    adCpaPerRawOrderBdt: 150,
    deliveryChargePerShippedBdt: 110,
    extraReturnChargePerReturnBdt: 55,
    packagingPerShippedBdt: 25,
    codChargeBps: 100,
    operationalOverheadPerRawOrderBdt: 35,
    callSmsPerRawOrderBdt: 12,
    batchDamageLossBdt: 0,
  });

  async function load(period = days) {
    try {
      const res = await apiRequest<LiveProfitabilityResponse>(
        `/businesses/${businessId}/marketing/profitability?days=${period}`,
      );
      setData(res);
      setSim(res.simulatorDefaults);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load profitability');
    }
  }

  useEffect(() => {
    load(days);
  }, [businessId, days]);

  const simResult = useMemo(
    () =>
      calculateProfitProjection({
        sellingPricePoisha: bdtToPoisha(sim.sellingPriceBdt),
        productCostPoisha: bdtToPoisha(sim.productCostBdt),
        rawOrders: sim.rawOrders,
        confirmationRatePct: sim.confirmationRatePct,
        deliverySuccessRatePct: sim.deliverySuccessRatePct,
        adCpaPerRawOrderPoisha: bdtToPoisha(sim.adCpaPerRawOrderBdt),
        deliveryChargePerShippedPoisha: bdtToPoisha(sim.deliveryChargePerShippedBdt),
        extraReturnChargePerReturnPoisha: bdtToPoisha(sim.extraReturnChargePerReturnBdt),
        packagingPerShippedPoisha: bdtToPoisha(sim.packagingPerShippedBdt),
        codChargeBps: sim.codChargeBps,
        operationalOverheadPerRawOrderPoisha: bdtToPoisha(
          sim.operationalOverheadPerRawOrderBdt,
        ),
        callSmsPerRawOrderPoisha: bdtToPoisha(sim.callSmsPerRawOrderBdt),
        batchDamageLossPoisha: bdtToPoisha(sim.batchDamageLossBdt),
      }),
    [sim],
  );

  const liveProductChart = useMemo(
    () =>
      (data?.products ?? []).slice(0, 8).map((p) => ({
        name: p.productName.slice(0, 14),
        revenue: Math.round(poishaToBdt(p.revenuePoisha)),
        netProfit: Math.round(poishaToBdt(p.netProfitPoisha)),
      })),
    [data],
  );

  const simWaterfallChart = useMemo(
    () => [
      { stage: 'Delivered Rev', amount: Math.round(poishaToBdt(simResult.deliveredRevenuePoisha)) },
      { stage: 'Product COGS', amount: Math.round(poishaToBdt(simResult.productCostTotalPoisha)) },
      { stage: 'Ad Spend', amount: Math.round(poishaToBdt(simResult.advertisingTotalPoisha)) },
      {
        stage: 'Courier & COD',
        amount: Math.round(
          poishaToBdt(
            simResult.courierDeliveryTotalPoisha +
              simResult.returnChargeTotalPoisha +
              simResult.codChargeTotalPoisha,
          ),
        ),
      },
      {
        stage: 'Ops & Pack',
        amount: Math.round(
          poishaToBdt(
            simResult.packagingTotalPoisha +
              simResult.operationalTotalPoisha +
              simResult.callSmsTotalPoisha +
              simResult.damageLossPoisha,
          ),
        ),
      },
      { stage: 'Net Profit', amount: Math.round(poishaToBdt(simResult.netProfitPoisha)) },
    ],
    [simResult],
  );

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <PageHeader
          title="Real-Time Product Profit Engine"
          subtitle="From Raw Materials to Real Profit — true net profit using batch COGS, courier/return fees, ad spend & damage loss"
          actions={
            <>
              {mode === 'LIVE' && data && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      exportToCsv(
                        'product-profitability.csv',
                        ['Product', 'Mode', 'Deliv Units', 'POS Units', 'Returned', 'Revenue (BDT)', 'COGS (BDT)', 'Ad Spend (BDT)', 'Logistics+Loss (BDT)', 'Net Profit (BDT)', 'Margin %'],
                        data.products.map((p) => [
                          p.productName,
                          p.sourcingMode,
                          p.onlineDeliveredUnits,
                          p.posSoldUnits,
                          p.returnedUnits,
                          poishaToBdt(p.revenuePoisha),
                          poishaToBdt(p.cogsPoisha),
                          poishaToBdt(p.adSpendPoisha),
                          poishaToBdt(BigInt(p.logisticsFeesPoisha) + BigInt(p.damageLossPoisha)),
                          poishaToBdt(p.netProfitPoisha),
                          p.marginPct.toFixed(2),
                        ]),
                      )
                    }
                  >
                    <Download className="h-4 w-4" /> CSV
                  </Button>
                  <AppSelect
                    value={String(days)}
                    onValueChange={(v) => setDays(Number(v))}
                    options={[
                      { value: '7', label: 'Last 7 Days' },
                      { value: '30', label: 'Last 30 Days' },
                      { value: '90', label: 'Last 90 Days' },
                      { value: '0', label: 'All Time' },
                    ]}
                    triggerClassName="w-40"
                  />
                </>
              )}
              <Tabs value={mode} onValueChange={(v) => setMode(v as 'LIVE' | 'SIMULATOR')}>
                <TabsList>
                  <TabsTrigger value="LIVE">Live Actual Mode</TabsTrigger>
                  <TabsTrigger value="SIMULATOR">What-If Simulator</TabsTrigger>
                </TabsList>
              </Tabs>
            </>
          }
        />

        {mode === 'LIVE' ? (
          !data ? (
            <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />
          ) : (
            <div className="space-y-6">
              <div className="grid gap-4 md:grid-cols-3">
                <KpiCard
                  label="Online D2C / Courier Net Profit"
                  value={formatBdt(data.channels.online.netProfitPoisha)}
                  badge={`${data.channels.online.marginPct.toFixed(1)}%`}
                  sub={`Rev ${formatBdt(data.channels.online.revenuePoisha)} · COGS ${formatBdt(data.channels.online.cogsPoisha)} · Ads ${formatBdt(data.channels.online.adSpendPoisha)}`}
                />
                <KpiCard
                  label="Offline Showroom / Quick POS"
                  value={formatBdt(data.channels.offlinePos.netProfitPoisha)}
                  tone="teal"
                  badge={`${data.channels.offlinePos.marginPct.toFixed(1)}%`}
                  sub={`${data.channels.offlinePos.salesCount} sales · Rev ${formatBdt(data.channels.offlinePos.revenuePoisha)}`}
                />
                <KpiCard
                  label="Damages, Scrap & Fixed Overhead"
                  value={formatBdt(
                    BigInt(data.channels.damageLossPoisha) +
                      BigInt(data.channels.operatingExpensePoisha),
                  )}
                  tone="rose"
                  sub={`Damaged: ${formatBdt(data.channels.damageLossPoisha)} · OpEx: ${formatBdt(data.channels.operatingExpensePoisha)}`}
                />
              </div>

              {liveProductChart.length > 0 && (
                <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                  <h3 className="mb-3 text-base font-bold text-foreground">
                    Per-Product Revenue vs. Real Net Profit (BDT)
                  </h3>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={liveProductChart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                        <Tooltip
                          formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`}
                          contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="revenue" name="Revenue (৳)" fill="#0f172a" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="netProfit" name="Net Profit (৳)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <div className="mb-3 flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-teal-600" />
                  <h3 className="text-base font-bold text-foreground">
                    Per-Product Real Net Profit &amp; Break-Even CPA Breakdown
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Product</th>
                        <th className="py-2.5 pr-3 text-right">Deliv / POS / Ret</th>
                        <th className="py-2.5 pr-3 text-right">Revenue</th>
                        <th className="py-2.5 pr-3 text-right">Batch COGS</th>
                        <th className="py-2.5 pr-3 text-right">Ad Spend</th>
                        <th className="py-2.5 pr-3 text-right">Courier + Loss</th>
                        <th className="py-2.5 pr-3 text-right">Net Profit</th>
                        <th className="py-2.5 text-right">CPA / Break-Even</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {data.products.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-muted-foreground">
                            No delivered orders, POS sales, or ad spend recorded in this window yet.
                          </td>
                        </tr>
                      ) : (
                        data.products.map((p) => {
                          const netBig = BigInt(p.netProfitPoisha);
                          return (
                            <tr key={p.productId}>
                              <td className="py-3 pr-3">
                                <p className="font-bold text-foreground">{p.productName}</p>
                                <p className="font-mono text-xs text-muted-foreground">
                                  {p.sourcingMode} · Avg Cost{' '}
                                  {formatBdt(p.avgUnitCogsPoisha, { showDecimals: true })}
                                </p>
                              </td>
                              <td className="py-3 pr-3 text-right font-mono">
                                {p.onlineDeliveredUnits} / {p.posSoldUnits} /{' '}
                                <span className="text-rose-600 dark:text-rose-400">{p.returnedUnits}</span>
                              </td>
                              <td className="py-3 pr-3 text-right font-mono">{formatBdt(p.revenuePoisha)}</td>
                              <td className="py-3 pr-3 text-right font-mono text-muted-foreground">
                                {formatBdt(p.cogsPoisha)}
                              </td>
                              <td className="py-3 pr-3 text-right font-mono text-amber-700 dark:text-amber-400">
                                {formatBdt(p.adSpendPoisha)}
                              </td>
                              <td className="py-3 pr-3 text-right font-mono text-rose-600 dark:text-rose-400">
                                {formatBdt(BigInt(p.logisticsFeesPoisha) + BigInt(p.damageLossPoisha))}
                              </td>
                              <td
                                className={`py-3 pr-3 text-right font-mono font-extrabold ${
                                  netBig >= 0n ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                                }`}
                              >
                                {formatBdt(p.netProfitPoisha)}{' '}
                                <span className="text-xs font-semibold">({p.marginPct.toFixed(1)}%)</span>
                              </td>
                              <td className="py-3 text-right font-mono text-sm">
                                <div>{formatBdt(p.deliveredCpaPoisha)}</div>
                                <div className="text-xs text-muted-foreground">Max {formatBdt(p.breakEvenCpaPoisha)}</div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-6">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-base font-bold text-foreground">
                  What-If Scenario Inputs (Pre-Loaded from Business Real Data)
                </h3>
                {data && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSim(data.simulatorDefaults)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Reset 30d
                  </Button>
                )}
              </div>

              <div className="grid gap-3.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    ['sellingPriceBdt', 'Selling Price (৳)'],
                    ['productCostBdt', 'Batch COGS / Unit (৳)'],
                    ['rawOrders', 'Target Raw Orders'],
                    ['confirmationRatePct', 'Confirm Rate (%)'],
                    ['deliverySuccessRatePct', 'Delivery Success (%)'],
                    ['adCpaPerRawOrderBdt', 'Ad CPA / Raw Order (৳)'],
                    ['deliveryChargePerShippedBdt', 'Courier Fee / Shipped (৳)'],
                    ['extraReturnChargePerReturnBdt', 'Extra Return Fee (৳)'],
                    ['packagingPerShippedBdt', 'Packaging / Shipped (৳)'],
                    ['codChargeBps', 'COD Fee (bps, 100 = 1%)'],
                    ['operationalOverheadPerRawOrderBdt', 'Overhead / Raw Order (৳)'],
                    ['callSmsPerRawOrderBdt', 'Call & SMS / Order (৳)'],
                    ['batchDamageLossBdt', 'Damage / Expiry Loss (৳)'],
                  ] as Array<[keyof typeof sim, string]>
                ).map(([key, label]) => (
                  <div key={key}>
                    <Label className="mb-1.5 block text-sm">{label}</Label>
                    <Input
                      type="number"
                      value={sim[key]}
                      onChange={(e) =>
                        setSim((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                      className="font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 lg:col-span-6">
              <div
                className={`rounded-xl border p-5 shadow-xs ${
                  simResult.netProfitPoisha >= 0n
                    ? 'border-teal-300 bg-teal-50/70 dark:border-teal-800 dark:bg-teal-950/30'
                    : 'border-rose-300 bg-rose-50/70 dark:border-rose-800 dark:bg-rose-950/30'
                }`}
              >
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Projected Net Profit
                </p>
                <p
                  className={`mt-1 text-3xl font-extrabold ${
                    simResult.netProfitPoisha >= 0n ? 'text-teal-900 dark:text-teal-300' : 'text-rose-900 dark:text-rose-300'
                  }`}
                >
                  {formatBdt(simResult.netProfitPoisha)}
                </p>
                <p className="mt-1.5 text-sm font-semibold text-foreground">
                  Margin: {simResult.netProfitMarginPct.toFixed(2)}% · Profit / Delivered:{' '}
                  {formatBdt(simResult.profitPerDeliveredOrderPoisha)} · Break-Even Raw CPA:{' '}
                  <strong className="font-mono text-teal-800 dark:text-teal-300">
                    {formatBdt(simResult.breakEvenRawOrderCpaPoisha)}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h4 className="mb-2 text-sm font-bold text-foreground">
                  Projected Revenue &amp; Cost Waterfall (BDT)
                </h4>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={simWaterfallChart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="stage" tick={{ fontSize: 12, fill: '#64748b' }} />
                      <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                      <Tooltip
                        formatter={(v: unknown) => `৳${Number(v || 0).toLocaleString('en-IN')}`}
                        contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                      />
                      <Bar dataKey="amount" name="Amount (৳)" fill="#0d9488" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
