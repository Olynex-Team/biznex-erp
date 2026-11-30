'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Laptop,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface QuotaMetric {
  used: number;
  limit: number;
  isUnlimited: boolean;
  exceeded: boolean;
  utilizationPct: number;
}

interface PlanOption {
  code: 'STARTER' | 'GROWTH' | 'PRO_MFG' | 'ENTERPRISE';
  name: string;
  tagline: string;
  monthlyPriceBdt: number;
  maxBusinesses: number;
  maxMonthlyOrders: number;
  maxStaffUsers: number;
  allowManufacturing: boolean;
  allowB2bDealers: boolean;
  allowLandedCost: boolean;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  planCode: string;
  amountPoisha: string;
  provider: string;
  status: string;
  gatewayTrxId?: string | null;
  note?: string | null;
  createdAt: string;
}

interface SubscriptionResponse {
  subscription: {
    id: string;
    planCode: string;
    status: string;
    monthlyPricePoisha: string;
    trialEndsAt?: string | null;
    currentPeriodEnd?: string | null;
  };
  planMeta: { name: string; tagline: string };
  quotas: {
    businesses: QuotaMetric;
    monthlyOrders: QuotaMetric;
    staffUsers: QuotaMetric;
  };
  invoices: InvoiceRow[];
  availablePlans: PlanOption[];
}

interface ActiveSessionRow {
  id: string;
  deviceType: 'WEB' | 'ANDROID' | 'IOS';
  deviceName?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  expiresAt: string;
}

