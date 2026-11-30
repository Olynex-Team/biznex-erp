'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Copy,
  Factory,
  Handshake,
  KeyRound,
  Megaphone,
  Package,
  Receipt,
  ShoppingCart,
  Sliders,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { BusinessFeatureFlags, formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface BusinessDetail {
  id: string;
  name: string;
  slug: string;
  invoicePrefix: string;
  templateKey: string;
  phone?: string | null;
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

export function BusinessWorkspaceClient({ businessId }: { businessId: string }) {
  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [overview, setOverview] = useState<BusinessOverview | null>(null);
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [provider, setProvider] = useState('STEADFAST');
  const [credLabel, setCredLabel] = useState('Primary Account');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [newConnDomain, setNewConnDomain] = useState('');
  const [newConnPlatform, setNewConnPlatform] = useState<'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY'>('CUSTOM');
  const [newConnWebhook, setNewConnWebhook] = useState('');
  const [freshConnKey, setFreshConnKey] = useState<{
    apiKeyOnce: string;
    webhookSecretOnce: string;
    platform?: string;
  } | null>(null);

  async function load() {
    try {
      const [detail, ov, tb] = await Promise.all([
        apiRequest<BusinessDetail>(`/businesses/${businessId}`),
        apiRequest<BusinessOverview>(`/businesses/${businessId}/overview`).catch(
          () => null,
        ),
        apiRequest<TrialBalance>(`/businesses/${businessId}/ledger/trial-balance`).catch(
          () => null,
        ),
      ]);
      setBiz(detail);
      setOverview(ov);
      setTrial(tb);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load business');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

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

  async function saveCourierCredential(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest(`/businesses/${businessId}/credentials`, {
        method: 'POST',
        body: {
          provider,
          label: credLabel,
          secrets: { apiKey: apiKeyInput, secretKey: secretKeyInput },
        },
      });
      toast.success(`${provider} credentials encrypted & saved in vault`);
      setApiKeyInput('');
      setSecretKeyInput('');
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

  return (
    <AppShell activeBusinessId={businessId}>
      {!biz ? (
        <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : (
        <div className="space-y-6">
          {/* Live Financial KPI Strip */}
          {overview && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-semibold text-slate-500">Total Revenue</p>
                <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                  {formatBdt(overview.financials.revenuePoisha)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  COGS: {formatBdt(overview.financials.cogsPoisha)} · Ad Spend:{' '}
                  {formatBdt(overview.financials.adSpendPoisha)}
                </p>
              </div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-5 shadow-xs">
                <p className="text-xs font-semibold text-teal-800">Net Profit</p>
                <p className="mt-1.5 text-2xl font-extrabold text-teal-900">
                  {formatBdt(overview.financials.netProfitPoisha)}
                </p>
                <p className="mt-1 text-xs font-medium text-teal-700">
                  {overview.financials.profitMarginPct.toFixed(2)}% net profit margin
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-semibold text-slate-500">
                  Cash, Bank & MFS
                </p>
                <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                  {formatBdt(overview.financials.cashBankMfsPoisha)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Pending COD:{' '}
                  <strong className="text-slate-700">
                    {formatBdt(overview.financials.courierReceivablePoisha)}
                  </strong>
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <p className="text-xs font-semibold text-slate-500">
                  Inventory Value & Alerts
                </p>
                <p className="mt-1.5 text-2xl font-extrabold text-slate-900">
                  {formatBdt(overview.financials.inventoryAssetPoisha)}
                </p>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
                  <span className="text-amber-700">
                    {overview.alerts.lowStockSkus} low stock
                  </span>
                  <span>·</span>
                  <span className="text-rose-700">
                    {overview.alerts.pendingReturnInspections} returns QC
                  </span>
                  <span>·</span>
                  <span className="text-rose-700">
                    {overview.alerts.overdueCodParcels} overdue COD
                  </span>
                  {(overview.alerts.expiringSoonBatches ?? 0) > 0 && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-amber-700">
                        {overview.alerts.expiringSoonBatches} expiring &lt;30d
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Alerts Banner if action needed */}
          {overview &&
            (overview.alerts.pendingReturnInspections > 0 ||
              overview.alerts.overdueCodParcels > 0 ||
              (overview.alerts.expiringSoonBatches ?? 0) > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>
                    Action Needed: {overview.alerts.pendingReturnInspections} returned parcel(s) awaiting QC ·{' '}
                    {overview.alerts.overdueCodParcels} overdue COD payout(s)
                    {(overview.alerts.expiringSoonBatches ?? 0) > 0
                      ? ` · ${overview.alerts.expiringSoonBatches} FEFO batch(es) expiring within 30 days`
                      : ''}
                    .
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {(overview.alerts.expiringSoonBatches ?? 0) > 0 && (
                    <Link
                      href={`/b/${businessId}/inventory`}
                      className="rounded-lg border border-amber-800 px-3 py-1.5 font-semibold text-amber-950 hover:bg-amber-100"
                    >
                      Check FEFO Expiry
                    </Link>
                  )}
                  <Link
                    href={`/b/${businessId}/couriers`}
                    className="rounded-lg bg-amber-900 px-3 py-1.5 font-semibold text-white hover:bg-amber-800"
                  >
                    Open Courier & COD Desk
                  </Link>
                </div>
              </div>
            )}

          {/* Quick Operations Launchpad */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { href: `/b/${businessId}/orders`, title: 'Orders & Fraud Queue', sub: `${overview?.orders.totalRawOrders ?? 0} online · ${overview?.orders.deliveredOrders ?? 0} delivered`, icon: ShoppingCart },
              { href: `/b/${businessId}/pos`, title: 'Offline Quick POS', sub: `${overview?.orders.offlinePosSales ?? 0} showroom sales`, icon: Store, show: biz.featureFlags.offlinePos },
              { href: `/b/${businessId}/catalog`, title: 'Catalog & Bundles', sub: 'Products, SKUs & Combos', icon: Boxes },
              { href: `/b/${businessId}/inventory`, title: 'Stock Ledger & FEFO', sub: 'Batches, FIFO/FEFO & Expiry', icon: Package },
              { href: `/b/${businessId}/procurement`, title: 'Procurement & GRN', sub: `${overview?.operations?.openPurchaseOrders ?? 0} open POs · Landed Cost`, icon: ClipboardList },
              { href: `/b/${businessId}/production`, title: 'Production & BOM', sub: `${overview?.operations?.activeProductionOrders ?? 0} active factory runs`, icon: Factory, show: biz.featureFlags.manufacturing },
              { href: `/b/${businessId}/mto`, title: 'Custom MTO Jobs', sub: `${overview?.operations?.openMtoJobs ?? 0} open shop-floor tickets`, icon: Wrench, show: biz.featureFlags.mtoJobs },
              { href: `/b/${businessId}/workforce`, title: 'Workforce & Payroll', sub: `${overview?.operations?.activeEmployees ?? 0} staff · KPIs & Wages`, icon: UserCheck },
              { href: `/b/${businessId}/couriers`, title: 'Couriers, QC & COD', sub: 'Steadfast, Pathao, RedX', icon: Truck, show: biz.featureFlags.courierCod },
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

          {/* Module Feature Toggles */}
          <section id="settings" className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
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
                    className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition ${
                      biz.featureFlags[key]
                        ? 'border-teal-500 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <span>{key}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                        biz.featureFlags[key]
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {biz.featureFlags[key] ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ),
              )}
            </div>
          </section>

          {/* Integrations & Credential Vault */}
          <section id="integrations" className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={saveCourierCredential}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <div className="mb-3 flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-teal-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Encrypted Courier & BDCourier Vault (AES-256-GCM)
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
                  placeholder="API Key / Client ID / Token"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  value={secretKeyInput}
                  onChange={(e) => setSecretKeyInput(e.target.value)}
                  placeholder="Secret Key / Client Secret (encrypted at rest)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Encrypt & Save Credentials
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
                  {(freshConnKey.platform === 'WOOCOMMERCE' ||
                    freshConnKey.platform === 'SHOPIFY') && (
                    <div className="border-t border-amber-200 pt-1.5 text-[10px] text-amber-900">
                      Paste in {freshConnKey.platform} Webhooks:{' '}
                      <code>
                        /api/v1/connect/{freshConnKey.platform.toLowerCase()}/orders?apiKey=
                        {freshConnKey.apiKeyOnce}
                      </code>
                    </div>
                  )}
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
                      {wc.apiKeyPrefix}...
                    </span>
                  </li>
                ))}
              </ul>
            </form>
          </section>

          {/* Chart of Accounts & Live Trial Balance */}
          {trial && (
            <section id="ledger" className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-teal-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Auto Double-Entry Chart of Accounts (Integer Poisha)
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 font-mono text-xs font-bold text-teal-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Dr: {formatBdt(trial.totalDebitPoisha)} · Cr:{' '}
                  {formatBdt(trial.totalCreditPoisha)}
                </span>
              </div>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-white text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Code</th>
                      <th className="py-2 pr-3 font-semibold">Account Name</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 text-right font-semibold">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trial.accounts.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 pr-3 font-mono font-semibold text-slate-700">
                          {a.code}
                        </td>
                        <td className="py-2 pr-3 text-slate-900">{a.name}</td>
                        <td className="py-2 pr-3">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {a.type}
                          </span>
                        </td>
                        <td className="py-2 text-right font-mono font-semibold text-slate-900">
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
