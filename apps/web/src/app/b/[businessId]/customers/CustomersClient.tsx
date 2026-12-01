'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Copy,
  Download,
  MessageCircle,
  Phone,
  Search,
  ShieldCheck,
  ShieldOff,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { buildWhatsAppUrl, formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  EmptyState,
  Input,
  KpiCard,
  PageHeader,
  SlideOver,
  StatusBadge,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface CustomerCrmRow {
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
  sisterBusinessCount: number;
  isBlacklisted: boolean;
  blacklistEntryId: string | null;
  blacklistReason: string | null;
  riskTier: 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED' | 'NEW';
}

interface CustomersResponse {
  items: CustomerCrmRow[];
  total: number;
  page: number;
  limit: number;
  summary: {
    totalCustomers: number;
    repeatBuyersCount: number;
    highValueCount: number;
    blockedCount: number;
    crossBrandCount: number;
  };
}

interface CustomerDetail360 {
  normalizedPhone: string;
  stats: {
    totalOrders: number;
    deliveredCount: number;
    returnedCount: number;
    cancelledCount: number;
    lifetimeSpendPoisha: string;
    businessDeliveryRatePct: number | null;
    otherBusinessesOrderCount: number;
  };
  fraudCache?: {
    totalParcels: number;
    totalDelivered: number;
    successRatePct: number | null;
  } | null;
  orders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalPoisha: string;
    createdAt: string;
    items: Array<{ title: string; quantity: number }>;
  }>;
}

const SEGMENTS = [
  { key: 'ALL', label: 'All Customers' },
  { key: 'REPEAT_BUYERS', label: 'Repeat Buyers (2+)' },
  { key: 'HIGH_VALUE', label: 'High Value (৳5,000+)' },
  { key: 'HIGH_RTO', label: 'High RTO / Risk' },
  { key: 'CROSS_BRAND', label: 'Cross-Brand Shoppers' },
  { key: 'INACTIVE_60D', label: 'Inactive 60+ Days' },
];

