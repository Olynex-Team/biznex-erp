'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Building2,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  MoreHorizontal,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BusinessOperationalSettings,
  buildWhatsAppUrl,
  formatBdt,
  getCancelReasonLabel,
  poishaToBdt,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  CancelOrderModal,
  CancelOrderTarget,
} from '@/components/orders/CancelOrderModal';
import {
  AppSelect,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  KpiCard,
  PageHeader,
  StatusBadge,
  exportToCsv,
} from '@/components/ui';
import { useLocale } from '@/i18n/LocaleProvider';
import { apiRequest } from '@/lib/api';

interface UnifiedOrderRow {
  id: string;
  businessId: string;
  orderNumber: string;
  source: string;
  status: string;
  customerName: string;
  customerPhone: string;
  normalizedPhone: string;
  customerAddress: string;
  district?: string | null;
  upazila?: string | null;
  totalPoisha: string;
  codAmountPoisha: string;
  paymentStatus: string;
  paymentMethod: string;
  transactionId?: string | null;
  parcelWeightGrams?: number | null;
  fraudStatus: string;
  fraudSuccessRatePct?: number | null;
  isDuplicateFlagged: boolean;
  cancelReasonCode?: string | null;
  createdAt: string;
  business: {
    id: string;
    name: string;
    slug: string;
    invoicePrefix: string;
    operationalSettings: BusinessOperationalSettings;
  };
  items: Array<{ id: string; sku: string; title: string; quantity: number }>;
  shipment?: {
    id: string;
    provider: string;
    trackingCode?: string | null;
    trackingUrl?: string | null;
    status: string;
  } | null;
  assignedTo?: { id: string; fullName: string } | null;
  cachedFraud?: {
    totalParcels: number;
    totalDelivered: number;
    totalCancelled: number;
    successRatePct: number | null;
    blacklisted: boolean;
    blacklistReason?: string | null;
  } | null;
}

interface UnifiedResponse {
  items: UnifiedOrderRow[];
  total: number;
  page: number;
  limit: number;
  funnelCounts: Record<string, number>;
  byBusinessCounts: Record<string, number>;
  accessibleBusinesses: Array<{
    id: string;
    name: string;
    slug: string;
    invoicePrefix: string;
    operationalSettings: BusinessOperationalSettings;
  }>;
}

const STATUS_TABS = [
  'ALL',
  'PENDING',
  'FOLLOW_UP',
  'CONFIRMED',
  'PACKING',
  'DISPATCHED',
  'DELIVERED',
  'RETURNED',
  'CANCELLED',
];

const BRAND_PILL_STYLES = [
  'bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
  'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800',
  'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800',
  'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
];

