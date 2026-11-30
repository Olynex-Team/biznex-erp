'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Sliders, BookOpen, Copy } from 'lucide-react';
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
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [provider, setProvider] = useState('STEADFAST');
  const [credLabel, setCredLabel] = useState('Primary Account');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [newConnDomain, setNewConnDomain] = useState('');
  const [freshConnKey, setFreshConnKey] = useState<{
    apiKeyOnce: string;
    webhookSecretOnce: string;
  } | null>(null);

  async function load() {
    try {
      const [detail, tb] = await Promise.all([
        apiRequest<BusinessDetail>(`/businesses/${businessId}`),
        apiRequest<TrialBalance>(`/businesses/${businessId}/ledger/trial-balance`).catch(
          () => null,
        ),
      ]);
      setBiz(detail);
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
        body: { name: `${biz?.name || 'Store'} Website`, domain: newConnDomain },
      });
      setFreshConnKey(res);
      setNewConnDomain('');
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
          {/* Header Stats */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs text-slate-500">Template & Prefix</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {biz.invoicePrefix} · {biz.templateKey.replace(/_/g, ' ')}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {biz.buildingInfo || biz.address || 'Own isolated business location'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs text-slate-500">Double-Entry Ledger</p>
              <p className="mt-1 flex items-center gap-1.5 text-base font-bold text-teal-700">
                <CheckCircle2 className="h-4 w-4" />
                {trial?.isBalanced ?? true ? 'Balanced (Dr = Cr)' : 'Attention'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {biz._count.accounts} accounts · {biz._count.journalEntries} posted entries
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs text-slate-500">Connected Websites & Couriers</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {biz.websiteConnectors.length} sites · {biz.integrationCredentials.length} vaults
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {biz.warehouses.length} warehouse(s) active
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs text-slate-500">Assigned Staff & Fraud Guard</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {biz._count.memberships} staff · {biz._count.fraudBlacklistEntries} blocked
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Protected by business + Mother blacklist
              </p>
            </div>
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
                  Encrypted Courier & API Vault (AES-256-GCM)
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
                  placeholder="API Key / Client ID"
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
                Website Connector API Keys (`@biznex/connector-sdk`)
              </h2>
              <div className="flex gap-2">
                <input
                  required
                  value={newConnDomain}
                  onChange={(e) => setNewConnDomain(e.target.value)}
                  placeholder="https://yourstore.com"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  Generate Key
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
                <span className="rounded-full bg-teal-50 px-3 py-1 font-mono text-xs font-bold text-teal-800">
                  Total Dr: {formatBdt(trial.totalDebitPoisha)} · Total Cr:{' '}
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
