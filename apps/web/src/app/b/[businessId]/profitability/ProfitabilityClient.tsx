'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, RefreshCw, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import {
  bdtToPoisha,
  calculateProfitProjection,
  formatBdt,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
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

  // What-If Simulator inputs (auto-hydrated from real 30-day averages!)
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

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Real-Time Product Profit Engine (Live Actual + What-If Simulator)
            </h2>
            <p className="text-xs text-slate-500">
              True net profit per product &amp; channel using locked historical batch COGS, real courier/return fees, ad spend &amp; damage write-offs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'LIVE' && (
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                <option value={7}>Last 7 Days</option>
                <option value={30}>Last 30 Days</option>
                <option value={90}>Last 90 Days</option>
                <option value={0}>All Time</option>
              </select>
            )}
            <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setMode('LIVE')}
                className={`rounded-md px-3 py-1.5 ${
                  mode === 'LIVE' ? 'bg-slate-900 text-white' : 'text-slate-600'
                }`}
              >
                Live Actual Mode
              </button>
              <button
                type="button"
                onClick={() => setMode('SIMULATOR')}
                className={`rounded-md px-3 py-1.5 ${
                  mode === 'SIMULATOR' ? 'bg-teal-600 text-white' : 'text-slate-600'
                }`}
              >
                What-If Simulator
              </button>
            </div>
          </div>
        </div>

        {mode === 'LIVE' ? (
          !data ? (
            <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ) : (
            <div className="space-y-6">
              {/* Online vs Offline Channel Comparison */}
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Online D2C / Courier Channel
                  </p>
                  <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                    {formatBdt(data.channels.online.netProfitPoisha)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Rev {formatBdt(data.channels.online.revenuePoisha)} · Margin{' '}
                    <strong className="text-teal-700">
                      {data.channels.online.marginPct.toFixed(1)}%
                    </strong>
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    COGS {formatBdt(data.channels.online.cogsPoisha)} · Ads{' '}
                    {formatBdt(data.channels.online.adSpendPoisha)} · Courier{' '}
                    {formatBdt(data.channels.online.logisticsFeesPoisha)}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Offline Showroom / Quick POS
                  </p>
                  <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                    {formatBdt(data.channels.offlinePos.netProfitPoisha)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Rev {formatBdt(data.channels.offlinePos.revenuePoisha)} · Margin{' '}
                    <strong className="text-teal-700">
                      {data.channels.offlinePos.marginPct.toFixed(1)}%
                    </strong>
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {data.channels.offlinePos.salesCount} sales · COGS{' '}
                    {formatBdt(data.channels.offlinePos.cogsPoisha)}
                  </p>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-5 shadow-xs">
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
                    Damages, Scrap &amp; Fixed Overhead
                  </p>
                  <p className="mt-1.5 text-2xl font-extrabold text-rose-900">
                    {formatBdt(
                      BigInt(data.channels.damageLossPoisha) +
                        BigInt(data.channels.operatingExpensePoisha),
                    )}
                  </p>
                  <p className="mt-1 text-xs text-rose-700">
                    Damaged/Expired: {formatBdt(data.channels.damageLossPoisha)} · Operating Expenses:{' '}
                    {formatBdt(data.channels.operatingExpensePoisha)}
                  </p>
                </div>
              </div>

              {/* Live Per-Product Net Profit Table */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="mb-3 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Per-Product Real Net Profit &amp; Break-Even CPA Breakdown
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Product</th>
                        <th className="py-2 pr-3 text-right">Deliv / POS / Ret</th>
                        <th className="py-2 pr-3 text-right">Revenue</th>
                        <th className="py-2 pr-3 text-right">Batch COGS</th>
                        <th className="py-2 pr-3 text-right">Ad Spend</th>
                        <th className="py-2 pr-3 text-right">Courier + Loss</th>
                        <th className="py-2 pr-3 text-right">Net Profit</th>
                        <th className="py-2 text-right">CPA / Break-Even</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.products.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400">
                            No delivered orders, POS sales, or ad spend recorded in this window yet.
                          </td>
                        </tr>
                      ) : (
                        data.products.map((p) => {
                          const netBig = BigInt(p.netProfitPoisha);
                          return (
                            <tr key={p.productId}>
                              <td className="py-2.5 pr-3">
                                <p className="font-bold text-slate-900">{p.productName}</p>
                                <p className="font-mono text-[10px] text-slate-500">
                                  {p.sourcingMode} · Avg Cost{' '}
                                  {formatBdt(p.avgUnitCogsPoisha, { showDecimals: true })}
                                </p>
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono">
                                {p.onlineDeliveredUnits} / {p.posSoldUnits} /{' '}
                                <span className="text-rose-600">{p.returnedUnits}</span>
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono">
                                {formatBdt(p.revenuePoisha)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono text-slate-600">
                                {formatBdt(p.cogsPoisha)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono text-amber-700">
                                {formatBdt(p.adSpendPoisha)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono text-rose-600">
                                {formatBdt(
                                  BigInt(p.logisticsFeesPoisha) + BigInt(p.damageLossPoisha),
                                )}
                              </td>
                              <td
                                className={`py-2.5 pr-3 text-right font-mono font-extrabold ${
                                  netBig >= 0n ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {formatBdt(p.netProfitPoisha)}{' '}
                                <span className="text-[10px] font-semibold">
                                  ({p.marginPct.toFixed(1)}%)
                                </span>
                              </td>
                              <td className="py-2.5 text-right font-mono text-[11px]">
                                <div>{formatBdt(p.deliveredCpaPoisha)}</div>
                                <div className="text-slate-400">
                                  Max {formatBdt(p.breakEvenCpaPoisha)}
                                </div>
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
          /* WHAT-IF SIMULATOR PRE-LOADED WITH REAL 30-DAY BUSINESS AVERAGES */
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    What-If Scenario Inputs (Pre-Loaded from Business Real Data)
                  </h3>
                </div>
                {data && (
                  <button
                    type="button"
                    onClick={() => setSim(data.simulatorDefaults)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3 w-3" /> Reset to 30d Real Averages
                  </button>
                )}
              </div>

              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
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
                  <label key={key} className="block">
                    <span className="mb-1 block font-semibold text-slate-600">
                      {label}
                    </span>
                    <input
                      type="number"
                      value={sim[key]}
                      onChange={(e) =>
                        setSim((prev) => ({ ...prev, [key]: Number(e.target.value) }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-4 lg:col-span-5">
              <div
                className={`rounded-xl border p-6 shadow-xs ${
                  simResult.netProfitPoisha >= 0n
                    ? 'border-teal-300 bg-teal-50/70'
                    : 'border-rose-300 bg-rose-50/70'
                }`}
              >
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Projected Net Profit
                </p>
                <p
                  className={`mt-1 text-3xl font-extrabold ${
                    simResult.netProfitPoisha >= 0n ? 'text-teal-900' : 'text-rose-900'
                  }`}
                >
                  {formatBdt(simResult.netProfitPoisha)}
                </p>
                <p className="mt-1 text-xs font-semibold text-slate-700">
                  Margin: {simResult.netProfitMarginPct.toFixed(2)}% · Profit / Delivered:{' '}
                  {formatBdt(simResult.profitPerDeliveredOrderPoisha)}
                </p>
                <p className="mt-2 rounded-lg bg-white/80 px-3 py-2 text-xs font-bold text-slate-900">
                  Break-Even Raw Order CPA:{' '}
                  <span className="font-mono text-teal-700">
                    {formatBdt(simResult.breakEvenRawOrderCpaPoisha)}
                  </span>
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 text-xs shadow-xs">
                <h4 className="mb-2.5 font-bold text-slate-900">
                  Projected Funnel &amp; Cost Waterfall
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span>Shipped / Delivered / Returned</span>
                    <strong className="font-mono">
                      {simResult.shippedOrders} / {simResult.deliveredOrders} /{' '}
                      {simResult.returnedOrders}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivered Revenue</span>
                    <strong className="font-mono text-teal-700">
                      {formatBdt(simResult.deliveredRevenuePoisha)}
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Product COGS</span>
                    <span className="font-mono">−{formatBdt(simResult.productCostTotalPoisha)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Total Ad Spend</span>
                    <span className="font-mono">−{formatBdt(simResult.advertisingTotalPoisha)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Courier + Return + COD Fees</span>
                    <span className="font-mono">
                      −{formatBdt(
                        simResult.courierDeliveryTotalPoisha +
                          simResult.returnChargeTotalPoisha +
                          simResult.codChargeTotalPoisha,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Packaging + Overhead + Call/SMS + Damage</span>
                    <span className="font-mono">
                      −{formatBdt(
                        simResult.packagingTotalPoisha +
                          simResult.operationalTotalPoisha +
                          simResult.callSmsTotalPoisha +
                          simResult.damageLossPoisha,
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