export function UnifiedOrdersClient() {
  const { locale, t } = useLocale();

  const [data, setData] = useState<UnifiedResponse | null>(null);
  const [page, setPage] = useState(1);
  const [businessFilter, setBusinessFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [fraudFilter, setFraudFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [syncingAll, setSyncingAll] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelOrderTarget | null>(null);

  async function load(targetPage = page) {
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        businessId: businessFilter,
        status: statusFilter,
        source: sourceFilter,
        fraudStatus: fraudFilter,
        dateFilter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await apiRequest<UnifiedResponse>(`/unified/orders?${qs.toString()}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load unified orders');
    }
  }

  useEffect(() => {
    load(page);
  }, [page, businessFilter, statusFilter, sourceFilter, fraudFilter, dateFilter]);

  const brandColorMap = useMemo(() => {
    const map = new Map<string, string>();
    (data?.accessibleBusinesses || []).forEach((b, idx) => {
      map.set(b.id, BRAND_PILL_STYLES[idx % BRAND_PILL_STYLES.length]!);
    });
    return map;
  }, [data?.accessibleBusinesses]);

  async function handleConfirmAndDispatch(
    o: UnifiedOrderRow,
    provider?: 'STEADFAST' | 'PATHAO' | 'REDX' | 'MANUAL',
    skipCourierBooking = false,
  ) {
    setBusyOrderId(o.id);
    try {
      const res = await apiRequest<{
        courierBooked: boolean;
        warning?: string | null;
        shipment?: { provider: string; trackingCode?: string | null } | null;
      }>(`/businesses/${o.businessId}/orders/${o.id}/confirm-and-dispatch`, {
        method: 'POST',
        body: {
          ...(provider ? { provider } : {}),
          skipCourierBooking,
        },
      });
      if (res.courierBooked && res.shipment) {
        toast.success(
          `${o.orderNumber} confirmed & booked via ${res.shipment.provider} (${res.shipment.trackingCode})`,
        );
      } else if (res.warning) {
        toast.warning(
          `${o.orderNumber} confirmed — courier booking pending: ${res.warning}`,
        );
      } else {
        toast.success(`${o.orderNumber} confirmed`);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Confirm & book failed');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleSyncAllCouriers() {
    setSyncingAll(true);
    try {
      const qs = businessFilter !== 'ALL' ? `?businessId=${businessFilter}` : '';
      const res = await apiRequest<{
        businessesSynced: number;
        totalChecked: number;
        updatedCount: number;
        failedCount: number;
      }>(`/unified/orders/sync-all-couriers${qs}`, { method: 'POST' });
      toast.success(
        `Synced ${res.totalChecked} parcel(s) across ${res.businessesSynced} brand(s): ${res.updatedCount} updated${
          res.failedCount ? `, ${res.failedCount} failed` : ''
        }`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Courier sync failed');
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleFraudCheck(o: UnifiedOrderRow) {
    try {
      const res = await apiRequest<{
        riskStatus: string;
        totalParcels: number;
        successRatePct: number | null;
      }>(
        `/businesses/${o.businessId}/couriers/fraud-check/${encodeURIComponent(o.normalizedPhone)}?force=true`,
      );
      toast.info(
        `BDCourier (${o.normalizedPhone}): ${res.riskStatus} · ${res.totalParcels} parcels (${res.successRatePct ?? 'N/A'}%)`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fraud check failed');
    }
  }

  const orders = data?.items || [];
  const businesses = data?.accessibleBusinesses || [];
  const totalOrders = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalOrders / 25));
  const allBrandsCount = Object.values(data?.byBusinessCounts || {}).reduce(
    (s, n) => s + n,
    0,
  );

  return (
    <AppShell>
      <div className="space-y-4">
        <PageHeader
          title={t.nav.unifiedOrders}
          subtitle="Central cross-business moderator inbox — confirm, dispatch, sync couriers & catch repeat fraud across all brands"
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={syncingAll}
                onClick={handleSyncAllCouriers}
              >
                <RefreshCw className={`h-4 w-4 ${syncingAll ? 'animate-spin' : ''}`} />
                {syncingAll ? 'Syncing Couriers...' : t.orders.syncAllCouriers}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'unified-orders.csv',
                    [
                      'Brand',
                      'Order #',
                      'Date',
                      'Status',
                      'Customer',
                      'Phone',
                      'District',
                      'Fraud',
                      'Total',
                      'COD',
                      'Tracking',
                    ],
                    orders.map((o) => [
                      o.business.name,
                      o.orderNumber,
                      new Date(o.createdAt).toLocaleString(),
                      o.status,
                      o.customerName,
                      o.normalizedPhone,
                      o.district || '',
                      o.fraudStatus,
                      poishaToBdt(o.totalPoisha),
                      poishaToBdt(o.codAmountPoisha),
                      o.shipment?.trackingCode || '',
                    ]),
                  )
                }
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
            </>
          }
        />

        {/* Quick Portfolio Order Pulse */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="All Accessible Brands"
            value={businesses.length}
            hint={`${allBrandsCount} total orders across portfolio`}
            tone="teal"
          />
          <KpiCard
            label="Pending Verification"
            value={data?.funnelCounts?.PENDING ?? 0}
            hint="Awaiting moderator call confirmation"
            tone="amber"
          />
          <KpiCard
            label="Ready to Pack / Ship"
            value={
              (data?.funnelCounts?.CONFIRMED ?? 0) + (data?.funnelCounts?.PACKING ?? 0)
            }
            hint="Confirmed orders ready for courier"
            tone="indigo"
          />
          <KpiCard
            label="In Transit / Dispatched"
            value={data?.funnelCounts?.DISPATCHED ?? 0}
            hint="Active parcels out with couriers"
            tone="default"
          />
        </section>

        {/* Business Brand Selector Strip */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-xs">
          <span className="flex items-center gap-1.5 px-1 text-sm font-bold text-foreground">
            <Building2 className="h-4 w-4 text-teal-600" /> Brand:
          </span>
          <Button
            type="button"
            size="sm"
            variant={businessFilter === 'ALL' ? 'brand' : 'outline'}
            onClick={() => {
              setPage(1);
              setBusinessFilter('ALL');
            }}
          >
            All Brands ({allBrandsCount})
          </Button>
          {businesses.map((b) => (
            <Button
              key={b.id}
              type="button"
              size="sm"
              variant={businessFilter === b.id ? 'brand' : 'outline'}
              onClick={() => {
                setPage(1);
                setBusinessFilter(b.id);
              }}
            >
              <span className="font-mono font-bold">{b.invoicePrefix}</span>
              <span>{b.name}</span>
              <Badge variant="secondary">{data?.byBusinessCounts?.[b.id] ?? 0}</Badge>
            </Button>
          ))}
        </div>

        {/* Status Funnel Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={statusFilter === s ? 'brand' : 'outline'}
              onClick={() => {
                setPage(1);
                setStatusFilter(s);
              }}
            >
              {s}{' '}
              {s !== 'ALL' && data?.funnelCounts?.[s] ? `(${data.funnelCounts[s]})` : ''}
            </Button>
          ))}
        </div>

        {/* Filter Bar */}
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
              placeholder="Search Order #, Phone, Customer, TrxID, Tracking..."
              className="pl-9"
            />
          </div>
          <AppSelect
            value={sourceFilter}
            onValueChange={(v) => {
              setPage(1);
              setSourceFilter(v);
            }}
            options={[
              { value: 'ALL', label: 'All Sources' },
              { value: 'WEBSITE', label: 'Website' },
              { value: 'LANDING_PAGE', label: 'Landing Page' },
              { value: 'WHATSAPP', label: 'WhatsApp' },
              { value: 'FACEBOOK', label: 'Facebook' },
              { value: 'PHONE', label: 'Phone' },
              { value: 'SHOWROOM_POS', label: 'Showroom POS' },
            ]}
            triggerClassName="w-40"
          />
          <AppSelect
            value={fraudFilter}
            onValueChange={(v) => {
              setPage(1);
              setFraudFilter(v);
            }}
            options={[
              { value: 'ALL', label: 'All Risk Levels' },
              { value: 'SAFE', label: 'SAFE' },
              { value: 'WARNING', label: 'WARNING' },
              { value: 'RISK', label: 'RISK' },
              { value: 'BLOCKED', label: 'BLOCKED' },
            ]}
            triggerClassName="w-40"
          />
          <AppSelect
            value={dateFilter}
            onValueChange={(v) => {
              setPage(1);
              setDateFilter(v);
            }}
            options={[
              { value: 'ALL', label: 'All Dates' },
              { value: 'TODAY', label: 'Today (Dhaka)' },
              { value: 'YESTERDAY', label: 'Yesterday' },
              { value: 'LAST7DAYS', label: 'Last 7 Days' },
              { value: 'THIS_MONTH', label: 'This Month' },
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
            {t.common.filter}
          </Button>
        </div>

        {/* Cross-Business Orders Table */}
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
              <tr>
                <th className="px-3.5 py-3 font-semibold">Brand &amp; Order</th>
                <th className="px-3.5 py-3 font-semibold">Customer &amp; Contact</th>
                <th className="px-3.5 py-3 font-semibold">Fraud Guard</th>
                <th className="px-3.5 py-3 font-semibold">Items</th>
                <th className="px-3.5 py-3 text-right font-semibold">Total / COD</th>
                <th className="px-3.5 py-3 font-semibold">Status &amp; Courier</th>
                <th className="px-3.5 py-3 text-right font-semibold">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <EmptyState
                      title="No orders found across selected brands"
                      description="Adjust filters or open a brand workspace to place a manual order."
                    />
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const defaultCourier =
                    o.business.operationalSettings?.defaultCourier || 'STEADFAST';
                  const templates = o.business.operationalSettings?.whatsappTemplates;
                  const waHref = buildWhatsAppUrl(
                    o.normalizedPhone,
                    templates?.confirmBn ||
                      'Assalamu Alaikum {name}, order #{orderNumber} from {businessName}',
                    {
                      name: o.customerName,
                      orderNumber: o.orderNumber,
                      total: poishaToBdt(o.totalPoisha),
                      businessName: o.business.name,
                    },
                  );
                  const brandPill =
                    brandColorMap.get(o.businessId) || BRAND_PILL_STYLES[0]!;

                  return (
                    <tr key={o.id} className="transition-colors hover:bg-muted/40">
                      <td className="px-3.5 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-bold ${brandPill}`}
                        >
                          {o.business.invoicePrefix} · {o.business.name}
                        </span>
                        <p className="mt-1 font-mono font-bold text-foreground">
                          {o.orderNumber}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <Badge variant="secondary">{o.source}</Badge>
                          {o.isDuplicateFlagged && <Badge variant="warning">DUP</Badge>}
                        </div>
                      </td>

                      <td className="max-w-65 px-3.5 py-3.5">
                        <p className="font-bold text-foreground">{o.customerName}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">
                            {o.normalizedPhone}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title="Copy phone"
                            onClick={() => {
                              navigator.clipboard.writeText(o.normalizedPhone);
                              toast.success('Copied phone');
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            asChild
                            variant="ghost"
                            size="icon-sm"
                            title="Call customer"
                          >
                            <a href={`tel:${o.normalizedPhone}`}>
                              <Phone className="h-3.5 w-3.5 text-blue-600" />
                            </a>
                          </Button>
                          <Button
                            asChild
                            variant="ghost"
                            size="icon-sm"
                            title="Message on WhatsApp"
                          >
                            <a href={waHref} target="_blank" rel="noreferrer">
                              <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                            </a>
                          </Button>
                        </div>
                        <p className="mt-1 truncate text-sm text-muted-foreground">
                          {o.customerAddress}
                          {o.district ? ` (${o.district})` : ''}
                        </p>
                      </td>

                      <td className="px-3.5 py-3.5">
                        <StatusBadge
                          status={o.fraudStatus}
                          label={`${o.fraudStatus}${
                            o.cachedFraud?.successRatePct != null
                              ? ` ${o.cachedFraud.successRatePct}%`
                              : o.fraudSuccessRatePct != null
                                ? ` ${o.fraudSuccessRatePct}%`
                                : ''
                          }`}
                        />
                        {o.cachedFraud && o.cachedFraud.totalParcels > 0 && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {o.cachedFraud.totalDelivered}/{o.cachedFraud.totalParcels} ok
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3.5">
                        {o.items.map((it) => (
                          <p key={it.id} className="text-sm text-foreground">
                            {it.title} × <strong>{it.quantity}</strong>
                          </p>
                        ))}
                        {o.parcelWeightGrams && (
                          <p className="mt-0.5 text-sm text-muted-foreground">
                            {(o.parcelWeightGrams / 1000).toFixed(2)} kg
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3.5 text-right font-mono tabular-nums">
                        <p className="font-bold text-foreground">
                          {formatBdt(o.totalPoisha)}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          COD: {formatBdt(o.codAmountPoisha)}
                        </p>
                        <div className="mt-1 flex justify-end gap-1">
                          <Badge variant="outline">{o.paymentStatus}</Badge>
                        </div>
                      </td>

                      <td className="px-3.5 py-3.5">
                        <StatusBadge status={o.status} />
                        {o.status === 'CANCELLED' && o.cancelReasonCode && (
                          <p className="mt-1 text-sm text-rose-600 dark:text-rose-400">
                            {getCancelReasonLabel(o.cancelReasonCode, locale)}
                          </p>
                        )}
                        {o.shipment?.trackingCode && (
                          <p className="mt-1 font-mono text-sm text-teal-700 dark:text-teal-400">
                            {o.shipment.provider}: {o.shipment.trackingCode}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3.5 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {(o.status === 'PENDING' || o.status === 'FOLLOW_UP') && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="brand"
                                  disabled={busyOrderId === o.id}
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                  {t.orders.confirmAndBook}
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-56">
                                <DropdownMenuLabel>
                                  Default: {defaultCourier}
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => handleConfirmAndDispatch(o, 'STEADFAST')}
                                >
                                  <Truck className="h-4 w-4 text-teal-600" />
                                  Confirm &amp; Book Steadfast
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => handleConfirmAndDispatch(o, 'PATHAO')}
                                >
                                  <Truck className="h-4 w-4 text-indigo-600" />
                                  Confirm &amp; Book Pathao
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => handleConfirmAndDispatch(o, 'REDX')}
                                >
                                  <Truck className="h-4 w-4 text-rose-600" />
                                  Confirm &amp; Book RedX
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() =>
                                    handleConfirmAndDispatch(o, undefined, true)
                                  }
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                  Confirm Only (Manual Later)
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}

                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="outline" size="icon-sm">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56">
                              <DropdownMenuLabel>
                                {o.business.invoicePrefix} · {o.orderNumber}
                              </DropdownMenuLabel>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem asChild>
                                <Link
                                  href={`/b/${o.businessId}/orders?search=${encodeURIComponent(o.orderNumber)}`}
                                >
                                  <ExternalLink className="h-4 w-4" />
                                  <span>Open in {o.business.name}</span>
                                </Link>
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleFraudCheck(o)}>
                                <ShieldCheck className="h-4 w-4 text-teal-600" />
                                <span>Live BDCourier Check</span>
                              </DropdownMenuItem>
                              {o.status !== 'CANCELLED' && o.status !== 'DELIVERED' && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setCancelTarget({
                                        orderId: o.id,
                                        businessId: o.businessId,
                                        orderNumber: o.orderNumber,
                                        customerName: o.customerName,
                                        customerPhone: o.normalizedPhone,
                                      })
                                    }
                                    className="text-rose-600 focus:text-rose-600"
                                  >
                                    <Ban className="h-4 w-4" />
                                    <span>Cancel with Reason</span>
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
            <span>
              Page <strong className="text-foreground">{page}</strong> of{' '}
              <strong className="text-foreground">{totalPages}</strong> ({totalOrders}{' '}
              orders)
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

      <CancelOrderModal
        target={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirmCancel={async ({
          target,
          cancelReasonCode,
          cancelReasonNote,
          addToBlacklist,
        }) => {
          await apiRequest(
            `/businesses/${target.businessId}/orders/${target.orderId}/status`,
            {
              method: 'PATCH',
              body: {
                status: 'CANCELLED',
                cancelReasonCode,
                cancelReasonNote: cancelReasonNote || undefined,
              },
            },
          );
          if (addToBlacklist) {
            await apiRequest('/fraud', {
              method: 'POST',
              body: {
                businessId: target.businessId,
                phone: target.customerPhone,
                customerName: target.customerName,
                severity: 'BLOCKED',
                reason: cancelReasonNote || `Cancelled (${cancelReasonCode})`,
              },
            }).catch(() => {});
          }
          toast.success(`${target.orderNumber} cancelled (${cancelReasonCode})`);
          await load();
        }}
      />
    </AppShell>
  );
}
