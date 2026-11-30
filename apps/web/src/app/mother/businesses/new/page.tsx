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
import { Button, Input, Label, PageHeader, Switch } from '@/components/ui';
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
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 font-mono text-sm">
                  <span className="truncate">
                    API Key: {created.initialConnector.apiKeyOnce}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      copyText(created.initialConnector!.apiKeyOnce, 'API Key')
                    }
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 font-mono text-sm">
                  <span className="truncate">
                    Webhook Secret: {created.initialConnector.webhookSecretOnce}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      copyText(
                        created.initialConnector!.webhookSecretOnce,
                        'Webhook Secret',
                      )
                    }
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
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
          <PageHeader
            title="Launch Fresh Business Workspace"
            subtitle="Provision an isolated brand ledger, default warehouse, CoA accounts, and optional storefront API key."
            badge="Zero-Mix Isolation"
          />
          {/* Step 1: Choose Template */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <h2 className="text-base font-bold text-foreground">
              1. Choose Business Template
            </h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Templates pre-select the right ERP modules for this business. You can toggle any module ON/OFF anytime later.
            </p>
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {templates.map((tpl) => {
                const selected = tpl.key === templateKey;
                return (
                  <Button
                    key={tpl.key}
                    type="button"
                    variant="outline"
                    onClick={() => selectTemplate(tpl.key)}
                    className={`h-auto flex-col items-start justify-start whitespace-normal rounded-xl p-4 text-left ${
                      selected
                        ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600 dark:bg-teal-950/35'
                        : 'border-border hover:border-teal-500/50'
                    }`}
                  >
                    <p className="text-sm font-bold text-foreground">{tpl.label}</p>
                    <p className="mt-1 text-sm font-normal text-muted-foreground">{tpl.tagline}</p>
                    <p className="mt-2 text-xs font-normal text-muted-foreground/80">
                      e.g., {tpl.exampleUseCases}
                    </p>
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Business Profile Details */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <h2 className="mb-4 text-base font-bold text-foreground">
              2. Business Identity &amp; Location
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Business Name *</Label>
                <Input
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g., Khamari Agro"
                />
              </div>
              <div className="space-y-1.5">
                <Label>URL Slug *</Label>
                <Input
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  placeholder="khamari-agro"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Invoice / Order Prefix (2–6 chars) *</Label>
                <Input
                  required
                  maxLength={6}
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                  placeholder="KHM"
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Support / Office Phone</Label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Building / Branch Location</Label>
                <Input
                  value={buildingInfo}
                  onChange={(e) => setBuildingInfo(e.target.value)}
                  placeholder="e.g., Sherpur Road Warehouse, Bogura"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Primary Website Domain (optional — auto-generates API key)</Label>
                <Input
                  value={websiteDomain}
                  onChange={(e) => setWebsiteDomain(e.target.value)}
                  placeholder="https://example.com"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Full Address (Printed on Invoices &amp; Courier Labels)</Label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Full office / factory / showroom address (Bangla or English)"
                />
              </div>
            </div>
          </div>

          {/* Step 3: Customize Module Toggles */}
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <h2 className="mb-1 text-base font-bold text-foreground">
              3. Fine-Tune Enabled Modules
            </h2>
            <p className="mb-4 text-sm text-muted-foreground">
              Pre-configured from your selected template. Toggle any capability ON/OFF.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {FLAG_LABELS.map((item) => (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3.5"
                >
                  <div>
                    <p className="text-sm font-bold text-foreground">{item.label}</p>
                    <p className="text-sm text-muted-foreground">{item.desc}</p>
                  </div>
                  <Switch
                    checked={flags[item.key]}
                    onCheckedChange={(checked) =>
                      setFlags((prev) => ({
                        ...prev,
                        [item.key]: checked,
                      }))
                    }
                    aria-label={item.label}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <Button asChild variant="outline" size="lg">
              <Link href="/mother">Cancel</Link>
            </Button>
            <Button type="submit" variant="brand" size="lg" disabled={submitting}>
              {submitting ? 'Provisioning Workspace...' : 'Create Fresh Business Workspace'}
            </Button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