export default function MotherBillingPage() {
  const [data, setData] = useState<SubscriptionResponse | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [provider, setProvider] = useState<'BKASH' | 'SSLCOMMERZ' | 'STRIPE' | 'MANUAL_BANK'>('BKASH');
  const [confirmInvoiceId, setConfirmInvoiceId] = useState<string | null>(null);
  const [trxId, setTrxId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [sub, sess] = await Promise.all([
        apiRequest<SubscriptionResponse>('/saas/subscription'),
        apiRequest<ActiveSessionRow[]>('/auth/sessions'),
      ]);
      setData(sub);
      setSessions(sess);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load billing overview');
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCheckout(planCode: PlanOption['code']) {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ invoice: InvoiceRow; paymentInstruction: string }>(
        '/saas/checkout',
        {
          method: 'POST',
          body: { planCode, provider },
        },
      );
      toast.success(res.paymentInstruction);
      setConfirmInvoiceId(res.invoice.id);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!confirmInvoiceId) return;
    setSubmitting(true);
    try {
      await apiRequest(`/saas/invoices/${confirmInvoiceId}/confirm`, {
        method: 'POST',
        body: { gatewayTrxId: trxId },
      });
      toast.success('Payment verified! Subscription plan & quotas upgraded immediately.');
      setConfirmInvoiceId(null);
      setTrxId('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Confirmation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    try {
      await apiRequest(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
      toast.success('Device session revoked remotely');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Revocation failed');
    }
  }

  return (
    <AppShell>
      {!data ? (
        <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : (
        <div className="space-y-6">
          {/* Current Subscription & Quotas */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-mono text-[10px] font-bold text-teal-800">
                  {data.subscription.status} · {data.subscription.planCode}
                </span>
                <h2 className="mt-1 text-lg font-extrabold text-slate-900">
                  {data.planMeta.name}
                </h2>
                <p className="text-xs text-slate-500">{data.planMeta.tagline}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Monthly Plan Rate</p>
                <p className="font-mono text-2xl font-extrabold text-slate-900">
                  {BigInt(data.subscription.monthlyPricePoisha) === 0n
                    ? 'Internal Unlimited'
                    : `${formatBdt(data.subscription.monthlyPricePoisha)}/mo`}
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-3 text-xs">
              {(
                [
                  ['Active Businesses', data.quotas.businesses],
                  ['Monthly Orders (This Month)', data.quotas.monthlyOrders],
                  ['Active Staff Accounts', data.quotas.staffUsers],
                ] as Array<[string, QuotaMetric]>
              ).map(([label, q]) => (
                <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                  <div className="flex justify-between font-bold text-slate-700">
                    <span>{label}</span>
                    <span className="font-mono">
                      {q.used} / {q.isUnlimited ? '∞' : q.limit}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${q.exceeded ? 'bg-rose-600' : 'bg-teal-600'}`}
                      style={{ width: q.isUnlimited ? '12%' : `${Math.min(100, q.utilizationPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Upgrade / Switch Plan Catalog */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Commercial SaaS Plans &amp; Payment Gateways
                </h3>
                <p className="text-xs text-slate-500">
                  Supports bKash Merchant, SSLCommerz (Cards/MFS), Stripe, and Direct Bank Transfer.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <CreditCard className="h-4 w-4 text-teal-600" />
                <select
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as 'BKASH' | 'SSLCOMMERZ' | 'STRIPE' | 'MANUAL_BANK')
                  }
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold"
                >
                  <option value="BKASH">bKash Merchant</option>
                  <option value="SSLCOMMERZ">SSLCommerz (BD Cards/MFS)</option>
                  <option value="STRIPE">Stripe (International)</option>
                  <option value="MANUAL_BANK">Manual Bank / NPSB</option>
                </select>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {data.availablePlans.map((p) => {
                const isCurrent = data.subscription.planCode === p.code;
                return (
                  <div
                    key={p.code}
                    className={`flex flex-col justify-between rounded-xl border p-4 ${
                      isCurrent ? 'border-teal-600 bg-teal-50/40' : 'border-slate-200'
                    }`}
                  >
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">{p.name}</h4>
                      <p className="mt-1 font-mono text-xl font-extrabold text-teal-700">
                        ৳{p.monthlyPriceBdt.toLocaleString()}/mo
                      </p>
                      <p className="mt-1.5 text-[11px] text-slate-500">{p.tagline}</p>
                      <ul className="mt-3 space-y-1 text-[11px] text-slate-700">
                        <li>• Businesses: {p.maxBusinesses < 0 ? 'Unlimited' : p.maxBusinesses}</li>
                        <li>• Orders/mo: {p.maxMonthlyOrders < 0 ? 'Unlimited' : p.maxMonthlyOrders.toLocaleString()}</li>
                        <li>• Staff: {p.maxStaffUsers < 0 ? 'Unlimited' : p.maxStaffUsers}</li>
                        <li>• Manufacturing BOM/MTO: {p.allowManufacturing ? 'Included' : 'Upgrade'}</li>
                      </ul>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleCheckout(p.code)}
                      className="mt-4 w-full rounded-lg bg-slate-900 py-2 text-xs font-bold text-white hover:bg-slate-800"
                    >
                      {isCurrent ? `Renew via ${provider}` : `Select via ${provider}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pending Invoice TrxID Confirmation */}
          {confirmInvoiceId && (
            <form
              onSubmit={handleConfirmInvoice}
              className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-teal-500 bg-teal-50 p-4 text-xs"
            >
              <CheckCircle2 className="h-4 w-4 text-teal-700" />
              <span className="font-bold text-teal-950">Confirm Gateway Payment TrxID:</span>
              <input
                required
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="e.g. BKS84920194 / SSL-9921"
                className="w-60 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono"
              />
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-teal-700 px-4 py-1.5 font-bold text-white"
              >
                Verify &amp; Activate Plan
              </button>
              <button
                type="button"
                onClick={() => setConfirmInvoiceId(null)}
                className="text-slate-500"
              >
                Close
              </button>
            </form>
          )}

          {/* Billing Invoices & Active Web/Android Device Sessions */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
              <h3 className="mb-3 text-sm font-bold text-slate-900">SaaS Billing Invoices</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Invoice #</th>
                      <th className="py-2 pr-3">Plan / Gateway</th>
                      <th className="py-2 pr-3 text-right">Amount</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.invoices.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400">
                          No subscription invoices yet.
                        </td>
                      </tr>
                    ) : (
                      data.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-2 pr-3 font-mono font-bold text-slate-900">
                            {inv.invoiceNumber}
                          </td>
                          <td className="py-2 pr-3 text-slate-600">
                            {inv.planCode} · {inv.provider}
                            {inv.gatewayTrxId ? ` (${inv.gatewayTrxId})` : ''}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono font-bold">
                            {formatBdt(inv.amountPoisha)}
                          </td>
                          <td className="py-2 pr-3">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${inv.status === 'PAID' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                              {inv.status}
                            </span>
                          </td>
                          <td className="py-2 text-right">
                            {inv.status === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => setConfirmInvoiceId(inv.id)}
                                className="rounded bg-teal-600 px-2.5 py-1 text-[11px] font-bold text-white"
                              >
                                Enter TrxID
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Active Web &amp; Android APK Device Sessions ({sessions.length})
              </h3>
              <div className="space-y-2 text-xs">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {s.deviceType === 'WEB' ? (
                        <Laptop className="h-4 w-4 shrink-0 text-slate-500" />
                      ) : (
                        <Smartphone className="h-4 w-4 shrink-0 text-teal-600" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">
                          {s.deviceType} · {s.deviceName || 'Authenticated Client'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          IP: {s.ipAddress || 'local'} · {new Date(s.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="rounded p-1.5 text-rose-600 hover:bg-rose-50"
                      title="Revoke device session"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
