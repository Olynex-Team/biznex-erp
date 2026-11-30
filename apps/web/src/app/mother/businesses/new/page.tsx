'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ArrowRight } from 'lucide-react';
import { toast } from 'sonner';
import {
  BUSINESS_TEMPLATES,
  BusinessFeatureFlags,
  BusinessTemplateKey,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiRequest } from '@/lib/api';

interface CreatedBusinessResponse {
  business: { id: string; name: string; slug: string; invoicePrefix: string };
  seededAccountsCount: number;
  initialConnector: {
    id: string;
    domain: string;
    apiKeyOnce: string;
    webhookSecretOnce: string;
    notice: string;
  } | null;
}

const FLAG_LABELS: Array<{ key: keyof BusinessFeatureFlags; label: string; desc: string }> = [
  { key: 'manufacturing', label: 'Factory Manufacturing & BOM', desc: 'Raw material consumption, batch work orders & piece-rate labour' },
  { key: 'fefoExpiry', label: 'Perishable FEFO Expiry Lots', desc: 'Track batch expiry dates and ship earliest-expiring stock first' },
  { key: 'mtoJobs', label: 'Custom Make-to-Order Jobs', desc: 'Per-order custom fabrication specs & artwork job tickets' },
  { key: 'courierCod', label: 'BD Couriers & COD Reconciliation', desc: 'Steadfast, Pathao, RedX dispatch, fraud check & COD settlement' },
  { key: 'offlinePos', label: 'Offline Quick POS & Counter Sales', desc: 'Walk-in showroom / direct manual sales with split payments' },
  { key: 'b2bDealers', label: 'Wholesale & B2B Dealer Ledgers', desc: 'Dealer pricing tiers, credit limits & delivery challans' },
  { key: 'landedCost', label: 'Import Landed Costing (FX/Freight)', desc: 'Allocate CNY/USD FX rate, freight & customs onto SKU batch cost' },
  { key: 'autoDeductOnCourierBooking', label: 'Lean Mode: Auto-Deduct on Booking', desc: 'Skip separate warehouse dispatch scan and deduct stock on booking' },
];

export default function NewBusinessPage() {
  const templates = Object.values(BUSINESS_TEMPLATES);
  const [templateKey, setTemplateKey] =
    useState<BusinessTemplateKey>('ECOMMERCE_D2C');
  const [flags, setFlags] = useState<BusinessFeatureFlags>(
    BUSINESS_TEMPLATES.ECOMMERCE_D2C.defaultFlags,
  );
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [buildingInfo, setBuildingInfo] = useState('');
  const [websiteDomain, setWebsiteDomain] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<CreatedBusinessResponse | null>(null);

  function handleNameChange(value: string) {
    setName(value);
    const autoSlug = value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    setSlug(autoSlug);
    const autoPrefix = value
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 3);
    if (autoPrefix.length >= 2) setInvoicePrefix(autoPrefix);
  }

  function selectTemplate(key: BusinessTemplateKey) {
    setTemplateKey(key);
    setFlags({ ...BUSINESS_TEMPLATES[key].defaultFlags });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<CreatedBusinessResponse>('/businesses', {
        method: 'POST',
        body: {
          name,
          slug,
          invoicePrefix,
          templateKey,
          phone: phone || undefined,
          address: address || undefined,
          buildingInfo: buildingInfo || undefined,
          websiteDomain: websiteDomain || undefined,
          featureFlags: flags,
        },
      });
      setCreated(res);
      toast.success(`Business "${res.business.name}" provisioned cleanly!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create business');
    } finally {
      setSubmitting(false);
    }
  }

  function copyText(val: string, label: string) {
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied to clipboard`);
  }

  return (
    <AppShell>
      {created ? (
        <div className="mx-auto max-w-2xl rounded-2xl border border-teal-200 bg-white p-8 shadow-xs">
          <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-teal-100 text-teal-700">
            <Check className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            {created.business.name} is Live!
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Provisioned isolated workspace, default warehouse, and{' '}
            <strong>{created.seededAccountsCount} Bangladesh SME Chart of Accounts</strong>.
          </p>

          {created.initialConnector && (
            <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-900">
                Website Connector Credentials (Shown Once)
              </p>
              <p className="mt-1 text-xs text-amber-800">
                {created.initialConnector.notice}
              </p>

              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 font-mono text-xs">
                  <span className="truncate">
                    API Key: {created.initialConnector.apiKeyOnce}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(created.initialConnector!.apiKeyOnce, 'API Key')
                    }
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 font-mono text-xs">
                  <span className="truncate">
                    Webhook Secret: {created.initialConnector.webhookSecretOnce}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        created.initialConnector!.webhookSecretOnce,
                        'Webhook Secret',
                      )
                    }
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href={`/b/${created.business.id}`}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Open {created.business.name} Workspace
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/mother"
              className="inline-flex items-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Return to Mother Dashboard
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mx-auto max-w-4xl space-y-6">
          {/* Step 1: Choose Template */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-bold text-slate-900">
              1. Choose Business Template
            </h2>
            <p className="mb-4 text-xs text-slate-500">
              Templates pre-select the right ERP modules for this business. You can toggle any module ON/OFF anytime later.
            </p>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {templates.map((tpl) => {
                const selected = tpl.key === templateKey;
                return (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => selectTemplate(tpl.key)}
                    className={`rounded-xl border p-4 text-left transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900">{tpl.label}</p>
                    <p className="mt-1 text-xs text-slate-600">{tpl.tagline}</p>
                    <p className="mt-2 text-[11px] text-slate-400">
                      e.g., {tpl.exampleUseCases}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Business Profile Details */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="mb-4 text-base font-bold text-slate-900">
              2. Business Identity & Location
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Business Name *
                </span>
                <input
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g., Khamari Agro"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  URL Slug *
                </span>
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  placeholder="khamari-agro"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Invoice / Order Prefix (2–6 chars) *
                </span>
                <input
                  required
                  maxLength={6}
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  placeholder="KHM"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Support / Office Phone
                </span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Building / Branch Location
                </span>
                <input
                  value={buildingInfo}
                  onChange={(e) => setBuildingInfo(e.target.value)}
                  placeholder="e.g., Sherpur Road Warehouse, Bogura"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Primary Website Domain (optional — auto-generates API key)
                </span>
                <input
                  value={websiteDomain}
                  onChange={(e) => setWebsiteDomain(e.target.value)}
                  placeholder="https://example.com"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Full Address (Printed on Invoices & Courier Labels)
                </span>
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Full office / factory / showroom address (Bangla or English)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Step 3: Customize Module Toggles */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="mb-1 text-base font-bold text-slate-900">
              3. Fine-Tune Enabled Modules
            </h2>
            <p className="mb-4 text-xs text-slate-500">
              Pre-configured from your selected template. Toggle any capability ON/OFF.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {FLAG_LABELS.map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={flags[item.key]}
                    onChange={(e) =>
                      setFlags((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-teal-600"
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-900">{item.label}</p>
                    <p className="text-[11px] text-slate-500">{item.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <Link
              href="/mother"
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {submitting ? 'Provisioning Workspace...' : 'Create Fresh Business Workspace'}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
