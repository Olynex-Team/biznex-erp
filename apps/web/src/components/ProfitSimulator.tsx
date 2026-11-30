'use client';

import React, { useMemo, useState } from 'react';
import {
  bdtToPoisha,
  calculateProfitProjection,
  formatBdt,
} from '@biznex/shared';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from '@/components/ui';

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
      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>Real E-Commerce &amp; Manufacturing Profit Simulator</CardTitle>
          <CardDescription>
            Powered by exact integer-poisha accounting math (@biznex/shared). Adjust any unit cost, CPA, or delivery success rate.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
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
              <div key={field.label} className="space-y-1.5">
                <Label>{field.label}</Label>
                <Input
                  type="number"
                  step={field.step || '1'}
                  min="0"
                  value={field.val}
                  onChange={(e) => field.set(Number(e.target.value))}
                  className="font-mono"
                />
              </div>
            ))}
          </div>

          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-sm font-semibold text-foreground">
                <span>Order Confirmation Rate</span>
                <span className="font-mono text-teal-700 dark:text-teal-400">
                  {confirmRate}%
                </span>
              </div>
              <Input
                type="range"
                min={10}
                max={100}
                value={confirmRate}
                onChange={(e) => setConfirmRate(Number(e.target.value))}
                className="h-3 cursor-pointer border-0 bg-transparent px-0 accent-teal-600 shadow-none focus-visible:ring-0"
              />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm font-semibold text-foreground">
                <span>Delivery Success Rate</span>
                <span className="font-mono text-teal-700 dark:text-teal-400">
                  {deliveryRate}%
                </span>
              </div>
              <Input
                type="range"
                min={10}
                max={100}
                value={deliveryRate}
                onChange={(e) => setDeliveryRate(Number(e.target.value))}
                className="h-3 cursor-pointer border-0 bg-transparent px-0 accent-teal-600 shadow-none focus-visible:ring-0"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4 lg:col-span-5">
        <Card
          className={
            isProfitable
              ? 'border-teal-200 bg-teal-50/70 dark:border-teal-900 dark:bg-teal-950/35'
              : 'border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/35'
          }
        >
          <CardContent className="pt-5">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Estimated Net Profit
            </p>
            <p
              className={`mt-1.5 font-mono text-3xl font-extrabold ${
                isProfitable
                  ? 'text-teal-800 dark:text-teal-300'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {formatBdt(result.netProfitPoisha)}
            </p>
            <p className="mt-1.5 text-sm font-medium text-muted-foreground">
              Net Margin:{' '}
              <strong className="text-foreground">
                {result.netProfitMarginPct.toFixed(2)}%
              </strong>{' '}
              · Profit / Delivered:{' '}
              <strong className="text-foreground">
                {formatBdt(result.profitPerDeliveredOrderPoisha, { showDecimals: true })}
              </strong>
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg border border-border bg-card/90 p-3 text-center">
              <div>
                <p className="text-xs text-muted-foreground">Shipped</p>
                <p className="font-mono text-base font-bold text-foreground">
                  {result.shippedOrders}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Delivered</p>
                <p className="font-mono text-base font-bold text-teal-700 dark:text-teal-400">
                  {result.deliveredOrders}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Returned</p>
                <p className="font-mono text-base font-bold text-rose-600 dark:text-rose-400">
                  {result.returnedOrders}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Expense Breakdown</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between font-bold text-foreground">
                <dt>Delivered Revenue</dt>
                <dd className="font-mono">{formatBdt(result.deliveredRevenuePoisha)}</dd>
              </div>
              <div className="border-t border-border pt-2" />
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
                <div key={label as string} className="flex justify-between text-muted-foreground">
                  <dt>{label as string}</dt>
                  <dd className="font-mono">{formatBdt(val as bigint)}</dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-border pt-2.5 font-bold text-foreground">
                <dt>Total Expenses</dt>
                <dd className="font-mono">{formatBdt(result.totalExpensesPoisha)}</dd>
              </div>
              <div className="flex justify-between rounded-lg border border-border bg-muted/50 p-3 text-sm font-semibold text-foreground">
                <dt>Break-Even Raw Order CPA</dt>
                <dd className="font-mono">
                  {formatBdt(result.breakEvenRawOrderCpaPoisha, { showDecimals: true })}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
