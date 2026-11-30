'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Ban,
  CheckSquare,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  MessageSquarePlus,
  PackageCheck,
  Plus,
  PlusCircle,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  EmptyState,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  exportToCsv,
} from '@/components/ui';
import { useLocale } from '@/i18n/LocaleProvider';
import { apiRequest } from '@/lib/api';

interface OrderItemRow {
  id: string;
  variantId?: string | null;
  sku: string;
  title: string;
  variantLabel?: string | null;
  quantity: number;
  unitPricePoisha: string;
  lineTotalPoisha: string;
}

interface OrderNoteRow {
  id: string;
  callTag?: string | null;
  content: string;
  createdAt: string;
  author?: { id?: string; fullName: string } | null;
}

interface OrderRow {
  id: string;
  orderNumber: string;
  source: string;
  status: string;
  customerName: string;
  customerPhone: string;
  normalizedPhone: string;
  customerAddress: string;
  customerNote?: string | null;
  subtotalPoisha: string;
  deliveryChargePoisha: string;
  discountPoisha: string;
  advancePaidPoisha: string;
  totalPoisha: string;
  codAmountPoisha: string;
  fraudStatus: 'SAFE' | 'WARNING' | 'RISK' | 'BLOCKED';
  fraudSuccessRatePct?: number | null;
  fraudTotalParcels?: number | null;
  isDuplicateFlagged: boolean;
  stockDeducted: boolean;
  assignedToId?: string | null;
  assignedTo?: { id: string; fullName: string } | null;
  createdAt: string;
  items: OrderItemRow[];
  notes?: OrderNoteRow[];
  shipment?: {
    id: string;
    provider: string;
    trackingCode?: string | null;
    trackingUrl?: string | null;
    status: string;
  } | null;
}

interface VariantOption {
  id: string;
  sku: string;
  variantName: string;
  retailPricePoisha: string;
  quantityAvailable: number;
  product: { name: string };
}

interface StaffOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

interface AbandonedRow {
  id: string;
  customerName?: string | null;
  phone: string;
  address?: string | null;
  status: string;
  createdAt: string;
}

interface CustomerProfile {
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
    totalCancelled: number;
    successRatePct: number | null;
    rawCourierData?: Record<string, Record<string, unknown>> | null;
  } | null;
  blacklistMatches: Array<{
    id: string;
    severity: string;
    reason: string;
    business?: { name: string } | null;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalPoisha: string;
    createdAt: string;
    items: Array<{ title: string; quantity: number }>;
  }>;
}

interface PicklistPayload {
  business: { name: string; phone?: string | null; address?: string | null; invoicePrefix: string };
  generatedAt: string;
  pickItems: Array<{
    sku: string;
    productName: string;
    variantName: string;
    totalQty: number;
    orderNumbers: string[];
  }>;
  orders: OrderRow[];
}

interface EditableItem {
  variantId?: string;
  sku: string;
  title: string;
  variantLabel?: string;
  quantity: number;
  unitPriceBdt: number;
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

const CALL_TAGS = ['CONFIRMED', 'NO_ANSWER', 'SWITCHED_OFF', 'RESCHEDULE', 'FAKE'] as const;

export function OrdersClient({ businessId }: { businessId: string }) {
  const { t } = useLocale();
  const urlSearchParams = useSearchParams();

  const [tab, setTab] = useState<'ORDERS' | 'ABANDONED'>('ORDERS');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [totalOrders, setTotalOrders] = useState(0);
  const [page, setPage] = useState(1);
  const [funnelCounts, setFunnelCounts] = useState<Record<string, number>>({});
  const [abandoned, setAbandoned] = useState<AbandonedRow[]>([]);
  const [variants, setVariants] = useState<VariantOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [fraudFilter, setFraudFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('ALL');
  const [search, setSearch] = useState(urlSearchParams.get('search') || '');

  // Bulk operations
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDispatchOpen, setBulkDispatchOpen] = useState(false);
  const [bulkProvider, setBulkProvider] = useState('STEADFAST');
  const [bulkFeeBdt, setBulkFeeBdt] = useState(100);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Batch Picklist & Thermal Print modal
  const [printPayload, setPrintPayload] = useState<PicklistPayload | null>(null);
  const [printMode, setPrintMode] = useState<'STICKERS' | 'PICKLIST'>('STICKERS');

  // Single Dispatch modal
  const [dispatchOrder, setDispatchOrder] = useState<OrderRow | null>(null);
  const [dProvider, setDProvider] = useState('STEADFAST');
  const [dFeeBdt, setDFeeBdt] = useState(100);

  // Manual Order SlideOver (Multi-item + Customer preview)
  const [showManual, setShowManual] = useState(false);
  const [mSource, setMSource] = useState('WHATSAPP');
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mDeliveryBdt, setMDeliveryBdt] = useState(120);
  const [mDiscountBdt, setMDiscountBdt] = useState(0);
  const [mAdvanceBdt, setMAdvanceBdt] = useState(0);
  const [mNote, setMNote] = useState('');
  const [mItems, setMItems] = useState<EditableItem[]>([]);
  const [mPhonePreview, setMPhonePreview] = useState<CustomerProfile | null>(null);

  // Order Detail SlideOver
  const [detailOrder, setDetailOrder] = useState<OrderRow | null>(null);
  const [detailTab, setDetailTab] = useState<'OVERVIEW' | 'CUSTOMER' | 'EDIT'>('OVERVIEW');
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [callTag, setCallTag] = useState<string>('CONFIRMED');
  const [noteContent, setNoteContent] = useState('');

