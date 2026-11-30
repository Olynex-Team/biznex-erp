'use client';

import React, { useMemo, useState } from 'react';
import {
  bdtToPoisha,
  calculateProfitProjection,
  formatBdt,
} from '@biznex/shared';

export function ProfitSimulator() {
  const [sellingPrice, setSellingPrice] = useState(1100);
  const [productCost, setProductCost] = useState(440);
  const [rawOrders, setRawOrders] = useState(100);
  const [adCpa, setAdCpa] = useState(100);
  const [deliveryCharge, setDeliveryCharge] = useState(100);
  const [returnCharge, setReturnCharge] = useState(60);
  const [packaging, setPackaging] = useState(25);
  const [codPct, setCodPct] = useState(1);
  const [overhead, setOverhead] = useState(40);
  const [callSms, setCallSms] = useState(5);
  const [damageLoss, setDamageLoss] = useState(500);
  const [confirmRate, setConfirmRate] = useState(85);
  const [deliveryRate, setDeliveryRate] = useState(80);

  const result = useMemo(
    () =>
      calculateProfitProjection({
        sellingPricePoisha: bdtToPoisha(sellingPrice || 0),
        productCostPoisha: bdtToPoisha(productCost || 0),
        rawOrders: rawOrders || 0,
        confirmationRatePct: confirmRate,
        deliverySuccessRatePct: deliveryRate,
        adCpaPerRawOrderPoisha: bdtToPoisha(adCpa || 0),
        deliveryChargePerShippedPoisha: bdtToPoisha(deliveryCharge || 0),
        extraReturnChargePerReturnPoisha: bdtToPoisha(returnCharge || 0),
        packagingPerShippedPoisha: bdtToPoisha(packaging || 0),
        codChargeBps: Math.round((codPct || 0) * 100),
        operationalOverheadPerRawOrderPoisha: bdtToPoisha(overhead || 0),
        callSmsPerRawOrderPoisha: bdtToPoisha(callSms || 0),
        batchDamageLossPoisha: bdtToPoisha(damageLoss || 0),
      }),
    [
      sellingPrice,
      productCost,
      rawOrders,
      confirmRate,
      deliveryRate,
      adCpa,
      deliveryCharge,
      returnCharge,
      packaging,
      codPct,
      overhead,
      callSms,
      damageLoss,
    ],
  );

  const isProfitable = result.netProfitPoisha >= 0n;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
        <h2 className="text-base font-bold text-slate-900">
          Real E-Commerce & Manufacturing Profit Simulator
        </h2>
        <p className="mb-5 text-xs text-slate-500">
          Powered by exact integer-poisha accounting math (`@biznex/shared`). Adjust any unit cost, CPA, or delivery success rate.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          {[
            { label: 'Selling Price (৳)', val: sellingPrice, set: setSellingPrice },
            { label: 'Product / BOM Cost (৳)', val: productCost, set: setProductCost },
            { label: 'Raw Orders', val: rawOrders, set: setRawOrders },
            { label: 'Ad CPA / Raw Order (৳)', val: adCpa, set: setAdCpa },
            { label: 'Courier Delivery Fee (৳)', val: deliveryCharge, set: setDeliveryCharge },
            { label: 'Extra Return Charge (৳)', val: returnCharge, set: setReturnCharge },
            { label: 'Packaging / Shipped (৳)', val: packaging, set: setPackaging },
            { label: 'COD Fee (%)', val: codPct, set: setCodPct, step: '0.1' },
            { label: 'Overhead / Raw Order (৳)', val: overhead, set: setOverhead },
            { label: 'Call & SMS / Order (৳)', val: callSms, set: setCallSms },
            { label: 'Batch Damage / Loss (৳)', val: damageLoss, set: setDamageLoss },
          ].map((field) => (
            <label key={field.label} className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">
                {field.label}
              </span>
              <input
                type="number"
                step={field.step || '1'}
                min="0"
                value={field.val}
                onChange={(e) => field.set(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
          ))}
        </div>

        <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold text-slate-700">
              <span>Order Confirmation Rate</span>
              <span className="text-teal-700">{confirmRate}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={confirmRate}
              onChange={(e) => setConfirmRate(Number(e.target.value))}
              className="w-full accent-teal-600"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold text-slate-700">
              <span>Delivery Success Rate</span>
              <span className="text-teal-700">{deliveryRate}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={deliveryRate}
              onChange={(e) => setDeliveryRate(Number(e.target.value))}
              className="w-full accent-teal-600"
            />
          </div>
        </div>
      </div>

      <div className="space-y-4 lg:col-span-5">
        <div
          className={`rounded-xl border p-5 shadow-xs ${
            isProfitable
              ? 'border-teal-200 bg-teal-50/70'
              : 'border-rose-200 bg-rose-50/70'
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Estimated Net Profit
          </p>
          <p
            className={`mt-1 text-3xl font-extrabold ${
              isProfitable ? 'text-teal-800' : 'text-rose-700'
            }`}
          >
            {formatBdt(result.netProfitPoisha)}
          </p>
          <p className="mt-1 text-xs font-medium text-slate-600">
            Net Margin: <strong>{result.netProfitMarginPct.toFixed(2)}%</strong> · Profit / Delivered:{' '}
            <strong>{formatBdt(result.profitPerDeliveredOrderPoisha, { showDecimals: true })}</strong>
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-white/80 p-3 text-center">
            <div>
              <p className="text-[11px] text-slate-500">Shipped</p>
              <p className="text-base font-bold text-slate-900">{result.shippedOrders}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Delivered</p>
              <p className="text-base font-bold text-teal-700">{result.deliveredOrders}</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Returned</p>
              <p className="text-base font-bold text-rose-600">{result.returnedOrders}</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="mb-3 text-sm font-bold text-slate-900">Expense Breakdown</h3>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between font-semibold text-slate-900">
              <dt>Delivered Revenue</dt>
              <dd>{formatBdt(result.deliveredRevenuePoisha)}</dd>
            </div>
            <div className="border-t border-slate-100 pt-2" />
            {[
              ['Product / BOM Cost', result.productCostTotalPoisha],
              ['Advertising Spend', result.advertisingTotalPoisha],
              ['Courier Delivery Fees', result.courierDeliveryTotalPoisha],
              ['Return Charges', result.returnChargeTotalPoisha],
              ['Packaging', result.packagingTotalPoisha],
              ['COD Charges', result.codChargeTotalPoisha],
              ['Operational Overhead', result.operationalTotalPoisha],
              ['Call & SMS', result.callSmsTotalPoisha],
              ['Damage / Loss', result.damageLossPoisha],
            ].map(([label, val]) => (
              <div key={label as string} className="flex justify-between text-slate-600">
                <dt>{label as string}</dt>
                <dd className="font-mono">{formatBdt(val as bigint)}</dd>
              </div>
            ))}
            <div className="flex justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
              <dt>Total Expenses</dt>
              <dd className="font-mono">{formatBdt(result.totalExpensesPoisha)}</dd>
            </div>
            <div className="flex justify-between rounded-lg bg-slate-50 p-2.5 text-xs font-semibold text-slate-700">
              <dt>Break-Even Raw Order CPA</dt>
              <dd className="font-mono text-slate-900">
                {formatBdt(result.breakEvenRawOrderCpaPoisha, { showDecimals: true })}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
