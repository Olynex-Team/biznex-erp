'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Laptop,
  ShieldCheck,
  Smartphone,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  Input,
  PageHeader,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
} from '@/components/ui';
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

interface SecurityWebhookOverview {
  rls: {
    totalTenantTables: number;
    rlsEnabledTables: number;
    policyProtectedTables: number;
    coveragePct: number;
    unprotectedTables: string[];
  };
  gateways: Array<{
    provider: string;
    webhookPath: string;
    signatureHeader: string;
    configured: boolean;
  }>;
  webhookEvents: Array<{
    id: string;
    provider: string;
    invoiceNumber?: string | null;
    gatewayTrxId?: string | null;
    eventType: string;
    signatureValid: boolean;
    processingStatus: string;
    summaryMessage?: string | null;
    createdAt: string;
  }>;
}

export default function MotherBillingPage() {
  const [data, setData] = useState<SubscriptionResponse | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionRow[]>([]);
  const [securityInfo, setSecurityInfo] = useState<SecurityWebhookOverview | null>(null);
  const [provider, setProvider] = useState<'BKASH' | 'SSLCOMMERZ' | 'STRIPE' | 'MANUAL_BANK'>('BKASH');
  const [confirmInvoiceId, setConfirmInvoiceId] = useState<string | null>(null);
  const [trxId, setTrxId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [sub, sess, sec] = await Promise.all([
        apiRequest<SubscriptionResponse>('/saas/subscription'),
        apiRequest<ActiveSessionRow[]>('/auth/sessions'),
        apiRequest<SecurityWebhookOverview>('/saas/security/overview').catch(() => null),
      ]);
      setData(sub);
      setSessions(sess);
      setSecurityInfo(sec);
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

  async function handleSimulateWebhook(invoiceId: string) {
    setSubmitting(true);
    try {
      await apiRequest(`/saas/invoices/${invoiceId}/simulate-webhook`, {
        method: 'POST',
      });
      toast.success('Sandbox webhook settled invoice & upgraded subscription automatically!');
      setConfirmInvoiceId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Webhook simulation failed');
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
          <PageHeader
            title="SaaS Plan, Quotas & Active Device Sessions"
            subtitle="Manage tenant subscription limits, BD payment gateways (bKash, SSLCommerz, Stripe), and remote device revocation."
            badge={`${data.subscription.status} · ${data.subscription.planCode}`}
          />
          {/* Current Subscription & Quotas */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div>
                <Badge variant="outline" className="font-mono text-teal-700 dark:text-teal-300">
                  {data.subscription.status} · {data.subscription.planCode}
                </Badge>
                <h2 className="mt-1.5 text-lg font-extrabold text-foreground">
                  {data.planMeta.name}
                </h2>
                <p className="text-sm text-muted-foreground">{data.planMeta.tagline}</p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Monthly Plan Rate</p>
                <p className="font-mono text-2xl font-extrabold text-foreground">
                  {BigInt(data.subscription.monthlyPricePoisha) === 0n
                    ? 'Internal Unlimited'
                    : `${formatBdt(data.subscription.monthlyPricePoisha)}/mo`}
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
              {(
                [
                  ['Active Businesses', data.quotas.businesses],
                  ['Monthly Orders (This Month)', data.quotas.monthlyOrders],
                  ['Active Staff Accounts', data.quotas.staffUsers],
                ] as Array<[string, QuotaMetric]>
              ).map(([label, q]) => (
                <div key={label} className="rounded-lg border border-border bg-muted/40 p-3.5">
                  <div className="flex justify-between font-bold text-foreground">
                    <span>{label}</span>
                    <span className="font-mono">
                      {q.used} / {q.isUnlimited ? '∞' : q.limit}
                    </span>
                  </div>
                  <Progress
                    value={q.isUnlimited ? 12 : Math.min(100, q.utilizationPct)}
                    indicatorClassName={q.exceeded ? 'bg-rose-600' : undefined}
                    className="mt-2 h-2"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Upgrade / Switch Plan Catalog */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Commercial SaaS Plans &amp; Payment Gateways
                </h3>
                <p className="text-sm text-muted-foreground">
                  Supports bKash Merchant, SSLCommerz (Cards/MFS), Stripe, and Direct Bank Transfer.
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <CreditCard className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <Select
                  value={provider}
                  onValueChange={(v) =>
                    setProvider(v as 'BKASH' | 'SSLCOMMERZ' | 'STRIPE' | 'MANUAL_BANK')
                  }
                >
                  <SelectTrigger className="w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BKASH">bKash Merchant</SelectItem>
                    <SelectItem value="SSLCOMMERZ">SSLCommerz (BD Cards/MFS)</SelectItem>
                    <SelectItem value="STRIPE">Stripe (International)</SelectItem>
                    <SelectItem value="MANUAL_BANK">Manual Bank / NPSB</SelectItem>
                  </SelectContent>
                </Select>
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
                      <h4 className="text-base font-extrabold text-foreground">{p.name}</h4>
                      <p className="mt-1 font-mono text-xl font-extrabold text-teal-700 dark:text-teal-400">
                        ৳{p.monthlyPriceBdt.toLocaleString()}/mo
                      </p>
                      <p className="mt-1.5 text-sm text-muted-foreground">{p.tagline}</p>
                      <ul className="mt-3 space-y-1.5 text-sm text-foreground/85">
                        <li>• Businesses: {p.maxBusinesses < 0 ? 'Unlimited' : p.maxBusinesses}</li>
                        <li>• Orders/mo: {p.maxMonthlyOrders < 0 ? 'Unlimited' : p.maxMonthlyOrders.toLocaleString()}</li>
                        <li>• Staff: {p.maxStaffUsers < 0 ? 'Unlimited' : p.maxStaffUsers}</li>
                        <li>• Manufacturing BOM/MTO: {p.allowManufacturing ? 'Included' : 'Upgrade'}</li>
                      </ul>
                    </div>
                    <Button
                      type="button"
                      variant={isCurrent ? 'brand' : 'default'}
                      size="sm"
                      disabled={submitting}
                      onClick={() => handleCheckout(p.code)}
                      className="mt-4 w-full"
                    >
                      {isCurrent ? `Renew via ${provider}` : `Select via ${provider}`}
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pending Invoice TrxID Confirmation */}
          {confirmInvoiceId && (
            <form
              onSubmit={handleConfirmInvoice}
              className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-teal-500 bg-teal-50/70 p-4 text-sm dark:bg-teal-950/40"
            >
              <CheckCircle2 className="h-5 w-5 text-teal-700 dark:text-teal-400" />
              <span className="font-bold text-foreground">Confirm Gateway Payment TrxID:</span>
              <Input
                required
                value={trxId}
                onChange={(e) => setTrxId(e.target.value)}
                placeholder="e.g. BKS84920194 / SSL-9921"
                className="w-64 font-mono"
              />
              <Button type="submit" variant="brand" size="sm" disabled={submitting}>
                Verify &amp; Activate Plan
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmInvoiceId(null)}
              >
                Close
              </Button>
            </form>
          )}

          {/* Billing Invoices & Active Web/Android Device Sessions */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-7">
              <h3 className="mb-3 text-base font-bold text-foreground">SaaS Billing Invoices</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-3">Invoice #</th>
                      <th className="py-2.5 pr-3">Plan / Gateway</th>
                      <th className="py-2.5 pr-3 text-right">Amount</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {data.invoices.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-muted-foreground">
                          No subscription invoices yet.
                        </td>
                      </tr>
                    ) : (
                      data.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-2.5 pr-3 font-mono font-bold text-foreground">
                            {inv.invoiceNumber}
                          </td>
                          <td className="py-2.5 pr-3 text-muted-foreground">
                            {inv.planCode} · {inv.provider}
                            {inv.gatewayTrxId ? ` (${inv.gatewayTrxId})` : ''}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold">
                            {formatBdt(inv.amountPoisha)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <StatusBadge status={inv.status} />
                          </td>
                          <td className="py-2.5 text-right">
                            {inv.status === 'PENDING' && (
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={submitting}
                                  onClick={() => handleSimulateWebhook(inv.id)}
                                  title="Test automated webhook activation"
                                >
                                  <Zap className="h-3.5 w-3.5" /> Test Webhook
                                </Button>
                                <Button
                                  type="button"
                                  variant="brand"
                                  size="xs"
                                  onClick={() => setConfirmInvoiceId(inv.id)}
                                >
                                  Enter TrxID
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-5">
              <h3 className="mb-3 text-base font-bold text-foreground">
                Active Web &amp; Android APK Device Sessions ({sessions.length})
              </h3>
              <div className="space-y-2.5 text-sm">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {s.deviceType === 'WEB' ? (
                        <Laptop className="h-4 w-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <Smartphone className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-foreground">
                          {s.deviceType} · {s.deviceName || 'Authenticated Client'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          IP: {s.ipAddress || 'local'} · {new Date(s.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleRevokeSession(s.id)}
                      className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40"
                      title="Revoke device session"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Phase P4: PostgreSQL Row-Level Security (RLS) & Automated Billing Webhooks */}
          {securityInfo && (
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <h3 className="text-base font-bold text-foreground">
                      PostgreSQL Row-Level Security (RLS)
                    </h3>
                  </div>
                  <Badge
                    variant={
                      securityInfo.rls.coveragePct >= 100 ? 'default' : 'secondary'
                    }
                    className="font-mono"
                  >
                    {securityInfo.rls.coveragePct}% Protected
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Database-level multi-tenant isolation enforced via{' '}
                  <code>biznex_tenant_isolation</code> policy using transaction-local{' '}
                  <code>app.current_organization_id</code> (PgBouncer safe).
                </p>
                <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg border border-border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Tenant Tables</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-foreground">
                      {securityInfo.rls.totalTenantTables}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">RLS Enabled</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                      {securityInfo.rls.rlsEnabledTables}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">Policy Active</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                      {securityInfo.rls.policyProtectedTables}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-7">
                <div className="mb-3 flex items-center gap-2">
                  <Webhook className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-base font-bold text-foreground">
                    Automated Payment Gateway Webhooks (bKash / SSLCommerz / Stripe)
                  </h3>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {securityInfo.gateways.map((gw) => (
                    <div
                      key={gw.provider}
                      className="rounded-lg border border-border bg-muted/30 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-foreground">{gw.provider}</span>
                        <Badge variant={gw.configured ? 'default' : 'outline'}>
                          {gw.configured ? 'LIVE SECRET' : 'SANDBOX'}
                        </Badge>
                      </div>
                      <p className="mt-1.5 break-all font-mono text-[11px] text-foreground">
                        POST {gw.webhookPath}
                      </p>
                      <p className="mt-1 text-muted-foreground">{gw.signatureHeader}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-2">Time</th>
                        <th className="py-2 pr-2">Gateway</th>
                        <th className="py-2 pr-2">Invoice / TrxID</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {securityInfo.webhookEvents.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-4 text-center text-muted-foreground">
                            No billing webhook events logged yet. Create a checkout invoice and
                            click &ldquo;Test Webhook&rdquo; to verify end-to-end activation.
                          </td>
                        </tr>
                      ) : (
                        securityInfo.webhookEvents.map((ev) => (
                          <tr key={ev.id}>
                            <td className="whitespace-nowrap py-2 pr-2 font-mono text-muted-foreground">
                              {new Date(ev.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2 pr-2 font-bold">{ev.provider}</td>
                            <td className="py-2 pr-2 font-mono">
                              {ev.invoiceNumber || '—'}
                              {ev.gatewayTrxId ? ` (${ev.gatewayTrxId})` : ''}
                            </td>
                            <td className="py-2 pr-2">
                              <Badge
                                variant={
                                  ev.processingStatus === 'PROCESSED'
                                    ? 'default'
                                    : ev.processingStatus === 'REJECTED'
                                      ? 'destructive'
                                      : 'secondary'
                                }
                              >
                                {ev.processingStatus}
                              </Badge>
                            </td>
                            <td className="py-2 text-foreground">
                              {ev.summaryMessage || ev.eventType}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