  // Edit Order tab state
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editDeliveryBdt, setEditDeliveryBdt] = useState(0);
  const [editDiscountBdt, setEditDiscountBdt] = useState(0);
  const [editAdvanceBdt, setEditAdvanceBdt] = useState(0);
  const [editItems, setEditItems] = useState<EditableItem[]>([]);

  async function load(targetPage = page) {
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        status: statusFilter,
        source: sourceFilter,
        fraudStatus: fraudFilter,
        dateFilter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const [ordRes, abRes, varRes, stRes] = await Promise.all([
        apiRequest<{ items: OrderRow[]; total: number; funnelCounts: Record<string, number> }>(
          `/businesses/${businessId}/orders?${qs.toString()}`,
        ),
        apiRequest<AbandonedRow[]>(`/businesses/${businessId}/orders/abandoned`),
        apiRequest<VariantOption[]>(`/businesses/${businessId}/catalog/variants/search`),
        apiRequest<StaffOption[]>(`/businesses/${businessId}/staff`).catch(() => []),
      ]);
      setOrders(ordRes.items);
      setTotalOrders(ordRes.total || ordRes.items.length);
      setFunnelCounts(ordRes.funnelCounts || {});
      setAbandoned(abRes);
      setVariants(varRes);
      setStaff(stRes);
      if (mItems.length === 0 && varRes[0]) {
        setMItems([
          {
            variantId: varRes[0].id,
            sku: varRes[0].sku,
            title: varRes[0].product.name,
            variantLabel: varRes[0].variantName,
            quantity: 1,
            unitPriceBdt: poishaToBdt(varRes[0].retailPricePoisha),
          },
        ]);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load orders');
    }
  }

  useEffect(() => {
    load(page);
  }, [businessId, page, statusFilter, sourceFilter, fraudFilter, dateFilter]);

  // Auto-check customer 360 when typing manual order BD phone
  useEffect(() => {
    const digits = mPhone.replace(/[^\d]/g, '');
    if (digits.length < 11) {
      setMPhonePreview(null);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<CustomerProfile>(
        `/businesses/${businessId}/orders/customer/${encodeURIComponent(mPhone)}`,
      )
        .then(setMPhonePreview)
        .catch(() => setMPhonePreview(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [mPhone, businessId]);

  async function openOrderDetail(o: OrderRow, initialTab: 'OVERVIEW' | 'CUSTOMER' | 'EDIT' = 'OVERVIEW') {
    setDetailTab(initialTab);
    try {
      const full = await apiRequest<OrderRow>(`/businesses/${businessId}/orders/${o.id}`);
      setDetailOrder(full);
      setEditName(full.customerName);
      setEditPhone(full.customerPhone);
      setEditAddress(full.customerAddress);
      setEditAssignedTo(full.assignedToId || '');
      setEditDeliveryBdt(poishaToBdt(full.deliveryChargePoisha));
      setEditDiscountBdt(poishaToBdt(full.discountPoisha));
      setEditAdvanceBdt(poishaToBdt(full.advancePaidPoisha));
      setEditItems(
        full.items.map((it) => ({
          variantId: it.variantId || undefined,
          sku: it.sku,
          title: it.title,
          variantLabel: it.variantLabel || undefined,
          quantity: it.quantity,
          unitPriceBdt: poishaToBdt(it.unitPricePoisha),
        })),
      );
      apiRequest<CustomerProfile>(
        `/businesses/${businessId}/orders/customer/${encodeURIComponent(full.normalizedPhone)}`,
      )
        .then(setCustomerProfile)
        .catch(() => setCustomerProfile(null));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load order details');
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    if (mItems.length === 0) return toast.error('Add at least one item');
    try {
      await apiRequest(`/businesses/${businessId}/orders`, {
        method: 'POST',
        body: {
          source: mSource,
          customerName: mName,
          customerPhone: mPhone,
          customerAddress: mAddress,
          customerNote: mNote || undefined,
          deliveryChargeBdt: Number(mDeliveryBdt),
          discountBdt: Number(mDiscountBdt),
          advancePaidBdt: Number(mAdvanceBdt),
          items: mItems.map((i) => ({
            variantId: i.variantId,
            sku: i.sku || 'CUSTOM',
            title: i.title || 'Custom Item',
            variantLabel: i.variantLabel,
            quantity: Number(i.quantity),
            unitPriceBdt: Number(i.unitPriceBdt),
          })),
        },
      });
      toast.success('Manual order created');
      setShowManual(false);
      setMName('');
      setMPhone('');
      setMAddress('');
      setMNote('');
      await load(1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Order creation failed');
    }
  }

  async function changeStatus(orderId: string, status: string) {
    try {
      await apiRequest(`/businesses/${businessId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      toast.success(`Order marked ${status}`);
      if (detailOrder?.id === orderId) {
        await openOrderDetail({ ...detailOrder, id: orderId }, detailTab);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  async function runFraudCheck(phone: string) {
    try {
      const res = await apiRequest<{
        riskStatus: string;
        totalParcels: number;
        successRatePct: number | null;
        providerNote?: string | null;
      }>(`/businesses/${businessId}/couriers/fraud-check/${encodeURIComponent(phone)}?force=true`);
      toast.info(
        `BDCourier: ${res.riskStatus} (${res.totalParcels} parcels, ${res.successRatePct ?? 'N/A'}% success)${res.providerNote ? ` · ${res.providerNote}` : ''}`,
      );
      await load();
      if (detailOrder && detailOrder.normalizedPhone === phone) {
        await openOrderDetail(detailOrder, detailTab);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fraud check failed');
    }
  }

  async function handleBlacklistCustomer(phone: string, name: string) {
    try {
      await apiRequest(`/fraud/blacklist`, {
        method: 'POST',
        body: {
          businessId,
          phone,
          customerName: name,
          severity: 'BLOCKED',
          reason: 'Flagged from Order Desk Customer 360',
        },
      });
      toast.success(`${phone} added to Fraud Blacklist`);
      if (detailOrder) await openOrderDetail(detailOrder, 'CUSTOMER');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Blacklist failed');
    }
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!detailOrder || !noteContent.trim()) return;
    try {
      await apiRequest(`/businesses/${businessId}/orders/${detailOrder.id}/notes`, {
        method: 'POST',
        body: { callTag, content: noteContent },
      });
      toast.success('Moderator call note added');
      setNoteContent('');
      await openOrderDetail(detailOrder, 'OVERVIEW');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save note');
    }
  }

  async function handleSaveOrderEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detailOrder) return;
    try {
      await apiRequest(`/businesses/${businessId}/orders/${detailOrder.id}`, {
        method: 'PATCH',
        body: {
          customerName: editName,
          customerPhone: editPhone,
          customerAddress: editAddress,
          assignedToId: editAssignedTo || null,
          deliveryChargeBdt: Number(editDeliveryBdt),
          discountBdt: Number(editDiscountBdt),
          advancePaidBdt: Number(editAdvanceBdt),
          ...(!detailOrder.stockDeducted
            ? {
                items: editItems.map((i) => ({
                  variantId: i.variantId,
                  sku: i.sku,
                  title: i.title,
                  variantLabel: i.variantLabel,
                  quantity: Number(i.quantity),
                  unitPriceBdt: Number(i.unitPriceBdt),
                })),
              }
            : {}),
        },
      });
      toast.success('Order updated successfully');
      await openOrderDetail(detailOrder, 'OVERVIEW');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Order update failed');
    }
  }

  async function handleBulkStatus(status: string) {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiRequest<{ succeededCount: number; failedCount: number }>(
        `/businesses/${businessId}/orders/bulk-status`,
        {
          method: 'POST',
          body: { orderIds: selectedIds, status, note: `Bulk ${status}` },
        },
      );
      toast.success(
        `Updated ${res.succeededCount} order(s) to ${status}${res.failedCount ? ` (${res.failedCount} skipped)` : ''}`,
      );
      setSelectedIds([]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk update failed');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiRequest<{ succeededCount: number; failedCount: number }>(
        `/businesses/${businessId}/couriers/bulk-dispatch`,
        {
          method: 'POST',
          body: {
            orderIds: selectedIds,
            provider: bulkProvider,
            estimatedDeliveryFeeBdt: Number(bulkFeeBdt),
          },
        },
      );
      toast.success(
        `Dispatched ${res.succeededCount} order(s) via ${bulkProvider}${res.failedCount ? ` (${res.failedCount} failed)` : ''}`,
      );
      setBulkDispatchOpen(false);
      setSelectedIds([]);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bulk dispatch failed');
    } finally {
      setBulkBusy(false);
    }
  }

  async function openPicklistOrStickers(ids: string[], mode: 'STICKERS' | 'PICKLIST') {
    if (ids.length === 0) return;
    try {
      const res = await apiRequest<PicklistPayload>(
        `/businesses/${businessId}/orders/picklist`,
        {
          method: 'POST',
          body: { orderIds: ids },
        },
      );
      setPrintMode(mode);
      setPrintPayload(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load print sheet');
    }
  }

  async function handleSingleDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!dispatchOrder) return;
    try {
      const res = await apiRequest<{ trackingCode: string; provider: string }>(
        `/businesses/${businessId}/orders/${dispatchOrder.id}/dispatch`,
        {
          method: 'POST',
          body: { provider: dProvider, estimatedDeliveryFeeBdt: Number(dFeeBdt) },
        },
      );
      toast.success(`Dispatched via ${res.provider} (${res.trackingCode})`);
      setDispatchOrder(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Courier dispatch failed');
    }
  }

  async function convertAbandoned(id: string) {
    try {
      await apiRequest(`/businesses/${businessId}/orders/abandoned/${id}/convert`, {
        method: 'POST',
      });
      toast.success('Converted abandoned checkout into an active order');
      setTab('ORDERS');
      await load(1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Conversion failed');
    }
  }

  function toggleRow(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleAllVisible() {
    if (selectedIds.length === orders.length && orders.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(orders.map((o) => o.id));
    }
  }

  function copyWhatsAppSummary(o: OrderRow) {
    const lines = [
      `Order: ${o.orderNumber}`,
      `Customer: ${o.customerName} (${o.normalizedPhone})`,
      `Address: ${o.customerAddress}`,
      `Items: ${o.items.map((i) => `${i.title} x${i.quantity}`).join(', ')}`,
      `Total: ${formatBdt(o.totalPoisha)} | COD Due: ${formatBdt(o.codAmountPoisha)}`,
      o.shipment?.trackingCode
        ? `Courier: ${o.shipment.provider} (${o.shipment.trackingCode})`
        : '',
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join('\n'));
    toast.success('Copied WhatsApp order summary');
  }

  const manualSubtotalBdt = useMemo(
    () => mItems.reduce((s, i) => s + i.unitPriceBdt * i.quantity, 0),
    [mItems],
  );
  const manualTotalBdt = Math.max(0, manualSubtotalBdt + (mDeliveryBdt || 0) - (mDiscountBdt || 0));
  const manualCodBdt = Math.max(0, manualTotalBdt - (mAdvanceBdt || 0));

  const totalPages = Math.max(1, Math.ceil(totalOrders / 25));

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-4">
        <PageHeader
          title={t.orders.title}
          subtitle={t.orders.subtitle}
          actions={
            <>
              <div className="flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setTab('ORDERS')}
                  className={`rounded-md px-3 py-1.5 ${
                    tab === 'ORDERS' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Orders ({totalOrders})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('ABANDONED')}
                  className={`rounded-md px-3 py-1.5 ${
                    tab === 'ABANDONED' ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  Abandoned ({abandoned.filter((a) => a.status === 'NEW').length})
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportToCsv(
                    'orders-export.csv',
                    ['Order #', 'Date', 'Source', 'Status', 'Customer', 'Phone', 'Address', 'Fraud', 'Total (BDT)', 'COD (BDT)', 'Tracking'],
                    orders.map((o) => [
                      o.orderNumber,
                      new Date(o.createdAt).toLocaleString(),
                      o.source,
                      o.status,
                      o.customerName,
                      o.normalizedPhone,
                      o.customerAddress,
                      o.fraudStatus,
                      poishaToBdt(o.totalPoisha),
                      poishaToBdt(o.codAmountPoisha),
                      o.shipment?.trackingCode || '',
                    ]),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => setShowManual(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <PlusCircle className="h-4 w-4" />
                {t.orders.manualOrder}
              </button>
            </>
          }
        />

        {tab === 'ORDERS' ? (
          <>
            {/* Status Funnel Tabs */}
            <div className="flex flex-wrap gap-1.5">
              {STATUS_TABS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setStatusFilter(s);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    statusFilter === s
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {s} {s !== 'ALL' && funnelCounts[s] ? `(${funnelCounts[s]})` : ''}
                </button>
              ))}
            </div>

            {/* Search & Multi-Facet Filters */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <div className="relative min-w-[210px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setPage(1);
                      load(1);
                    }
                  }}
                  placeholder="Search Order #, Phone, Customer, Tracking..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={sourceFilter}
                onChange={(e) => {
                  setPage(1);
                  setSourceFilter(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Sources</option>
                <option value="WEBSITE">Website</option>
                <option value="LANDING_PAGE">Landing Page</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="FACEBOOK">Facebook</option>
                <option value="PHONE">Phone Call</option>
                <option value="SHOWROOM_POS">Showroom POS</option>
              </select>
              <select
                value={fraudFilter}
                onChange={(e) => {
                  setPage(1);
                  setFraudFilter(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Risk Levels</option>
                <option value="SAFE">SAFE</option>
                <option value="WARNING">WARNING</option>
                <option value="RISK">RISK</option>
                <option value="BLOCKED">BLOCKED</option>
              </select>
              <select
                value={dateFilter}
                onChange={(e) => {
                  setPage(1);
                  setDateFilter(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium"
              >
                <option value="ALL">All Dates</option>
                <option value="TODAY">Today (Dhaka)</option>
                <option value="YESTERDAY">Yesterday</option>
                <option value="LAST7DAYS">Last 7 Days</option>
                <option value="THIS_MONTH">This Month</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  load(1);
                }}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {t.common.filter}
              </button>
            </div>

            {/* High-Velocity Bulk Action Bar */}
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300 bg-teal-950 px-4 py-2.5 text-xs text-white shadow-md">
                <span className="flex items-center gap-2 font-bold">
                  <CheckSquare className="h-4 w-4 text-teal-400" />
                  {selectedIds.length} order(s) selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkStatus('CONFIRMED')}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 font-semibold hover:bg-blue-500"
                  >
                    {t.orders.bulkConfirm}
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkStatus('PACKING')}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold hover:bg-indigo-500"
                  >
                    Mark Packing
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setBulkDispatchOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold hover:bg-teal-500"
                  >
                    <Truck className="h-3.5 w-3.5" /> {t.orders.bulkDispatch}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPicklistOrStickers(selectedIds, 'PICKLIST')}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 font-semibold hover:bg-slate-700"
                  >
                    <ClipboardList className="h-3.5 w-3.5" /> {t.orders.warehousePicklist}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPicklistOrStickers(selectedIds, 'STICKERS')}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 font-semibold hover:bg-slate-700"
                  >
                    <Printer className="h-3.5 w-3.5" /> {t.orders.bulkPrintStickers}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="px-2 py-1 text-slate-300 hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {/* Orders Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="w-8 px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={orders.length > 0 && selectedIds.length === orders.length}
                        onChange={toggleAllVisible}
                        className="h-4 w-4 accent-teal-600"
                      />
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Order / Source</th>
                    <th className="px-3 py-2.5 font-semibold">Customer &amp; Address</th>
                    <th className="px-3 py-2.5 font-semibold">Fraud Guard</th>
                    <th className="px-3 py-2.5 font-semibold">Items</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total / COD</th>
                    <th className="px-3 py-2.5 font-semibold">Status / Courier</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6">
                        <EmptyState
                          title="No orders match your current filter"
                          description="Create a manual WhatsApp/Phone order or connect your WooCommerce/Shopify/Next.js storefront."
                        />
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr
                        key={o.id}
                        className={`transition hover:bg-slate-50/80 ${
                          selectedIds.includes(o.id) ? 'bg-teal-50/40' : ''
                        }`}
                      >
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(o.id)}
                            onChange={() => toggleRow(o.id)}
                            className="h-4 w-4 accent-teal-600"
                          />
                        </td>
                        <td
                          className="cursor-pointer px-3 py-3"
                          onClick={() => openOrderDetail(o, 'OVERVIEW')}
                        >
                          <p className="font-mono font-bold text-teal-800 hover:underline">
                            {o.orderNumber}
                          </p>
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {o.source}
                          </span>
                          {o.isDuplicateFlagged && (
                            <span className="ml-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              DUP 24h
                            </span>
                          )}
                          {o.assignedTo && (
                            <span className="mt-1 block text-[10px] text-slate-500">
                              Mod: {o.assignedTo.fullName}
                            </span>
                          )}
                        </td>
                        <td
                          className="max-w-[220px] cursor-pointer px-3 py-3"
                          onClick={() => openOrderDetail(o, 'CUSTOMER')}
                        >
                          <p className="font-bold text-slate-900">{o.customerName}</p>
                          <p className="font-mono text-slate-700">{o.normalizedPhone}</p>
                          <p className="truncate text-[11px] text-slate-500">
                            {o.customerAddress}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge
                              status={o.fraudStatus}
                              label={`${o.fraudStatus}${
                                o.fraudSuccessRatePct != null ? ` ${o.fraudSuccessRatePct}%` : ''
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => runFraudCheck(o.normalizedPhone)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 hover:underline"
                            >
                              <ShieldCheck className="h-3 w-3" /> Check BDCourier
                            </button>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          {o.items.map((it) => (
                            <p key={it.id} className="text-[11px] text-slate-700">
                              {it.title} × <strong>{it.quantity}</strong>
                            </p>
                          ))}
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums">
                          <p className="font-bold text-slate-900">
                            {formatBdt(o.totalPoisha)}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            COD: {formatBdt(o.codAmountPoisha)}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <StatusBadge status={o.status} />
                          {o.shipment?.trackingCode && (
                            <p className="mt-1 font-mono text-[10px] text-teal-700">
                              {o.shipment.provider}: {o.shipment.trackingCode}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1">
                            {o.status === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => changeStatus(o.id, 'CONFIRMED')}
                                className="rounded bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-700"
                              >
                                Confirm
                              </button>
                            )}
                            {(o.status === 'CONFIRMED' || o.status === 'PACKING') &&
                              !o.shipment?.trackingCode && (
                                <button
                                  type="button"
                                  onClick={() => setDispatchOrder(o)}
                                  className="inline-flex items-center gap-1 rounded bg-teal-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-teal-700"
                                >
                                  <Truck className="h-3 w-3" /> Dispatch
                                </button>
                              )}
                            {o.status === 'DISPATCHED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => changeStatus(o.id, 'DELIVERED')}
                                  className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  Delivered
                                </button>
                                <button
                                  type="button"
                                  onClick={() => changeStatus(o.id, 'RETURNED')}
                                  className="rounded bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  Returned
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openOrderDetail(o, 'EDIT')}
                              className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                              title="View / Edit Order"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPicklistOrStickers([o.id], 'STICKERS')}
                              className="rounded border border-slate-200 p-1 text-slate-600 hover:bg-slate-100"
                              title="Print 4×6 Thermal Sticker"
                            >
                              <Printer className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Pagination Footer */}
              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                <span>
                  Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalOrders} orders)
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {abandoned.map((ab) => (
                  <tr key={ab.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold">{ab.phone}</td>
                    <td className="py-2.5 pr-3">
                      {ab.customerName || 'Unknown'} · {ab.address || '-'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={ab.status} />
                    </td>
                    <td className="py-2.5 text-right">
                      {ab.status !== 'CONVERTED' && (
                        <button
                          type="button"
                          onClick={() => convertAbandoned(ab.id)}
                          className="rounded bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Convert to Order
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SlideOver 1: Multi-Item Manual Order Creation */}
      <SlideOver
        open={showManual}
        onClose={() => setShowManual(false)}
        title="Create Manual Courier Order"
        subtitle="WhatsApp, Facebook, Messenger & Hotline order entry with live customer risk preview"
        width="xl"
      >
        <form onSubmit={handleCreateManual} className="space-y-4 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Order Source</span>
              <select
                value={mSource}
                onChange={(e) => setMSource(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                <option value="WHATSAPP">WhatsApp</option>
                <option value="MESSENGER">Messenger</option>
                <option value="FACEBOOK">Facebook Comment</option>
                <option value="PHONE">Phone Call</option>
                <option value="WHOLESALE_B2B">Wholesale / Dealer</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-700">Phone Number *</span>
              <input
                required
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
          </div>

          {mPhonePreview && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">
                  Existing Customer History ({mPhonePreview.normalizedPhone})
                </span>
                {mPhonePreview.blacklistMatches.length > 0 && (
                  <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    BLACKLISTED
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Past Orders: <strong>{mPhonePreview.stats.totalOrders}</strong> · Delivered:{' '}
                <strong>{mPhonePreview.stats.deliveredCount}</strong> · Returned:{' '}
                <strong className="text-rose-600">{mPhonePreview.stats.returnedCount}</strong>
                {mPhonePreview.fraudCache?.successRatePct != null &&
                  ` · BDCourier: ${mPhonePreview.fraudCache.successRatePct}%`}
              </p>
            </div>
          )}

          <div className="grid gap-3">
            <input
              required
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Customer Full Name *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
            <textarea
              required
              rows={2}
              value={mAddress}
              onChange={(e) => setMAddress(e.target.value)}
              placeholder="Full Delivery Address (Bangla or English) *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          {/* Multi-Item Builder */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">Order Items</span>
              <button
                type="button"
                onClick={() => {
                  const first = variants[0];
                  setMItems((prev) => [
                    ...prev,
                    {
                      variantId: first?.id,
                      sku: first?.sku || 'CUSTOM',
                      title: first?.product.name || 'Custom Item',
                      variantLabel: first?.variantName,
                      quantity: 1,
                      unitPriceBdt: first ? poishaToBdt(first.retailPricePoisha) : 0,
                    },
                  ]);
                }}
                className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                <Plus className="h-3 w-3" /> Add Item
              </button>
            </div>
            {mItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <select
                  value={it.variantId || ''}
                  onChange={(e) => {
                    const found = variants.find((v) => v.id === e.target.value);
                    setMItems((prev) =>
                      prev.map((row, rIdx) =>
                        rIdx === idx && found
                          ? {
                              variantId: found.id,
                              sku: found.sku,
                              title: found.product.name,
                              variantLabel: found.variantName,
                              quantity: row.quantity,
                              unitPriceBdt: poishaToBdt(found.retailPricePoisha),
                            }
                          : row,
                      ),
                    );
                  }}
                  className="col-span-6 rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                >
                  <option value="">Custom SKU...</option>
                  {variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.product.name} ({v.sku}) · Avail: {v.quantityAvailable}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={it.quantity}
                  onChange={(e) =>
                    setMItems((prev) =>
                      prev.map((r, rIdx) =>
                        rIdx === idx ? { ...r, quantity: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
                <input
                  type="number"
                  min={0}
                  value={it.unitPriceBdt}
                  onChange={(e) =>
                    setMItems((prev) =>
                      prev.map((r, rIdx) =>
                        rIdx === idx ? { ...r, unitPriceBdt: Number(e.target.value) } : r,
                      ),
                    )
                  }
                  className="col-span-3 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setMItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))}
                  className="col-span-1 flex justify-center text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-600">Delivery Charge (৳)</span>
              <input
                type="number"
                min={0}
                value={mDeliveryBdt}
                onChange={(e) => setMDeliveryBdt(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-600">Discount (৳)</span>
              <input
                type="number"
                min={0}
                value={mDiscountBdt}
                onChange={(e) => setMDiscountBdt(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
            <label className="block">
              <span className="mb-1 block font-semibold text-slate-600">Advance Paid (৳)</span>
              <input
                type="number"
                min={0}
                value={mAdvanceBdt}
                onChange={(e) => setMAdvanceBdt(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </label>
          </div>

          <input
            value={mNote}
            onChange={(e) => setMNote(e.target.value)}
            placeholder="Courier / Packing Note (optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />

          <div className="flex items-center justify-between rounded-xl bg-slate-900 p-4 text-white">
            <div>
              <p className="text-[11px] text-slate-400">Grand Total</p>
              <p className="font-mono text-lg font-extrabold">৳{manualTotalBdt.toLocaleString('en-IN')}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-teal-300">Collectible COD</p>
              <p className="font-mono text-lg font-extrabold text-teal-400">
                ৳{manualCodBdt.toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowManual(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-5 py-2 font-semibold text-white hover:bg-teal-700"
            >
              Create Order
            </button>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Order Detail, Customer 360 & Inline Edit Drawer */}
      <SlideOver
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={detailOrder ? `${detailOrder.orderNumber} — ${detailOrder.customerName}` : ''}
        subtitle={
          detailOrder
            ? `${detailOrder.normalizedPhone} · ${detailOrder.source} · ${new Date(detailOrder.createdAt).toLocaleString()}`
            : ''
        }
        width="2xl"
      >
        {detailOrder && (
          <div className="space-y-4 text-xs">
            {/* Drawer Sub-Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex gap-1.5">
                {(
                  [
                    ['OVERVIEW', 'Overview & Call Log'],
                    ['CUSTOMER', t.orders.customer360],
                    ['EDIT', t.orders.editOrder],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`rounded-lg px-3 py-1.5 font-bold ${
                      detailTab === key
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => copyWhatsAppSummary(detailOrder)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" /> WhatsApp Copy
              </button>
            </div>

            {detailTab === 'OVERVIEW' && (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">Status &amp; Courier</p>
                    <div className="mt-1 flex items-center gap-2">
                      <StatusBadge status={detailOrder.status} />
                      <StatusBadge status={detailOrder.fraudStatus} />
                    </div>
                    <p className="mt-2 text-slate-700">{detailOrder.customerAddress}</p>
                    {detailOrder.shipment?.trackingCode && (
                      <p className="mt-1 font-mono font-bold text-teal-700">
                        {detailOrder.shipment.provider}: {detailOrder.shipment.trackingCode}
                      </p>
                    )}
                  </div>
                  <div className="text-right font-mono">
                    <p className="text-[11px] text-slate-500">Order Financials</p>
                    <p className="mt-1 text-lg font-extrabold text-slate-900">
                      Total: {formatBdt(detailOrder.totalPoisha)}
                    </p>
                    <p className="text-slate-600">
                      Advance: {formatBdt(detailOrder.advancePaidPoisha)} · Delivery:{' '}
                      {formatBdt(detailOrder.deliveryChargePoisha)}
                    </p>
                    <p className="font-bold text-teal-700">
                      COD Payable: {formatBdt(detailOrder.codAmountPoisha)}
                    </p>
                  </div>
                </div>

                {/* Quick Status Transitions */}
                <div className="flex flex-wrap gap-2">
                  {(['CONFIRMED', 'PACKING', 'FOLLOW_UP', 'CANCELLED'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => changeStatus(detailOrder.id, st)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Mark {st}
                    </button>
                  ))}
                  {!detailOrder.shipment?.trackingCode && (
                    <button
                      type="button"
                      onClick={() => setDispatchOrder(detailOrder)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
                    >
                      <Truck className="h-3.5 w-3.5" /> Dispatch Courier
                    </button>
                  )}
                </div>

                {/* Items List */}
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="mb-2 font-bold text-slate-900">Line Items</p>
                  <div className="divide-y divide-slate-100">
                    {detailOrder.items.map((it) => (
                      <div key={it.id} className="flex items-center justify-between py-2">
                        <div>
                          <p className="font-semibold text-slate-900">{it.title}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {it.sku} {it.variantLabel ? `· ${it.variantLabel}` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono">
                          <span className="text-slate-500">
                            {formatBdt(it.unitPricePoisha)} × {it.quantity} ={' '}
                          </span>
                          <strong className="text-slate-900">{formatBdt(it.lineTotalPoisha)}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Moderator Call Tag & Note Logger */}
                <form onSubmit={handleAddNote} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="flex items-center gap-1.5 font-bold text-slate-900">
                    <MessageSquarePlus className="h-4 w-4 text-teal-600" />
                    Log Moderator Call Note
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CALL_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setCallTag(tag)}
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          callTag === tag
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 bg-white text-slate-600'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="Write call feedback (e.g., Customer asked for afternoon delivery)..."
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700"
                    >
                      Save Note
                    </button>
                  </div>
                </form>

                {/* Notes Timeline */}
                {detailOrder.notes && detailOrder.notes.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-bold text-slate-900">Moderator Call Timeline</p>
                    {detailOrder.notes.map((n) => (
                      <div key={n.id} className="rounded-lg border border-slate-100 bg-white p-3">
                        <div className="flex items-center justify-between">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                            {n.callTag || 'NOTE'}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {n.author?.fullName || 'System'} · {new Date(n.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1.5 text-slate-700">{n.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'CUSTOMER' && customerProfile && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Repeat Orders</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                      {customerProfile.stats.totalOrders}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Lifetime Spend</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-teal-700">
                      {formatBdt(customerProfile.stats.lifetimeSpendPoisha)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">Local Delivery %</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-slate-900">
                      {customerProfile.stats.businessDeliveryRatePct ?? 'N/A'}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 p-3">
                    <p className="text-[11px] text-slate-500">BDCourier Rate</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-indigo-700">
                      {customerProfile.fraudCache?.successRatePct ?? 'N/A'}%
                    </p>
                  </div>
                </div>

                {/* BDCourier Courier-by-Courier Breakdown */}
                {customerProfile.fraudCache?.rawCourierData && (
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-bold text-slate-900">BDCourier Cross-Courier Ratio</span>
                      <button
                        type="button"
                        onClick={() => runFraudCheck(detailOrder.normalizedPhone)}
                        className="text-[11px] font-semibold text-teal-700 hover:underline"
                      >
                        Refresh Live Score
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {Object.entries(customerProfile.fraudCache.rawCourierData)
                        .filter(([k, v]) => k !== 'summary' && v && typeof v === 'object')
                        .map(([courier, stats]) => {
                          const total = Number(stats.total_parcel ?? stats.total_parcels ?? stats.total ?? 0);
                          const ok = Number(stats.success_parcel ?? stats.total_delivered ?? stats.delivered ?? 0);
                          if (total === 0) return null;
                          const pct = Math.round((ok / total) * 100);
                          return (
                            <div key={courier} className="rounded-lg bg-slate-50 p-2.5">
                              <div className="flex justify-between font-mono text-[11px]">
                                <span className="font-bold uppercase text-slate-800">{courier}</span>
                                <span>
                                  {ok}/{total} ({pct}%)
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={pct >= 75 ? 'h-full bg-teal-600' : 'h-full bg-rose-500'}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                  <div>
                    <p className="font-bold text-rose-900">
                      {customerProfile.blacklistMatches.length > 0
                        ? `Blacklisted (${customerProfile.blacklistMatches.length} entry)`
                        : 'Not on Fraud Blacklist'}
                    </p>
                    <p className="text-[11px] text-rose-700">
                      Also has {customerProfile.stats.otherBusinessesOrderCount} order(s) in sister businesses.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleBlacklistCustomer(detailOrder.normalizedPhone, detailOrder.customerName)
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                  >
                    <Ban className="h-3.5 w-3.5" /> Blacklist Phone
                  </button>
                </div>

                <div>
                  <p className="mb-2 font-bold text-slate-900">Order History in This Business</p>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {customerProfile.orders.map((ord) => (
                      <div key={ord.id} className="flex items-center justify-between px-3 py-2">
                        <div>
                          <span className="font-mono font-bold text-slate-800">{ord.orderNumber}</span>
                          <span className="ml-2 text-slate-500">
                            {ord.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={ord.status} />
                          <span className="font-mono font-bold">{formatBdt(ord.totalPoisha)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'EDIT' && (
              <form onSubmit={handleSaveOrderEdit} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">Customer Name</span>
                    <input
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-700">Customer Phone</span>
                    <input
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block font-semibold text-slate-700">Delivery Address</span>
                  <textarea
                    required
                    rows={2}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 flex items-center gap-1 font-semibold text-slate-700">
                    <UserCheck className="h-3.5 w-3.5" /> Assigned Sales Moderator
                  </span>
                  <select
                    value={editAssignedTo}
                    onChange={(e) => setEditAssignedTo(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">Unassigned</option>
                    {staff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.role})
                      </option>
                    ))}
                  </select>
                </label>

                {!detailOrder.stockDeducted ? (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Upsell / Edit Order Items</span>
                      <button
                        type="button"
                        onClick={() => {
                          const first = variants[0];
                          if (!first) return;
                          setEditItems((prev) => [
                            ...prev,
                            {
                              variantId: first.id,
                              sku: first.sku,
                              title: first.product.name,
                              variantLabel: first.variantName,
                              quantity: 1,
                              unitPriceBdt: poishaToBdt(first.retailPricePoisha),
                            },
                          ]);
                        }}
                        className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        + Add Upsell SKU
                      </button>
                    </div>
                    {editItems.map((it, idx) => (
                      <div key={idx} className="grid grid-cols-12 items-center gap-2">
                        <input
                          value={it.title}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, title: e.target.value } : r,
                              ),
                            )
                          }
                          className="col-span-6 rounded border border-slate-300 bg-white px-2 py-1.5"
                        />
                        <input
                          type="number"
                          min={1}
                          value={it.quantity}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, quantity: Number(e.target.value) } : r,
                              ),
                            )
                          }
                          className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                        <input
                          type="number"
                          min={0}
                          value={it.unitPriceBdt}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, unitPriceBdt: Number(e.target.value) } : r,
                              ),
                            )
                          }
                          className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                          }
                          className="col-span-1 flex justify-center text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-800">
                    Stock has already been physically deducted for courier dispatch — line items are locked.
                  </p>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Delivery (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editDeliveryBdt}
                      onChange={(e) => setEditDeliveryBdt(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Discount (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editDiscountBdt}
                      onChange={(e) => setEditDiscountBdt(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold text-slate-600">Advance Paid (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={editAdvanceBdt}
                      onChange={(e) => setEditAdvanceBdt(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                    />
                  </label>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-teal-600 px-5 py-2 font-semibold text-white hover:bg-teal-700"
                  >
                    Save Order Changes
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </SlideOver>

      {/* Modal 1: Single Courier Dispatch */}
      <Modal
        open={Boolean(dispatchOrder)}
        onClose={() => setDispatchOrder(null)}
        title={dispatchOrder ? `Dispatch ${dispatchOrder.orderNumber}` : ''}
        subtitle={
          dispatchOrder
            ? `${dispatchOrder.customerName} · ${dispatchOrder.normalizedPhone} · COD ${formatBdt(dispatchOrder.codAmountPoisha)}`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleSingleDispatch} className="space-y-3 text-xs">
          <select
            value={dProvider}
            onChange={(e) => setDProvider(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
          >
            <option value="STEADFAST">Steadfast Courier</option>
            <option value="PATHAO">Pathao Courier</option>
            <option value="REDX">RedX Courier</option>
            <option value="MANUAL">Manual / Own Rider</option>
          </select>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">
              Estimated Courier Delivery Fee (৳)
            </span>
            <input
              type="number"
              min={0}
              value={dFeeBdt}
              onChange={(e) => setDFeeBdt(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDispatchOrder(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white"
            >
              Book &amp; Deduct Stock
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Bulk Courier Dispatch */}
      <Modal
        open={bulkDispatchOpen}
        onClose={() => setBulkDispatchOpen(false)}
        title={`Bulk Dispatch ${selectedIds.length} Order(s)`}
        subtitle="Books parcels and executes atomic FEFO/FIFO physical stock deduction"
        size="sm"
      >
        <form onSubmit={handleBulkDispatch} className="space-y-3 text-xs">
          <select
            value={bulkProvider}
            onChange={(e) => setBulkProvider(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
          >
            <option value="STEADFAST">Steadfast Courier</option>
            <option value="PATHAO">Pathao Courier</option>
            <option value="REDX">RedX Courier</option>
            <option value="MANUAL">Manual / Own Rider</option>
          </select>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">
              Default Delivery Fee Per Parcel (৳)
            </span>
            <input
              type="number"
              min={0}
              value={bulkFeeBdt}
              onChange={(e) => setBulkFeeBdt(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBulkDispatchOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={bulkBusy}
              className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              {bulkBusy ? 'Dispatching...' : `Dispatch ${selectedIds.length} Orders`}
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Modal: Batch 4x6 Bangla Thermal Stickers & Warehouse Picklist */}
      {printPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 print:static print:block print:bg-white print:p-0">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl print:max-h-none print:rounded-none print:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4 no-print">
              <div className="flex gap-2 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setPrintMode('STICKERS')}
                  className={`rounded-lg px-3 py-1.5 ${
                    printMode === 'STICKERS' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  4×6 Thermal Stickers ({printPayload.orders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('PICKLIST')}
                  className={`rounded-lg px-3 py-1.5 ${
                    printMode === 'PICKLIST' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Warehouse Picklist ({printPayload.pickItems.length} SKUs)
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPrintPayload(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-1.5 text-xs font-semibold text-white"
                >
                  <Printer className="h-4 w-4" /> Print Now
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 print:overflow-visible print:p-0">
              {printMode === 'PICKLIST' ? (
                <div>
                  <div className="mb-4 border-b-2 border-slate-900 pb-3">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {printPayload.business.name} — Warehouse Batch Picklist
                    </h3>
                    <p className="text-xs text-slate-500">
                      {printPayload.orders.length} Orders · Generated{' '}
                      {new Date(printPayload.generatedAt).toLocaleString()} (Bundles auto-expanded)
                    </p>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-300 text-slate-600">
                      <tr>
                        <th className="py-2 pr-3">SKU</th>
                        <th className="py-2 pr-3">Product / Variant</th>
                        <th className="py-2 pr-3">Orders</th>
                        <th className="py-2 text-right">Pick Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {printPayload.pickItems.map((pk) => (
                        <tr key={pk.sku}>
                          <td className="py-2 pr-3 font-mono font-bold">{pk.sku}</td>
                          <td className="py-2 pr-3">
                            <strong>{pk.productName}</strong> ({pk.variantName})
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">
                            {pk.orderNumbers.join(', ')}
                          </td>
                          <td className="py-2 text-right font-mono text-base font-extrabold">
                            {pk.totalQty}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 print:block">
                  {printPayload.orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="print-sticker-4x6 rounded-xl border-2 border-slate-900 bg-white p-4"
                    >
                      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase text-slate-600">
                            {printPayload.business.name}
                          </p>
                          <h4 className="font-mono text-base font-extrabold text-slate-900">
                            {ord.orderNumber}
                          </h4>
                        </div>
                        <span className="rounded bg-slate-900 px-2 py-1 font-mono text-xs font-extrabold text-white">
                          COD: {formatBdt(ord.codAmountPoisha)}
                        </span>
                      </div>
                      {ord.shipment?.trackingCode && (
                        <p className="mt-1.5 font-mono text-xs font-bold text-slate-800">
                          {ord.shipment.provider} · {ord.shipment.trackingCode}
                        </p>
                      )}
                      <div className="my-3 text-sm">
                        <p className="font-extrabold text-slate-900">{ord.customerName}</p>
                        <p className="font-mono font-bold text-slate-800">{ord.normalizedPhone}</p>
                        <p className="mt-1 text-xs leading-snug text-slate-700">
                          {ord.customerAddress}
                        </p>
                      </div>
                      <div className="border-t border-dashed border-slate-400 pt-2 text-xs">
                        {ord.items.map((it) => (
                          <div key={it.id} className="flex justify-between py-0.5">
                            <span>
                              {it.title} × {it.quantity}
                            </span>
                            <span className="font-mono font-semibold">
                              {formatBdt(it.lineTotalPoisha)}
                            </span>
                          </div>
                        ))}
                        <div className="mt-2 flex justify-between border-t border-slate-900 pt-1.5 text-sm font-extrabold">
                          <span>Total</span>
                          <span className="font-mono">{formatBdt(ord.totalPoisha)}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