export function CustomersClient({ businessId }: { businessId: string }) {
  const [data, setData] = useState<CustomersResponse | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [segment, setSegment] = useState('ALL');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerCrmRow | null>(null);
  const [detail360, setDetail360] = useState<CustomerDetail360 | null>(null);

  async function load(targetPage = page) {
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        risk: riskFilter,
        segment,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest<CustomersResponse>(
        `/businesses/${businessId}/customers?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load customers');
    }
  }

  useEffect(() => {
    load(page);
  }, [businessId, page, riskFilter, segment]);

  async function openDetail(c: CustomerCrmRow) {
    setSelectedCustomer(c);
    setDetail360(null);
    try {
      const profile = await apiRequest<CustomerDetail360>(
        `/businesses/${businessId}/orders/customer/${encodeURIComponent(c.normalizedPhone)}`,
      );
      setDetail360(profile);
    } catch {
      // ignore
    }
  }

  async function toggleBlacklist(c: CustomerCrmRow) {
    try {
      if (c.isBlacklisted && c.blacklistEntryId) {
        await apiRequest(`/fraud/${c.blacklistEntryId}`, { method: 'DELETE' });
        toast.success(`Removed ${c.normalizedPhone} from blacklist`);
      } else {
        await apiRequest('/fraud', {
          method: 'POST',
          body: {
            businessId,
            phone: c.normalizedPhone,
            customerName: c.latestName,
            severity: 'BLOCKED',
            reason: 'Blocked from Customer CRM directory',
          },
        });
        toast.success(`Blocked ${c.normalizedPhone}`);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function refreshBdCourier(phone: string) {
    try {
      const res = await apiRequest<{ riskStatus: string; successRatePct: number | null }>(
        `/businesses/${businessId}/couriers/fraud-check/${encodeURIComponent(phone)}?force=true`,
      );
      toast.info(`BDCourier: ${res.riskStatus} (${res.successRatePct ?? 'N/A'}%)`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'BDCourier lookup failed');
    }
  }

  const items = data?.items || [];
  const summary = data?.summary;
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / 25));

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-4">
        <PageHeader
          title="Customer CRM & Retargeting Segments"
          subtitle="Lifetime spend, delivery reliability vs BDCourier score, repeat segments & Meta Custom Audience export"
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                exportToCsv(
                  'customers-meta-audience.csv',
                  [
                    'phone',
                    'fn',
                    'ct',
                    'country',
                    'total_orders',
                    'delivered_orders',
                    'lifetime_spend_bdt',
                    'risk_tier',
                  ],
                  items.map((c) => [
                    `88${c.normalizedPhone}`,
                    c.latestName,
                    c.latestDistrict || '',
                    'BD',
                    c.totalOrders,
                    c.deliveredCount,
                    poishaToBdt(c.lifetimeSpendPoisha),
                    c.riskTier,
                  ]),
                )
              }
            >
              <Download className="h-4 w-4" /> Export Meta Audience CSV
            </Button>
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard label="Total Customers" value={summary?.totalCustomers ?? 0} icon={Users} />
          <KpiCard
            label="Repeat Buyers (2+)"
            value={summary?.repeatBuyersCount ?? 0}
            tone="teal"
          />
          <KpiCard
            label="High Value (৳5k+)"
            value={summary?.highValueCount ?? 0}
            tone="indigo"
          />
          <KpiCard
            label="Cross-Brand Shoppers"
            value={summary?.crossBrandCount ?? 0}
          />
          <KpiCard
            label="Risk / Blocked"
            value={summary?.blockedCount ?? 0}
            tone={(summary?.blockedCount ?? 0) > 0 ? 'rose' : 'default'}
          />
        </div>

        {/* Segment Pills */}
        <div className="flex flex-wrap gap-1.5">
          {SEGMENTS.map((s) => (
            <Button
              key={s.key}
              type="button"
              size="sm"
              variant={segment === s.key ? 'brand' : 'outline'}
              onClick={() => {
                setPage(1);
                setSegment(s.key);
              }}
            >
              {s.label}
            </Button>
          ))}
        </div>

        {/* Search & Risk Filter */}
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
              placeholder="Search name, phone, district, address..."
              className="pl-9"
            />
          </div>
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
            triggerClassName="w-44"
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

        {/* Customer Directory Table */}
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Customer &amp; Phone</th>
                <th className="px-3.5 py-3 font-semibold">District / Address</th>
                <th className="px-3.5 py-3 text-right font-semibold">Orders (OK/RTO/Cxl)</th>
                <th className="px-3.5 py-3 font-semibold">Store vs BDCourier</th>
                <th className="px-3.5 py-3 text-right font-semibold">Lifetime Spend</th>
                <th className="px-3.5 py-3 font-semibold">Risk</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <EmptyState
                      icon={Users}
                      title="No customers match these filters"
                      description="Customer profiles build automatically from website, POS, and manual orders."
                    />
                  </td>
                </tr>
              ) : (
                items.map((c) => (
                  <tr key={c.normalizedPhone} className="hover:bg-muted/40">
                    <td className="px-4 py-3.5">
                      <p
                        className="cursor-pointer font-bold text-foreground hover:underline"
                        onClick={() => openDetail(c)}
                      >
                        {c.latestName}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        <span className="font-mono text-foreground">{c.normalizedPhone}</span>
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
                        <Button asChild variant="ghost" size="icon-sm">
                          <a
                            href={buildWhatsAppUrl(
                              c.normalizedPhone,
                              'Assalamu Alaikum {name}',
                              { name: c.latestName },
                            )}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                          </a>
                        </Button>
                      </div>
                      {c.sisterBusinessCount > 0 && (
                        <Badge variant="outline" className="mt-1">
                          Also in {c.sisterBusinessCount} sister brand(s)
                        </Badge>
                      )}
                    </td>
                    <td className="max-w-56 px-3.5 py-3.5">
                      <p className="font-semibold text-foreground">
                        {c.latestDistrict || '—'}
                      </p>
                      <p className="truncate text-sm text-muted-foreground">
                        {c.latestAddress}
                      </p>
                    </td>
                    <td className="px-3.5 py-3.5 text-right font-mono">
                      <p className="font-bold text-foreground">{c.totalOrders} total</p>
                      <p className="text-sm text-muted-foreground">
                        {c.deliveredCount} /{' '}
                        <span className="text-rose-600">{c.returnedCount}</span> /{' '}
                        {c.cancelledCount}
                      </p>
                    </td>
                    <td className="px-3.5 py-3.5 font-mono">
                      <p className="text-foreground">
                        Store:{' '}
                        <strong>
                          {c.localDeliveryRatePct != null
                            ? `${c.localDeliveryRatePct}%`
                            : 'N/A'}
                        </strong>
                      </p>
                      <p className="text-sm text-muted-foreground">
                        BDCourier:{' '}
                        <strong>
                          {c.bdSuccessRatePct != null
                            ? `${c.bdSuccessRatePct}% (${c.bdTotalParcels})`
                            : 'Not checked'}
                        </strong>
                      </p>
                    </td>
                    <td className="px-3.5 py-3.5 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                      {formatBdt(c.lifetimeSpendPoisha)}
                    </td>
                    <td className="px-3.5 py-3.5">
                      <StatusBadge status={c.riskTier} />
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openDetail(c)}
                        >
                          360°
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => refreshBdCourier(c.normalizedPhone)}
                        >
                          <ShieldCheck className="h-4 w-4 text-teal-600" />
                        </Button>
                        <Button
                          type="button"
                          variant={c.isBlacklisted ? 'outline' : 'destructive'}
                          size="sm"
                          onClick={() => toggleBlacklist(c)}
                        >
                          {c.isBlacklisted ? (
                            <>
                              <ShieldOff className="h-4 w-4" /> Unblock
                            </>
                          ) : (
                            <>
                              <Ban className="h-4 w-4" /> Block
                            </>
                          )}
                        </Button>
                      </div>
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

      {/* Customer 360° SlideOver */}
      <SlideOver
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomer(null)}
        title={
          selectedCustomer
            ? `${selectedCustomer.latestName} — ${selectedCustomer.normalizedPhone}`
            : ''
        }
        subtitle={selectedCustomer?.latestAddress || ''}
        width="xl"
      >
        {selectedCustomer && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">Orders</p>
                <p className="font-mono text-lg font-extrabold">
                  {selectedCustomer.totalOrders}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">Lifetime Spend</p>
                <p className="font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                  {formatBdt(selectedCustomer.lifetimeSpendPoisha)}
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">Store Delivery</p>
                <p className="font-mono text-lg font-extrabold">
                  {selectedCustomer.localDeliveryRatePct ?? 'N/A'}%
                </p>
              </div>
              <div className="rounded-xl border border-border p-3">
                <p className="text-sm text-muted-foreground">BDCourier</p>
                <p className="font-mono text-lg font-extrabold">
                  {selectedCustomer.bdSuccessRatePct ?? 'N/A'}%
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-bold text-foreground">Order Timeline</p>
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/b/${businessId}/orders?search=${encodeURIComponent(selectedCustomer.normalizedPhone)}`}
                  >
                    View in Order Desk
                  </Link>
                </Button>
              </div>
              <div className="divide-y divide-border/70 rounded-xl border border-border">
                {(detail360?.orders || []).map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between px-3.5 py-2.5"
                  >
                    <div>
                      <span className="font-mono font-bold text-foreground">
                        {ord.orderNumber}
                      </span>
                      <span className="ml-2 text-muted-foreground">
                        {ord.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={ord.status} />
                      <span className="font-mono font-bold">
                        {formatBdt(ord.totalPoisha)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </SlideOver>
    </AppShell>
  );
}
