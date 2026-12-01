'use client';

import React, { useEffect, useState } from 'react';
import {
  Ban,
  Copy,
  Download,
  Phone,
  Search,
  ShieldOff,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  EmptyState,
  Input,
  KpiCard,
  PageHeader,
  StatusBadge,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface MotherCustomerRow {
  normalizedPhone: string;
  latestName: string;
  latestAddress: string;
  latestDistrict: string | null;
  lastOrderAt: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  lifetimeSpendPoisha: string;
  localDeliveryRatePct: number | null;
  bdSuccessRatePct: number | null;
  bdTotalParcels: number;
  brands: Array<{ id: string; name: string; invoicePrefix: string }>;
  isBlacklisted: boolean;
  blacklistEntryId: string | null;
  riskTier: 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED' | 'NEW';
}

interface MotherCustomersResponse {
  items: MotherCustomerRow[];
  total: number;
  page: number;
  limit: number;
  businesses: Array<{ id: string; name: string; invoicePrefix: string }>;
  summary: {
    totalCustomers: number;
    repeatBuyersCount: number;
    highValueCount: number;
    blockedCount: number;
    crossBrandCount: number;
  };
}

export function MotherCustomersClient() {
  const [data, setData] = useState<MotherCustomersResponse | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [businessFilter, setBusinessFilter] = useState('ALL');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [segment, setSegment] = useState('ALL');

  async function load(targetPage = page) {
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        businessId: businessFilter,
        risk: riskFilter,
        segment,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest<MotherCustomersResponse>(
        `/mother/customers?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load portfolio CRM');
    }
  }

  useEffect(() => {
    load(page);
  }, [page, businessFilter, riskFilter, segment]);

  async function toggleGlobalBlock(c: MotherCustomerRow) {
    try {
      if (c.isBlacklisted && c.blacklistEntryId) {
        await apiRequest(`/fraud/${c.blacklistEntryId}`, { method: 'DELETE' });
        toast.success(`Removed ${c.normalizedPhone} from blacklist`);
      } else {
        await apiRequest('/fraud', {
          method: 'POST',
          body: {
            phone: c.normalizedPhone,
            customerName: c.latestName,
            severity: 'BLOCKED',
            reason: 'Global Mother CRM Fraud Block across all brands',
          },
        });
        toast.success(`Globally blocked ${c.normalizedPhone}`);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    }
  }

  const items = data?.items || [];
  const summary = data?.summary;
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / 25));

  return (
    <AppShell>
      <div className="space-y-4">
        <PageHeader
          title="All-Businesses Customer CRM"
          subtitle="Unified buyer directory, cross-brand shoppers, Meta Audience export & global fraud control"
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                exportToCsv(
                  'mother-customers-meta.csv',
                  ['phone', 'fn', 'ct', 'country', 'brands', 'orders', 'ltv_bdt', 'risk'],
                  items.map((c) => [
                    `88${c.normalizedPhone}`,
                    c.latestName,
                    c.latestDistrict || '',
                    'BD',
                    c.brands.map((b) => b.invoicePrefix).join('|'),
                    c.totalOrders,
                    poishaToBdt(c.lifetimeSpendPoisha),
                    c.riskTier,
                  ]),
                )
              }
            >
              <Download className="h-4 w-4" /> Export Portfolio CSV
            </Button>
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard label="Portfolio Customers" value={summary?.totalCustomers ?? 0} icon={Users} />
          <KpiCard label="Repeat Buyers (2+)" value={summary?.repeatBuyersCount ?? 0} tone="teal" />
          <KpiCard label="High Value (৳5k+)" value={summary?.highValueCount ?? 0} tone="indigo" />
          <KpiCard label="Multi-Brand Buyers" value={summary?.crossBrandCount ?? 0} />
          <KpiCard
            label="Risk / Blocked"
            value={summary?.blockedCount ?? 0}
            tone={(summary?.blockedCount ?? 0) > 0 ? 'rose' : 'default'}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setPage(1);
                  load(1);
                }
              }}
              placeholder="Search name, phone, district..."
              className="pl-9"
            />
          </div>
          <AppSelect
            value={businessFilter}
            onValueChange={(v) => {
              setPage(1);
              setBusinessFilter(v);
            }}
            options={[
              { value: 'ALL', label: 'All Brands' },
              ...(data?.businesses || []).map((b) => ({
                value: b.id,
                label: `${b.invoicePrefix} · ${b.name}`,
              })),
            ]}
            triggerClassName="w-48"
          />
          <AppSelect
            value={segment}
            onValueChange={(v) => {
              setPage(1);
              setSegment(v);
            }}
            options={[
              { value: 'ALL', label: 'All Segments' },
              { value: 'REPEAT_BUYERS', label: 'Repeat Buyers (2+)' },
              { value: 'HIGH_VALUE', label: 'High Value (৳5k+)' },
              { value: 'CROSS_BRAND', label: 'Multi-Brand Buyers' },
              { value: 'HIGH_RTO', label: 'High RTO / Risk' },
              { value: 'INACTIVE_60D', label: 'Inactive 60+ Days' },
            ]}
            triggerClassName="w-48"
          />
          <AppSelect
            value={riskFilter}
            onValueChange={(v) => {
              setPage(1);
              setRiskFilter(v);
            }}
            options={[
              { value: 'ALL', label: 'All Risk Tiers' },
              { value: 'SAFE', label: 'SAFE' },
              { value: 'NEW', label: 'NEW' },
              { value: 'WARNING', label: 'WARNING' },
              { value: 'RISK', label: 'RISK' },
              { value: 'BLOCKED', label: 'BLOCKED' },
            ]}
            triggerClassName="w-40"
          />
          <Button
            type="button"
            onClick={() => {
              setPage(1);
              load(1);
            }}
          >
            Filter
          </Button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer &amp; Phone</th>
                <th className="px-3.5 py-3 font-semibold">Brands</th>
                <th className="px-3.5 py-3 text-right font-semibold">Orders (OK/RTO)</th>
                <th className="px-3.5 py-3 font-semibold">BDCourier</th>
                <th className="px-3.5 py-3 text-right font-semibold">Lifetime Spend</th>
                <th className="px-3.5 py-3 font-semibold">Risk</th>
                <th className="px-4 py-3 text-right font-semibold">Global Guard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <EmptyState
                      icon={Users}
                      title="No portfolio customers found"
                      description="Customer insights aggregate automatically across every business workspace."
                    />
                  </td>
                </tr>
              ) : (
                items.map((c) => (
                  <tr key={c.normalizedPhone} className="hover:bg-muted/40">
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-foreground">{c.latestName}</p>
                      <div className="mt-0.5 flex items-center gap-1">
                        <span className="font-mono">{c.normalizedPhone}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => {
                            navigator.clipboard.writeText(c.normalizedPhone);
                            toast.success('Copied phone');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button asChild variant="ghost" size="icon-sm">
                          <a href={`tel:${c.normalizedPhone}`}>
                            <Phone className="h-3.5 w-3.5 text-blue-600" />
                          </a>
                        </Button>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {c.latestDistrict || '—'}
                      </p>
                    </td>
                    <td className="px-3.5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {c.brands.map((b) => (
                          <Badge key={b.id} variant="secondary" className="font-mono">
                            {b.invoicePrefix}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 text-right font-mono">
                      <strong>{c.totalOrders}</strong> ({c.deliveredCount} /{' '}
                      <span className="text-rose-600">{c.returnedCount}</span>)
                    </td>
                    <td className="px-3.5 py-3.5 font-mono">
                      {c.bdSuccessRatePct != null
                        ? `${c.bdSuccessRatePct}% (${c.bdTotalParcels})`
                        : '—'}
                    </td>
                    <td className="px-3.5 py-3.5 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                      {formatBdt(c.lifetimeSpendPoisha)}
                    </td>
                    <td className="px-3.5 py-3.5">
                      <StatusBadge status={c.riskTier} />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        type="button"
                        variant={c.isBlacklisted ? 'outline' : 'destructive'}
                        size="sm"
                        onClick={() => toggleGlobalBlock(c)}
                      >
                        {c.isBlacklisted ? (
                          <>
                            <ShieldOff className="h-4 w-4" /> Unblock
                          </>
                        ) : (
                          <>
                            <Ban className="h-4 w-4" /> Global Block
                          </>
                        )}
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
            <span>
              Page <strong className="text-foreground">{page}</strong> of{' '}
              <strong className="text-foreground">{totalPages}</strong> ({data?.total ?? 0}{' '}
              customers)
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Prev
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
