'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Ban,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  MessageCircle,
  MessageSquarePlus,
  PackageCheck,
  Phone,
  Plus,
  PlusCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Wallet,
  MoreHorizontal,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BD_DISTRICTS,
  BusinessOperationalSettings,
  DEFAULT_OPERATIONAL_SETTINGS,
  ProductDeliveryRates,
  buildWhatsAppUrl,
  calculateParcelWeightGrams,
  calculateShippingChargeBdt,
  formatBdt,
  getCancelReasonLabel,
  getUpazilasForDistrict,
  parseOperationalSettings,
  parseSmartOrderText,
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
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  SlideOver,
  StatusBadge,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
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
  district?: string | null;
  upazila?: string | null;
  customerNote?: string | null;
  subtotalPoisha: string;
  deliveryChargePoisha: string;
  discountPoisha: string;
  couponCode?: string | null;
  advancePaidPoisha: string;
  totalPoisha: string;
  codAmountPoisha: string;
  parcelWeightGrams?: number | null;
  paymentMethod: string;
  paymentStatus: string;
  transactionId?: string | null;
  cancelReasonCode?: string | null;
  cancelReasonNote?: string | null;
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
  cachedFraud?: {
    totalParcels: number;
    totalDelivered: number;
    totalCancelled: number;
    successRatePct: number | null;
    blacklisted: boolean;
    blacklistReason?: string | null;
  } | null;
  shipment?: {
    id: string;
    provider: string;
    trackingCode?: string | null;
    trackingUrl?: string | null;
    status: string;
  } | null;
  refunds?: Array<{
    id: string;
    refundDate: string;
    amountPoisha: string;
    paymentAccountCode: string;
    reason: string;
    referenceNo?: string | null;
  }>;
  parentOrder?: {
    id: string;
    orderNumber: string;
    status: string;
    totalPoisha: string;
  } | null;
  exchangeOrders?: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalPoisha: string;
    createdAt: string;
  }>;
}

interface VariantOption {
  id: string;
  sku: string;
  variantName: string;
  retailPricePoisha: string;
  weightGrams?: number | null;
  quantityAvailable: number;
  product: {
    id: string;
    name: string;
    deliveryRates?: ProductDeliveryRates | null;
  };
}

interface OpsAnalyticsData {
  windowDays: number;
  totalOrders: number;
  cancelledCount: number;
  cancelReasons: Array<{
    code: string;
    labelEn: string;
    labelBn: string;
    count: number;
    sharePct: number;
  }>;
  moderatorPerformance: Array<{
    userId: string;
    fullName: string;
    totalAssigned: number;
    confirmedCount: number;
    deliveredCount: number;
    returnedCount: number;
    cancelledCount: number;
    deliveredRevenuePoisha: string;
    confirmRatePct: number;
    deliveryRatePct: number;
  }>;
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
  business: {
    name: string;
    phone?: string | null;
    address?: string | null;
    invoicePrefix: string;
  };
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

const CALL_TAGS = [
  'CONFIRMED',
  'NO_ANSWER',
  'SWITCHED_OFF',
  'RESCHEDULE',
  'FAKE',
] as const;

export function OrdersClient({ businessId }: { businessId: string }) {
  const { locale, t } = useLocale();
  const urlSearchParams = useSearchParams();

  const [tab, setTab] = useState<'ORDERS' | 'ABANDONED' | 'OPS_INSIGHTS'>('ORDERS');
  const [businessName, setBusinessName] = useState('Biznex Store');
  const [opSettings, setOpSettings] = useState<BusinessOperationalSettings>(
    DEFAULT_OPERATIONAL_SETTINGS,
  );
  const [opsAnalytics, setOpsAnalytics] = useState<OpsAnalyticsData | null>(null);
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
  const [productFilter, setProductFilter] = useState('ALL');
  const [assignedFilter, setAssignedFilter] = useState('ALL');

  // P1 Order Refund & Exchange Modals
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundAmountBdt, setRefundAmountBdt] = useState('');
  const [refundPayAcct, setRefundPayAcct] = useState('1020');
  const [refundReason, setRefundReason] = useState('');
  const [refundRefNo, setRefundRefNo] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);

  const [exchangeModalOpen, setExchangeModalOpen] = useState(false);
  const [exchangeItems, setExchangeItems] = useState<EditableItem[]>([]);
  const [exchangeDeliveryBdt, setExchangeDeliveryBdt] = useState(0);
  const [exchangeReason, setExchangeReason] = useState('');
  const [exchangeQueueQc, setExchangeQueueQc] = useState(true);
  const [exchangeBusy, setExchangeBusy] = useState(false);
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [courierFilter, setCourierFilter] = useState('ALL');
  const [search, setSearch] = useState(urlSearchParams.get('search') || '');
  const [syncingCouriers, setSyncingCouriers] = useState(false);
  const [batchFraudBusy, setBatchFraudBusy] = useState(false);
  const [confirmBusyId, setConfirmBusyId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelOrderTarget | null>(null);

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

  // Manual Order SlideOver (Multi-item + Smart WhatsApp Paste Parser + Customer preview)
  const [showManual, setShowManual] = useState(() => urlSearchParams.get('new') === '1');
  const [smartPasteText, setSmartPasteText] = useState('');
  const [mSource, setMSource] = useState('WHATSAPP');
  const [mName, setMName] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mAddress, setMAddress] = useState('');
  const [mDistrict, setMDistrict] = useState('Dhaka');
  const [mUpazila, setMUpazila] = useState('Dhaka Metro');
  const [mPaymentMethod, setMPaymentMethod] = useState('COD');
  const [mTransactionId, setMTransactionId] = useState('');
  const [mCouponCode, setMCouponCode] = useState('');
  const [mWeightGrams, setMWeightGrams] = useState(500);
  const [mDeliveryBdt, setMDeliveryBdt] = useState(80);
  const [mDiscountBdt, setMDiscountBdt] = useState(0);
  const [mAdvanceBdt, setMAdvanceBdt] = useState(0);
  const [mNote, setMNote] = useState('');
  const [mItems, setMItems] = useState<EditableItem[]>([]);
  const [mPhonePreview, setMPhonePreview] = useState<CustomerProfile | null>(null);

  // Order Detail SlideOver
  const [detailOrder, setDetailOrder] = useState<OrderRow | null>(null);
  const [detailTab, setDetailTab] = useState<'OVERVIEW' | 'CUSTOMER' | 'EDIT'>(
    'OVERVIEW',
  );
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [callTag, setCallTag] = useState<string>('CONFIRMED');
  const [noteContent, setNoteContent] = useState('');

  // Edit Order tab state
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editDistrict, setEditDistrict] = useState('');
  const [editUpazila, setEditUpazila] = useState('');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editDeliveryBdt, setEditDeliveryBdt] = useState(0);
  const [editDiscountBdt, setEditDiscountBdt] = useState(0);
  const [editAdvanceBdt, setEditAdvanceBdt] = useState(0);
  const [editPaymentStatus, setEditPaymentStatus] = useState('UNPAID');
  const [editTransactionId, setEditTransactionId] = useState('');
  const [editCouponCode, setEditCouponCode] = useState('');
  const [editWeightGrams, setEditWeightGrams] = useState(500);
  const [editItems, setEditItems] = useState<EditableItem[]>([]);

  const productFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of variants) {
      if (v.product?.id) map.set(v.product.id, v.product.name);
    }
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [variants]);

  function recomputeManualShippingAndWeight(
    nextDistrict: string,
    nextUpazila: string,
    nextItems: EditableItem[],
    settingsOverride = opSettings,
  ) {
    const subtotal = nextItems.reduce((s, i) => s + i.unitPriceBdt * i.quantity, 0);
    const shipping = calculateShippingChargeBdt({
      district: nextDistrict,
      upazila: nextUpazila,
      subtotalBdt: subtotal,
      items: nextItems.map((it) => {
        const matched = variants.find((v) => v.id === it.variantId || v.sku === it.sku);
        return { deliveryRates: matched?.product?.deliveryRates ?? null };
      }),
      businessDefaults: {
        defaultInsideDhakaBdt: settingsOverride.defaultInsideDhakaBdt,
        defaultSubDhakaBdt: settingsOverride.defaultSubDhakaBdt,
        defaultOutsideDhakaBdt: settingsOverride.defaultOutsideDhakaBdt,
        freeShippingMinOrderBdt: settingsOverride.freeShippingMinOrderBdt,
      },
    });
    setMDeliveryBdt(shipping.chargeBdt);

    const w = calculateParcelWeightGrams(
      nextItems.map((it) => {
        const matched = variants.find((v) => v.id === it.variantId || v.sku === it.sku);
        return { weightGrams: matched?.weightGrams ?? null, quantity: it.quantity };
      }),
    );
    setMWeightGrams(w);
  }

  async function load(targetPage = page) {
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        status: statusFilter,
        source: sourceFilter,
        fraudStatus: fraudFilter,
        dateFilter,
        productId: productFilter,
        assignedToId: assignedFilter,
        paymentStatus: paymentStatusFilter,
        courierProvider: courierFilter,
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const [ordRes, abRes, varRes, stRes, bizRes] = await Promise.all([
        apiRequest<{
          items: OrderRow[];
          total: number;
          funnelCounts: Record<string, number>;
        }>(`/businesses/${businessId}/orders?${qs.toString()}`),
        apiRequest<AbandonedRow[]>(`/businesses/${businessId}/orders/abandoned`),
        apiRequest<VariantOption[]>(`/businesses/${businessId}/catalog/variants/search`),
        apiRequest<StaffOption[]>(`/businesses/${businessId}/staff`).catch(() => []),
        apiRequest<{ name: string; operationalSettings?: BusinessOperationalSettings }>(
          `/businesses/${businessId}`,
        ).catch(() => null),
      ]);
      setOrders(ordRes.items);
      setTotalOrders(ordRes.total || ordRes.items.length);
      setFunnelCounts(ordRes.funnelCounts || {});
      setAbandoned(abRes);
      setVariants(varRes);
      setStaff(stRes);
      if (bizRes) {
        setBusinessName(bizRes.name);
        const parsedSettings = parseOperationalSettings(bizRes.operationalSettings);
        setOpSettings(parsedSettings);
        setDProvider(parsedSettings.defaultCourier);
        setBulkProvider(parsedSettings.defaultCourier);
      }
      if (mItems.length === 0 && varRes[0]) {
        const firstItems: EditableItem[] = [
          {
            variantId: varRes[0].id,
            sku: varRes[0].sku,
            title: varRes[0].product.name,
            variantLabel: varRes[0].variantName,
            quantity: 1,
            unitPriceBdt: poishaToBdt(varRes[0].retailPricePoisha),
          },
        ];
        setMItems(firstItems);
        setMWeightGrams(varRes[0].weightGrams ?? 500);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load orders');
    }
  }

  async function loadOpsAnalytics() {
    try {
      const res = await apiRequest<OpsAnalyticsData>(
        `/businesses/${businessId}/orders/analytics/ops?days=30`,
      );
      setOpsAnalytics(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load ops insights');
    }
  }

  useEffect(() => {
    load(page);
  }, [
    businessId,
    page,
    statusFilter,
    sourceFilter,
    fraudFilter,
    dateFilter,
    productFilter,
    assignedFilter,
    paymentStatusFilter,
    courierFilter,
  ]);

  useEffect(() => {
    if (tab === 'OPS_INSIGHTS') {
      loadOpsAnalytics();
    }
  }, [tab, businessId]);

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

  async function openOrderDetail(
    o: OrderRow,
    initialTab: 'OVERVIEW' | 'CUSTOMER' | 'EDIT' = 'OVERVIEW',
  ) {
    setDetailTab(initialTab);
    try {
      const full = await apiRequest<OrderRow>(`/businesses/${businessId}/orders/${o.id}`);
      setDetailOrder(full);
      setEditName(full.customerName);
      setEditPhone(full.customerPhone);
      setEditAddress(full.customerAddress);
      setEditDistrict(full.district || '');
      setEditUpazila(full.upazila || '');
      setEditAssignedTo(full.assignedToId || '');
      setEditDeliveryBdt(poishaToBdt(full.deliveryChargePoisha));
      setEditDiscountBdt(poishaToBdt(full.discountPoisha));
      setEditAdvanceBdt(poishaToBdt(full.advancePaidPoisha));
      setEditPaymentStatus(full.paymentStatus || 'UNPAID');
      setEditTransactionId(full.transactionId || '');
      setEditCouponCode(full.couponCode || '');
      setEditWeightGrams(full.parcelWeightGrams || 500);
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

  function openRefundModal() {
    if (!detailOrder) return;
    const defaultBdt =
      BigInt(detailOrder.advancePaidPoisha) > 0n
        ? poishaToBdt(detailOrder.advancePaidPoisha)
        : poishaToBdt(detailOrder.totalPoisha);
    setRefundAmountBdt(String(defaultBdt));
    setRefundReason('');
    setRefundRefNo('');
    setRefundModalOpen(true);
  }

  async function handleSubmitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!detailOrder) return;
    setRefundBusy(true);
    try {
      await apiRequest(`/businesses/${businessId}/orders/${detailOrder.id}/refunds`, {
        method: 'POST',
        body: {
          amountBdt: Number(refundAmountBdt),
          paymentAccountCode: refundPayAcct,
          reason: refundReason,
          referenceNo: refundRefNo || undefined,
        },
      });
      toast.success('Customer refund posted to GL');
      setRefundModalOpen(false);
      await openOrderDetail(detailOrder, 'OVERVIEW');
      await load(page);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setRefundBusy(false);
    }
  }

  function openExchangeModal() {
    if (!detailOrder) return;
    setExchangeItems(
      detailOrder.items.map((it) => ({
        variantId: it.variantId || undefined,
        sku: it.sku,
        title: it.title,
        variantLabel: it.variantLabel || undefined,
        quantity: it.quantity,
        unitPriceBdt: poishaToBdt(it.unitPricePoisha),
      })),
    );
    setExchangeDeliveryBdt(0);
    setExchangeReason('');
    setExchangeQueueQc(true);
    setExchangeModalOpen(true);
  }

  async function handleSubmitExchange(e: React.FormEvent) {
    e.preventDefault();
    if (!detailOrder || exchangeItems.length === 0) return;
    setExchangeBusy(true);
    try {
      const res = await apiRequest<{
        exchangeOrder: { orderNumber: string };
        returnInspectionQueued: boolean;
      }>(`/businesses/${businessId}/orders/${detailOrder.id}/exchange`, {
        method: 'POST',
        body: {
          items: exchangeItems.map((i) => ({
            variantId: i.variantId,
            sku: i.sku,
            title: i.title,
            variantLabel: i.variantLabel,
            quantity: Number(i.quantity),
            unitPriceBdt: Number(i.unitPriceBdt),
          })),
          deliveryChargeBdt: Number(exchangeDeliveryBdt || 0),
          reason: exchangeReason || undefined,
          queueReturnInspection: exchangeQueueQc,
        },
      });
      toast.success(
        `Exchange order ${res.exchangeOrder.orderNumber} created${
          res.returnInspectionQueued ? ' & warehouse return QC queued' : ''
        }`,
      );
      setExchangeModalOpen(false);
      await openOrderDetail(detailOrder, 'OVERVIEW');
      await load(page);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Exchange creation failed');
    } finally {
      setExchangeBusy(false);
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
          district: mDistrict || undefined,
          upazila: mUpazila || undefined,
          paymentMethod: mPaymentMethod,
          transactionId: mTransactionId || undefined,
          couponCode: mCouponCode || undefined,
          parcelWeightGrams: Number(mWeightGrams) || undefined,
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
      setMTransactionId('');
      setMCouponCode('');
      await load(1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Order creation failed');
    }
  }

  async function changeStatus(
    orderId: string,
    status: string,
    extra?: { cancelReasonCode?: string; cancelReasonNote?: string },
  ) {
    try {
      await apiRequest(`/businesses/${businessId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status, ...extra },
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

  async function confirmAndDispatchOrder(
    o: OrderRow,
    provider?: 'STEADFAST' | 'PATHAO' | 'REDX' | 'MANUAL',
    skipCourierBooking = false,
  ) {
    setConfirmBusyId(o.id);
    try {
      const res = await apiRequest<{
        courierBooked: boolean;
        warning?: string | null;
        shipment?: { provider: string; trackingCode?: string | null } | null;
      }>(`/businesses/${businessId}/orders/${o.id}/confirm-and-dispatch`, {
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
        toast.warning(`${o.orderNumber} confirmed — courier not booked: ${res.warning}`);
      } else {
        toast.success(`${o.orderNumber} confirmed`);
      }
      if (detailOrder?.id === o.id) {
        await openOrderDetail(o, detailTab);
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Confirm & dispatch failed');
    } finally {
      setConfirmBusyId(null);
    }
  }

  async function handleSyncAllCouriers() {
    setSyncingCouriers(true);
    try {
      const res = await apiRequest<{
        totalChecked: number;
        updatedCount: number;
        skippedCount: number;
        failedCount: number;
      }>(`/businesses/${businessId}/couriers/sync-all`, { method: 'POST' });
      toast.success(
        `Synced ${res.totalChecked} parcel(s): ${res.updatedCount} updated${
          res.failedCount ? `, ${res.failedCount} failed` : ''
        }`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Courier sync failed');
    } finally {
      setSyncingCouriers(false);
    }
  }

  async function handleBatchFraudCheck() {
    const phones = [
      ...new Set(orders.map((o) => o.normalizedPhone).filter(Boolean)),
    ].slice(0, 25);
    if (phones.length === 0) return;
    setBatchFraudBusy(true);
    try {
      const res = await apiRequest<{ checkedCount: number }>(
        `/businesses/${businessId}/couriers/fraud-check/batch`,
        { method: 'POST', body: { phones, force: false } },
      );
      toast.success(`Checked BDCourier score for ${res.checkedCount} phone(s)`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Batch fraud check failed');
    } finally {
      setBatchFraudBusy(false);
    }
  }

  async function runFraudCheck(phone: string) {
    try {
      const res = await apiRequest<{
        riskStatus: string;
        totalParcels: number;
        successRatePct: number | null;
        providerNote?: string | null;
      }>(
        `/businesses/${businessId}/couriers/fraud-check/${encodeURIComponent(phone)}?force=true`,
      );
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
      await apiRequest(`/fraud`, {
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
          district: editDistrict || undefined,
          upazila: editUpazila || undefined,
          assignedToId: editAssignedTo || null,
          deliveryChargeBdt: Number(editDeliveryBdt),
          discountBdt: Number(editDiscountBdt),
          advancePaidBdt: Number(editAdvanceBdt),
          paymentStatus: editPaymentStatus,
          transactionId: editTransactionId || undefined,
          couponCode: editCouponCode || undefined,
          parcelWeightGrams: Number(editWeightGrams) || undefined,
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
  const manualTotalBdt = Math.max(
    0,
    manualSubtotalBdt + (mDeliveryBdt || 0) - (mDiscountBdt || 0),
  );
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
              <Tabs
                value={tab}
                onValueChange={(v) =>
                  setTab(v as 'ORDERS' | 'ABANDONED' | 'OPS_INSIGHTS')
                }
              >
                <TabsList>
                  <TabsTrigger value="ORDERS">Orders ({totalOrders})</TabsTrigger>
                  <TabsTrigger value="ABANDONED">
                    Abandoned ({abandoned.filter((a) => a.status === 'NEW').length})
                  </TabsTrigger>
                  <TabsTrigger value="OPS_INSIGHTS">
                    <BarChart3 className="h-4 w-4" />
                    {t.orders.opsInsights}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                type="button"
                variant="outline"
                disabled={syncingCouriers}
                onClick={handleSyncAllCouriers}
              >
                <RefreshCw className={`h-4 w-4 ${syncingCouriers ? 'animate-spin' : ''}`} />
                {syncingCouriers ? 'Syncing...' : t.orders.syncAllCouriers}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={batchFraudBusy || orders.length === 0}
                onClick={handleBatchFraudCheck}
              >
                <ShieldCheck className="h-4 w-4 text-teal-600" />
                {batchFraudBusy ? 'Checking...' : t.orders.batchFraudCheck}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  exportToCsv(
                    'orders-export.csv',
                    [
                      'Order #',
                      'Date',
                      'Source',
                      'Status',
                      'Customer',
                      'Phone',
                      'Address',
                      'District',
                      'Fraud',
                      'Payment Status',
                      'TrxID',
                      'Total (BDT)',
                      'COD (BDT)',
                      'Tracking',
                    ],
                    orders.map((o) => [
                      o.orderNumber,
                      new Date(o.createdAt).toLocaleString(),
                      o.source,
                      o.status,
                      o.customerName,
                      o.normalizedPhone,
                      o.customerAddress,
                      o.district || '',
                      o.fraudStatus,
                      o.paymentStatus,
                      o.transactionId || '',
                      poishaToBdt(o.totalPoisha),
                      poishaToBdt(o.codAmountPoisha),
                      o.shipment?.trackingCode || '',
                    ]),
                  )
                }
              >
                <Download className="h-4 w-4" /> CSV
              </Button>
              <Button type="button" variant="brand" onClick={() => setShowManual(true)}>
                <PlusCircle className="h-4 w-4" />
                {t.orders.manualOrder}
              </Button>
            </>
          }
        />

        {tab === 'ORDERS' ? (
          <>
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
                  {s} {s !== 'ALL' && funnelCounts[s] ? `(${funnelCounts[s]})` : ''}
                </Button>
              ))}
            </div>

            {/* Search & Multi-Facet Filters */}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
              <div className="relative min-w-57.5 flex-1">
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
                  placeholder="Search Order #, Phone, Customer, Tracking..."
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
                  { value: 'PHONE', label: 'Phone Call' },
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
                triggerClassName="w-40"
              />
              <AppSelect
                value={productFilter}
                onValueChange={(v) => {
                  setPage(1);
                  setProductFilter(v);
                }}
                options={[
                  { value: 'ALL', label: 'All Products' },
                  ...productFilterOptions,
                ]}
                triggerClassName="w-44"
              />
              <AppSelect
                value={assignedFilter}
                onValueChange={(v) => {
                  setPage(1);
                  setAssignedFilter(v);
                }}
                options={[
                  { value: 'ALL', label: 'All Moderators' },
                  { value: 'UNASSIGNED', label: 'Unassigned Queue' },
                  ...staff.map((st) => ({ value: st.id, label: st.fullName })),
                ]}
                triggerClassName="w-44"
              />
              <AppSelect
                value={paymentStatusFilter}
                onValueChange={(v) => {
                  setPage(1);
                  setPaymentStatusFilter(v);
                }}
                options={[
                  { value: 'ALL', label: 'All Payments' },
                  { value: 'UNPAID', label: 'Unpaid' },
                  { value: 'PARTIAL', label: 'Partial' },
                  { value: 'PAID', label: 'Paid' },
                  { value: 'REFUNDED', label: 'Refunded' },
                ]}
                triggerClassName="w-40"
              />
              <AppSelect
                value={courierFilter}
                onValueChange={(v) => {
                  setPage(1);
                  setCourierFilter(v);
                }}
                options={[
                  { value: 'ALL', label: 'All Couriers' },
                  { value: 'STEADFAST', label: 'Steadfast' },
                  { value: 'PATHAO', label: 'Pathao' },
                  { value: 'REDX', label: 'RedX' },
                  { value: 'MANUAL', label: 'Manual Rider' },
                ]}
                triggerClassName="w-36"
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

            {/* High-Velocity Bulk Action Bar */}
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-400 bg-teal-950 px-4 py-3 text-sm text-white shadow-md">
                <span className="flex items-center gap-2 font-bold">
                  <CheckSquare className="h-4 w-4 text-teal-400" />
                  {selectedIds.length} order(s) selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={bulkBusy}
                    onClick={() => handleBulkStatus('CONFIRMED')}
                    className="bg-blue-600 text-white hover:bg-blue-500"
                  >
                    {t.orders.bulkConfirm}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={bulkBusy}
                    onClick={() => handleBulkStatus('PACKING')}
                    className="bg-indigo-600 text-white hover:bg-indigo-500"
                  >
                    Mark Packing
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="brand"
                    disabled={bulkBusy}
                    onClick={() => setBulkDispatchOpen(true)}
                  >
                    <Truck className="h-4 w-4" /> {t.orders.bulkDispatch}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openPicklistOrStickers(selectedIds, 'PICKLIST')}
                  >
                    <ClipboardList className="h-4 w-4" /> {t.orders.warehousePicklist}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => openPicklistOrStickers(selectedIds, 'STICKERS')}
                  >
                    <Printer className="h-4 w-4" /> {t.orders.bulkPrintStickers}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds([])}
                    className="text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    Clear
                  </Button>
                </div>
              </div>
            )}

            {/* Orders Table */}
            <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/60 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="w-10 px-3 py-3">
                      <Checkbox
                        checked={
                          orders.length > 0 && selectedIds.length === orders.length
                        }
                        onCheckedChange={() => toggleAllVisible()}
                        aria-label="Select all visible orders"
                      />
                    </th>
                    <th className="px-3 py-3 font-semibold">Order / Source</th>
                    <th className="px-3 py-3 font-semibold">Customer &amp; Address</th>
                    <th className="px-3 py-3 font-semibold">Fraud Guard</th>
                    <th className="px-3 py-3 font-semibold">Items</th>
                    <th className="px-3 py-3 text-right font-semibold">Total / COD</th>
                    <th className="px-3 py-3 font-semibold">Status / Courier</th>
                    <th className="px-3 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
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
                        className={`transition-colors hover:bg-muted/40 ${
                          selectedIds.includes(o.id)
                            ? 'bg-teal-50/40 dark:bg-teal-950/20'
                            : ''
                        }`}
                      >
                        <td className="px-3 py-3.5">
                          <Checkbox
                            checked={selectedIds.includes(o.id)}
                            onCheckedChange={() => toggleRow(o.id)}
                            aria-label={`Select order ${o.orderNumber}`}
                          />
                        </td>
                        <td
                          className="cursor-pointer px-3 py-3.5"
                          onClick={() => openOrderDetail(o, 'OVERVIEW')}
                        >
                          <p className="font-mono font-bold text-teal-800 hover:underline dark:text-teal-400">
                            {o.orderNumber}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            <Badge variant="secondary">{o.source}</Badge>
                            {o.isDuplicateFlagged && (
                              <Badge variant="warning">DUP 24h</Badge>
                            )}
                          </div>
                          {o.assignedTo && (
                            <span className="mt-1 block text-sm text-muted-foreground">
                              Mod: {o.assignedTo.fullName}
                            </span>
                          )}
                        </td>
                        <td className="max-w-64 px-3 py-3.5">
                          <p
                            className="cursor-pointer font-bold text-foreground hover:underline"
                            onClick={() => openOrderDetail(o, 'CUSTOMER')}
                          >
                            {o.customerName}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            <span
                              className="cursor-pointer font-mono text-foreground"
                              onClick={() => openOrderDetail(o, 'CUSTOMER')}
                            >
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
                            <Button asChild variant="ghost" size="icon-sm" title="Call customer">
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
                              <a
                                href={buildWhatsAppUrl(
                                  o.normalizedPhone,
                                  opSettings.whatsappTemplates.confirmBn,
                                  {
                                    name: o.customerName,
                                    orderNumber: o.orderNumber,
                                    total: poishaToBdt(o.totalPoisha),
                                    businessName,
                                  },
                                )}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                              </a>
                            </Button>
                          </div>
                          <p className="truncate text-sm text-muted-foreground">
                            {o.customerAddress}
                            {o.district ? ` (${o.district})` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex flex-col items-start gap-1">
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
                              <span className="text-sm text-muted-foreground">
                                {o.cachedFraud.totalDelivered}/{o.cachedFraud.totalParcels} delivered
                              </span>
                            )}
                            {o.cachedFraud?.blacklisted && (
                              <span className="text-sm font-semibold text-rose-600">
                                Blacklisted
                              </span>
                            )}
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              onClick={() => runFraudCheck(o.normalizedPhone)}
                              className="h-auto px-0 text-sm text-teal-700 dark:text-teal-400"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" /> Check BDCourier
                            </Button>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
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
                        <td className="px-3 py-3.5 text-right font-mono tabular-nums">
                          <p className="font-bold text-foreground">
                            {formatBdt(o.totalPoisha)}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            COD: {formatBdt(o.codAmountPoisha)}
                          </p>
                          <div className="mt-1 flex flex-wrap justify-end gap-1">
                            <Badge variant="outline">{o.paymentStatus}</Badge>
                            {o.transactionId && (
                              <Badge variant="secondary">{o.transactionId}</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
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
                        <td className="px-3 py-3.5 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {(o.status === 'PENDING' || o.status === 'FOLLOW_UP') && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="brand"
                                    disabled={confirmBusyId === o.id}
                                  >
                                    <CheckCircle2 className="h-4 w-4" />
                                    {t.orders.confirmAndBook}
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56">
                                  <DropdownMenuLabel>
                                    Default: {opSettings.defaultCourier}
                                  </DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => confirmAndDispatchOrder(o, 'STEADFAST')}
                                  >
                                    <Truck className="h-4 w-4 text-teal-600" />
                                    Confirm &amp; Book Steadfast
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => confirmAndDispatchOrder(o, 'PATHAO')}
                                  >
                                    <Truck className="h-4 w-4 text-indigo-600" />
                                    Confirm &amp; Book Pathao
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => confirmAndDispatchOrder(o, 'REDX')}
                                  >
                                    <Truck className="h-4 w-4 text-rose-600" />
                                    Confirm &amp; Book RedX
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() =>
                                      confirmAndDispatchOrder(o, undefined, true)
                                    }
                                  >
                                    <CheckCircle2 className="h-4 w-4" />
                                    Confirm Only (Manual Later)
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                            {(o.status === 'CONFIRMED' || o.status === 'PACKING') &&
                              !o.shipment?.trackingCode && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="brand"
                                  onClick={() => setDispatchOrder(o)}
                                >
                                  <Truck className="h-3.5 w-3.5" /> Dispatch
                                </Button>
                              )}
                            {o.status === 'DISPATCHED' && (
                              <>
                                <Button
                                  type="button"
                                  size="xs"
                                  onClick={() => changeStatus(o.id, 'DELIVERED')}
                                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                                >
                                  Delivered
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="destructive"
                                  onClick={() => changeStatus(o.id, 'RETURNED')}
                                >
                                  Returned
                                </Button>
                              </>
                            )}
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button type="button" variant="outline" size="icon-sm">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-52">
                                <DropdownMenuLabel>{o.orderNumber}</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => openOrderDetail(o, 'OVERVIEW')}
                                >
                                  <MessageSquarePlus className="h-4 w-4" />
                                  <span>Timeline &amp; Notes</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => openOrderDetail(o, 'EDIT')}
                                >
                                  <Edit3 className="h-4 w-4" />
                                  <span>Edit / Upsell / Assign</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => openOrderDetail(o, 'CUSTOMER')}
                                >
                                  <UserCheck className="h-4 w-4" />
                                  <span>Customer 360° Profile</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() =>
                                    openPicklistOrStickers([o.id], 'STICKERS')
                                  }
                                >
                                  <Printer className="h-4 w-4" />
                                  <span>Print 4×6 Thermal Sticker</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => runFraudCheck(o.normalizedPhone)}
                                >
                                  <ShieldCheck className="h-4 w-4 text-teal-600" />
                                  <span>Run BDCourier Check</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                {o.status !== 'CANCELLED' && o.status !== 'DELIVERED' && (
                                  <DropdownMenuItem
                                    onClick={() =>
                                      setCancelTarget({
                                        orderId: o.id,
                                        businessId,
                                        orderNumber: o.orderNumber,
                                        customerName: o.customerName,
                                        customerPhone: o.normalizedPhone,
                                      })
                                    }
                                    className="text-rose-600 focus:text-rose-600"
                                  >
                                    <Ban className="h-4 w-4" />
                                    <span>Cancel Order</span>
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Pagination Footer */}
              <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                <span>
                  Showing page <strong className="text-foreground">{page}</strong> of{' '}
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
          </>
        ) : tab === 'ABANDONED' ? (
          <div className="overflow-x-auto rounded-xl border border-border bg-card p-4 shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-sm uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 pr-3">Phone</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {abandoned.map((ab) => {
                  const waRecovery = buildWhatsAppUrl(
                    ab.phone,
                    opSettings.whatsappTemplates.abandonedBn,
                    {
                      name: ab.customerName || 'Sir/Madam',
                      businessName,
                      orderNumber: '',
                      total: '',
                    },
                  );
                  return (
                    <tr key={ab.id} className="hover:bg-muted/40">
                      <td className="py-3 pr-3 font-mono font-bold text-foreground">
                        {ab.phone}
                      </td>
                      <td className="py-3 pr-3 text-foreground">
                        {ab.customerName || 'Unknown'} · {ab.address || '-'}
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={ab.status} />
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button asChild variant="outline" size="sm">
                            <a href={`tel:${ab.phone}`}>
                              <Phone className="h-4 w-4 text-blue-600" /> Call
                            </a>
                          </Button>
                          <Button asChild variant="outline" size="sm">
                            <a href={waRecovery} target="_blank" rel="noreferrer">
                              <MessageCircle className="h-4 w-4 text-emerald-600" /> WhatsApp
                            </a>
                          </Button>
                          {ab.status !== 'CONVERTED' && (
                            <Button
                              type="button"
                              variant="brand"
                              size="sm"
                              onClick={() => convertAbandoned(ab.id)}
                            >
                              Convert to Order
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                30-day cancellation reason attribution &amp; moderator confirmation rates
              </p>
              <Button type="button" variant="outline" size="sm" onClick={loadOpsAnalytics}>
                <RefreshCw className="h-4 w-4" /> Refresh Insights
              </Button>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Cancellation Reasons Breakdown (Last 30 Days)
                </h3>
                {!opsAnalytics || opsAnalytics.cancelReasons.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No cancelled orders recorded in the last 30 days.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {opsAnalytics.cancelReasons.map((r) => (
                      <div key={r.code} className="space-y-1">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-semibold text-foreground">
                            {r.labelBn} ({r.labelEn})
                          </span>
                          <span className="font-mono font-bold text-foreground">
                            {r.count} ({r.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-rose-500"
                            style={{ width: `${Math.min(100, r.sharePct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card p-5 shadow-xs">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Moderator Performance Leaderboard (30 Days)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-sm uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Moderator</th>
                        <th className="py-2 pr-3 text-right">Assigned</th>
                        <th className="py-2 pr-3 text-right">Confirm %</th>
                        <th className="py-2 pr-3 text-right">Delivery %</th>
                        <th className="py-2 text-right">Delivered Rev</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {(opsAnalytics?.moderatorPerformance || []).map((m) => (
                        <tr key={m.userId}>
                          <td className="py-2.5 pr-3 font-semibold text-foreground">
                            {m.fullName}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono">
                            {m.totalAssigned}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold text-blue-700 dark:text-blue-400">
                            {m.confirmRatePct}%
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {m.deliveryRatePct}%
                          </td>
                          <td className="py-2.5 text-right font-mono font-bold">
                            {formatBdt(m.deliveredRevenuePoisha)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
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
        <form onSubmit={handleCreateManual} className="space-y-4 text-sm">
          {/* Smart WhatsApp / Messenger Paste-to-Order Parser */}
          <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 dark:border-teal-900 dark:bg-teal-950/30">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-teal-900 dark:text-teal-200">
                <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                Smart Paste-to-Order (Bangla / English WhatsApp)
              </span>
              <Badge variant="outline">
                Auto-detects Phone, Dhaka ৳70/৳120 &amp; SKU
              </Badge>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Textarea
                rows={2}
                value={smartPasteText}
                onChange={(e) => setSmartPasteText(e.target.value)}
                placeholder={
                  'Paste raw customer chat: e.g.\nনাম: রাশেদ করিম\nফোন: ০১৭১১-২২৩৩৪৪\nঠিকানা: উত্তরা সেক্টর ৭, ঢাকা'
                }
                className="min-h-15 flex-1 bg-background text-sm"
              />
              <Button
                type="button"
                variant="brand"
                className="shrink-0 self-end sm:self-stretch"
                onClick={() => {
                  const parsed = parseSmartOrderText(
                    smartPasteText,
                    variants.map((v) => ({
                      id: v.id,
                      sku: v.sku,
                      name: v.product.name,
                      variantName: v.variantName,
                    })),
                  );
                  if (parsed.customerName) setMName(parsed.customerName);
                  if (parsed.customerPhone) setMPhone(parsed.customerPhone);
                  if (parsed.customerAddress) setMAddress(parsed.customerAddress);
                  setMDeliveryBdt(parsed.deliveryChargeBdt);
                  if (parsed.matchedVariantId) {
                    const matched = variants.find(
                      (v) => v.id === parsed.matchedVariantId,
                    );
                    if (matched) {
                      setMItems([
                        {
                          variantId: matched.id,
                          sku: matched.sku,
                          title: matched.product.name,
                          variantLabel: matched.variantName,
                          quantity: parsed.quantity,
                          unitPriceBdt: poishaToBdt(matched.retailPricePoisha),
                        },
                      ]);
                    }
                  }
                  toast.success(
                    `Extracted (${parsed.confidence}): ${parsed.deliveryZone === 'DHAKA' ? 'Dhaka ৳70' : 'Outside Dhaka ৳120'}${
                      parsed.matchedLabel ? ` · Matched ${parsed.matchedLabel}` : ''
                    }`,
                  );
                }}
              >
                <Sparkles className="h-4 w-4" />
                Smart Extract
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">Order Source</Label>
              <AppSelect
                value={mSource}
                onValueChange={setMSource}
                options={[
                  { value: 'WHATSAPP', label: 'WhatsApp' },
                  { value: 'MESSENGER', label: 'Messenger' },
                  { value: 'FACEBOOK', label: 'Facebook Comment' },
                  { value: 'PHONE', label: 'Phone Call' },
                  { value: 'WHOLESALE_B2B', label: 'Wholesale / Dealer' },
                ]}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Phone Number *</Label>
              <Input
                required
                value={mPhone}
                onChange={(e) => setMPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="font-mono"
              />
            </div>
          </div>

          {mPhonePreview && (
            <div className="rounded-xl border border-border bg-muted/40 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground">
                  Existing Customer History ({mPhonePreview.normalizedPhone})
                </span>
                {mPhonePreview.blacklistMatches.length > 0 && (
                  <Badge variant="destructive">BLACKLISTED</Badge>
                )}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Past Orders: <strong>{mPhonePreview.stats.totalOrders}</strong> ·
                Delivered: <strong>{mPhonePreview.stats.deliveredCount}</strong> ·
                Returned:{' '}
                <strong className="text-rose-600">
                  {mPhonePreview.stats.returnedCount}
                </strong>
                {mPhonePreview.fraudCache?.successRatePct != null &&
                  ` · BDCourier: ${mPhonePreview.fraudCache.successRatePct}%`}
              </p>
            </div>
          )}

          <div className="grid gap-3">
            <Input
              required
              value={mName}
              onChange={(e) => setMName(e.target.value)}
              placeholder="Customer Full Name *"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block">District (Auto Shipping Zone)</Label>
                <AppSelect
                  value={mDistrict}
                  onValueChange={(val) => {
                    setMDistrict(val);
                    const upas = getUpazilasForDistrict(val);
                    const nextUpa = upas[0] || '';
                    setMUpazila(nextUpa);
                    recomputeManualShippingAndWeight(val, nextUpa, mItems);
                  }}
                  options={BD_DISTRICTS.map((d) => ({
                    value: d.name,
                    label: d.name,
                  }))}
                />
              </div>
              <div>
                <Label className="mb-1.5 block">Upazila / Thana</Label>
                <AppSelect
                  value={mUpazila}
                  onValueChange={(val) => {
                    setMUpazila(val);
                    recomputeManualShippingAndWeight(mDistrict, val, mItems);
                  }}
                  options={
                    getUpazilasForDistrict(mDistrict).length > 0
                      ? getUpazilasForDistrict(mDistrict).map((u) => ({
                          value: u,
                          label: u,
                        }))
                      : [{ value: '', label: 'Select Upazila...' }]
                  }
                />
              </div>
            </div>
            <Textarea
              required
              rows={2}
              value={mAddress}
              onChange={(e) => setMAddress(e.target.value)}
              placeholder="Full Delivery Address (Bangla or English) *"
            />
          </div>

          {/* Multi-Item Builder */}
          <div className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">Order Items</span>
              <Button
                type="button"
                size="sm"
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
              >
                <Plus className="h-3.5 w-3.5" /> Add Item
              </Button>
            </div>
            {mItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-6">
                  <AppSelect
                    value={it.variantId || ''}
                    onValueChange={(val) => {
                      const found = variants.find((v) => v.id === val);
                      const nextItems = mItems.map((row, rIdx) =>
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
                      );
                      setMItems(nextItems);
                      recomputeManualShippingAndWeight(mDistrict, mUpazila, nextItems);
                    }}
                    options={[
                      { value: '', label: 'Custom SKU...' },
                      ...variants.map((v) => ({
                        value: v.id,
                        label: `${v.product.name} (${v.sku}) · Avail: ${v.quantityAvailable}`,
                      })),
                    ]}
                  />
                </div>
                <Input
                  type="number"
                  min={1}
                  value={it.quantity}
                  onChange={(e) => {
                    const nextItems = mItems.map((r, rIdx) =>
                      rIdx === idx ? { ...r, quantity: Number(e.target.value) } : r,
                    );
                    setMItems(nextItems);
                    recomputeManualShippingAndWeight(mDistrict, mUpazila, nextItems);
                  }}
                  className="col-span-2 font-mono"
                />
                <Input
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
                  className="col-span-3 font-mono"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() =>
                    setMItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                  }
                  className="col-span-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <Label className="mb-1.5 block">Delivery Charge (৳)</Label>
              <Input
                type="number"
                min={0}
                value={mDeliveryBdt}
                onChange={(e) => setMDeliveryBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Discount (৳)</Label>
              <Input
                type="number"
                min={0}
                value={mDiscountBdt}
                onChange={(e) => setMDiscountBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Advance Paid (৳)</Label>
              <Input
                type="number"
                min={0}
                value={mAdvanceBdt}
                onChange={(e) => setMAdvanceBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Parcel Weight (g)</Label>
              <Input
                type="number"
                min={0}
                value={mWeightGrams}
                onChange={(e) => setMWeightGrams(Number(e.target.value))}
                className="font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5 block">Payment Method</Label>
              <AppSelect
                value={mPaymentMethod}
                onValueChange={setMPaymentMethod}
                options={[
                  { value: 'COD', label: 'Cash on Delivery (COD)' },
                  { value: 'BKASH', label: 'bKash' },
                  { value: 'NAGAD', label: 'Nagad' },
                  { value: 'BANK', label: 'Bank Transfer' },
                  { value: 'SSLCOMMERZ', label: 'SSLCommerz' },
                ]}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Transaction ID (Optional)</Label>
              <Input
                value={mTransactionId}
                onChange={(e) => setMTransactionId(e.target.value)}
                placeholder="e.g., BKS92A8F1"
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1.5 block">Coupon Code (Optional)</Label>
              <div className="flex gap-1.5">
                <Input
                  value={mCouponCode}
                  onChange={(e) => setMCouponCode(e.target.value.toUpperCase())}
                  placeholder="e.g., EID10"
                  className="font-mono uppercase"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    if (!mCouponCode.trim()) return;
                    try {
                      const res = await apiRequest<{
                        valid: boolean;
                        reason?: string | null;
                        discountBdt: number;
                        freeShipping: boolean;
                      }>(`/businesses/${businessId}/coupons/validate`, {
                        method: 'POST',
                        body: {
                          code: mCouponCode.trim(),
                          subtotalBdt: manualSubtotalBdt,
                          deliveryChargeBdt: Number(mDeliveryBdt),
                          customerPhone: mPhone || undefined,
                        },
                      });
                      if (!res.valid) {
                        toast.error(res.reason || 'Coupon is not valid');
                        return;
                      }
                      if (res.freeShipping) {
                        setMDeliveryBdt(0);
                        toast.success(`Coupon ${mCouponCode} applied: Free Shipping!`);
                      } else {
                        setMDiscountBdt(res.discountBdt);
                        toast.success(
                          `Coupon ${mCouponCode} applied: ৳${res.discountBdt} off`,
                        );
                      }
                    } catch (err) {
                      toast.error(
                        err instanceof Error ? err.message : 'Coupon check failed',
                      );
                    }
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </div>

          <Input
            value={mNote}
            onChange={(e) => setMNote(e.target.value)}
            placeholder="Courier / Packing Note (optional)"
          />

          <div className="flex items-center justify-between rounded-xl bg-slate-900 p-4 text-white">
            <div>
              <p className="text-xs text-slate-400">Grand Total</p>
              <p className="font-mono text-xl font-extrabold">
                ৳{manualTotalBdt.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-teal-300">Collectible COD</p>
              <p className="font-mono text-xl font-extrabold text-teal-400">
                ৳{manualCodBdt.toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowManual(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              Create Order
            </Button>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Order Detail, Customer 360 & Inline Edit Drawer */}
      <SlideOver
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={
          detailOrder ? `${detailOrder.orderNumber} — ${detailOrder.customerName}` : ''
        }
        subtitle={
          detailOrder
            ? `${detailOrder.normalizedPhone} · ${detailOrder.source} · ${new Date(detailOrder.createdAt).toLocaleString()}`
            : ''
        }
        width="2xl"
      >
        {detailOrder && (
          <div className="space-y-4 text-sm">
            {/* Drawer Sub-Tabs & Quick Contact Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <Tabs
                value={detailTab}
                onValueChange={(v) => setDetailTab(v as 'OVERVIEW' | 'CUSTOMER' | 'EDIT')}
              >
                <TabsList>
                  <TabsTrigger value="OVERVIEW">Overview &amp; Call Log</TabsTrigger>
                  <TabsTrigger value="CUSTOMER">{t.orders.customer360}</TabsTrigger>
                  <TabsTrigger value="EDIT">{t.orders.editOrder}</TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button asChild variant="outline" size="sm">
                  <a href={`tel:${detailOrder.normalizedPhone}`}>
                    <Phone className="h-4 w-4 text-blue-600" /> Call
                  </a>
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm">
                      <MessageCircle className="h-4 w-4 text-emerald-600" />
                      WhatsApp
                      <ChevronDown className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuLabel>Send Bangla Template</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {(
                      [
                        ['Confirm Message', opSettings.whatsappTemplates.confirmBn],
                        ['No-Answer Follow-up', opSettings.whatsappTemplates.noAnswerBn],
                        ['Advance Payment Request', opSettings.whatsappTemplates.advancePaymentBn],
                      ] as const
                    ).map(([label, tpl]) => (
                      <DropdownMenuItem key={label} asChild>
                        <a
                          href={buildWhatsAppUrl(detailOrder.normalizedPhone, tpl, {
                            name: detailOrder.customerName,
                            orderNumber: detailOrder.orderNumber,
                            total: poishaToBdt(detailOrder.totalPoisha),
                            businessName,
                          })}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MessageCircle className="h-4 w-4 text-emerald-600" />
                          <span>{label}</span>
                        </a>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => copyWhatsAppSummary(detailOrder)}
                >
                  <Copy className="h-4 w-4" /> Summary
                </Button>
              </div>
            </div>

            {detailTab === 'OVERVIEW' && (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-2">
                  <div>
                    <p className="text-sm font-semibold uppercase text-muted-foreground">
                      Status &amp; Courier
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={detailOrder.status} />
                      <StatusBadge status={detailOrder.fraudStatus} />
                      <Badge variant="outline">{detailOrder.paymentStatus}</Badge>
                      {detailOrder.parentOrder && (
                        <Badge variant="info">
                          Exchange of {detailOrder.parentOrder.orderNumber}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-2 flex items-start gap-1.5">
                      <p className="flex-1 text-foreground">
                        {detailOrder.customerAddress}
                        {detailOrder.upazila || detailOrder.district
                          ? ` (${[detailOrder.upazila, detailOrder.district].filter(Boolean).join(', ')})`
                          : ''}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        title="Copy address"
                        onClick={() => {
                          navigator.clipboard.writeText(detailOrder.customerAddress);
                          toast.success('Copied address');
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    {detailOrder.shipment?.trackingCode && (
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <p className="font-mono font-bold text-teal-700 dark:text-teal-400">
                          {detailOrder.shipment.provider}:{' '}
                          {detailOrder.shipment.trackingCode}
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          title="Copy tracking code"
                          onClick={() => {
                            navigator.clipboard.writeText(
                              detailOrder.shipment?.trackingCode || '',
                            );
                            toast.success('Copied tracking code');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                    {detailOrder.transactionId && (
                      <p className="mt-1 font-mono text-sm text-muted-foreground">
                        TrxID: {detailOrder.transactionId}
                      </p>
                    )}
                  </div>
                  <div className="text-right font-mono">
                    <p className="text-sm uppercase text-muted-foreground">
                      Order Financials
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-foreground">
                      Total: {formatBdt(detailOrder.totalPoisha)}
                    </p>
                    <p className="text-muted-foreground">
                      Advance: {formatBdt(detailOrder.advancePaidPoisha)} · Delivery:{' '}
                      {formatBdt(detailOrder.deliveryChargePoisha)}
                    </p>
                    <p className="font-bold text-teal-700 dark:text-teal-400">
                      COD Payable: {formatBdt(detailOrder.codAmountPoisha)}
                    </p>
                    {detailOrder.parcelWeightGrams && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        Weight: {(detailOrder.parcelWeightGrams / 1000).toFixed(2)} kg
                      </p>
                    )}
                  </div>
                </div>

                {/* Quick Status Transitions & 1-Click Confirm & Book */}
                <div className="flex flex-wrap gap-2">
                  {(detailOrder.status === 'PENDING' ||
                    detailOrder.status === 'FOLLOW_UP') && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="brand"
                          size="sm"
                          disabled={confirmBusyId === detailOrder.id}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {t.orders.confirmAndBook}
                          <ChevronDown className="h-3.5 w-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-56">
                        <DropdownMenuItem
                          onClick={() => confirmAndDispatchOrder(detailOrder, 'STEADFAST')}
                        >
                          <Truck className="h-4 w-4 text-teal-600" />
                          Confirm &amp; Book Steadfast
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => confirmAndDispatchOrder(detailOrder, 'PATHAO')}
                        >
                          <Truck className="h-4 w-4 text-indigo-600" />
                          Confirm &amp; Book Pathao
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => confirmAndDispatchOrder(detailOrder, 'REDX')}
                        >
                          <Truck className="h-4 w-4 text-rose-600" />
                          Confirm &amp; Book RedX
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() =>
                            confirmAndDispatchOrder(detailOrder, undefined, true)
                          }
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirm Only
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  {(['CONFIRMED', 'PACKING', 'FOLLOW_UP'] as const).map((st) => (
                    <Button
                      key={st}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => changeStatus(detailOrder.id, st)}
                    >
                      Mark {st}
                    </Button>
                  ))}
                  {!detailOrder.shipment?.trackingCode && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setDispatchOrder(detailOrder)}
                    >
                      <Truck className="h-4 w-4" /> Dispatch Courier
                    </Button>
                  )}
                  {detailOrder.status !== 'CANCELLED' &&
                    detailOrder.status !== 'DELIVERED' && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          setCancelTarget({
                            orderId: detailOrder.id,
                            businessId,
                            orderNumber: detailOrder.orderNumber,
                            customerName: detailOrder.customerName,
                            customerPhone: detailOrder.normalizedPhone,
                          })
                        }
                      >
                        <Ban className="h-4 w-4" /> Cancel with Reason
                      </Button>
                    )}
                  {detailOrder.status !== 'CANCELLED' && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={openRefundModal}
                      >
                        <Wallet className="h-4 w-4 text-rose-600" /> Record Refund
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={openExchangeModal}
                      >
                        <RotateCcw className="h-4 w-4 text-indigo-600" /> Create Exchange
                      </Button>
                    </>
                  )}
                </div>

                {/* Linked Refunds & Exchange Orders */}
                {((detailOrder.refunds && detailOrder.refunds.length > 0) ||
                  (detailOrder.exchangeOrders && detailOrder.exchangeOrders.length > 0)) && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {detailOrder.refunds && detailOrder.refunds.length > 0 && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 dark:border-rose-900 dark:bg-rose-950/20">
                        <p className="mb-1.5 text-xs font-bold uppercase text-rose-700 dark:text-rose-400">
                          Recorded Refunds ({detailOrder.refunds.length})
                        </p>
                        <div className="space-y-1.5 text-xs">
                          {detailOrder.refunds.map((rf) => (
                            <div key={rf.id} className="flex items-center justify-between">
                              <span className="text-foreground">
                                {rf.reason} ({rf.paymentAccountCode})
                              </span>
                              <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                                {formatBdt(rf.amountPoisha)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {detailOrder.exchangeOrders && detailOrder.exchangeOrders.length > 0 && (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-900 dark:bg-indigo-950/20">
                        <p className="mb-1.5 text-xs font-bold uppercase text-indigo-700 dark:text-indigo-400">
                          Linked Exchange Orders ({detailOrder.exchangeOrders.length})
                        </p>
                        <div className="space-y-1.5 text-xs">
                          {detailOrder.exchangeOrders.map((ex) => (
                            <div key={ex.id} className="flex items-center justify-between font-mono">
                              <span className="font-bold text-foreground">{ex.orderNumber}</span>
                              <span>
                                {ex.status} · {formatBdt(ex.totalPoisha)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Items List */}
                <div className="rounded-xl border border-border p-3.5">
                  <p className="mb-2 font-bold text-foreground">Line Items</p>
                  <div className="divide-y divide-border/70">
                    {detailOrder.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between py-2.5"
                      >
                        <div>
                          <p className="font-semibold text-foreground">{it.title}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {it.sku} {it.variantLabel ? `· ${it.variantLabel}` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono">
                          <span className="text-muted-foreground">
                            {formatBdt(it.unitPricePoisha)} × {it.quantity} ={' '}
                          </span>
                          <strong className="text-foreground">
                            {formatBdt(it.lineTotalPoisha)}
                          </strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Moderator Call Tag & Note Logger */}
                <form
                  onSubmit={handleAddNote}
                  className="space-y-3 rounded-xl border border-border bg-muted/40 p-4"
                >
                  <p className="flex items-center gap-1.5 font-bold text-foreground">
                    <MessageSquarePlus className="h-4 w-4 text-teal-600" />
                    Log Moderator Call Note
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CALL_TAGS.map((tag) => (
                      <Button
                        key={tag}
                        type="button"
                        size="xs"
                        variant={callTag === tag ? 'default' : 'outline'}
                        onClick={() => setCallTag(tag)}
                        className="rounded-full"
                      >
                        {tag}
                      </Button>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      required
                      value={noteContent}
                      onChange={(e) => setNoteContent(e.target.value)}
                      placeholder="Write call feedback (e.g., Customer asked for afternoon delivery)..."
                      className="flex-1"
                    />
                    <Button type="submit" variant="brand">
                      Save Note
                    </Button>
                  </div>
                </form>

                {/* Notes Timeline */}
                {detailOrder.notes && detailOrder.notes.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-bold text-foreground">Moderator Call Timeline</p>
                    {detailOrder.notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-border bg-card p-3"
                      >
                        <div className="flex items-center justify-between">
                          <Badge variant="secondary" className="font-mono">
                            {n.callTag || 'NOTE'}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {n.author?.fullName || 'System'} ·{' '}
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1.5 text-foreground">{n.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === 'CUSTOMER' && customerProfile && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-border p-3.5">
                    <p className="text-xs text-muted-foreground">Repeat Orders</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-foreground">
                      {customerProfile.stats.totalOrders}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3.5">
                    <p className="text-xs text-muted-foreground">Lifetime Spend</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-teal-700 dark:text-teal-400">
                      {formatBdt(customerProfile.stats.lifetimeSpendPoisha)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3.5">
                    <p className="text-xs text-muted-foreground">Local Delivery %</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-foreground">
                      {customerProfile.stats.businessDeliveryRatePct ?? 'N/A'}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3.5">
                    <p className="text-xs text-muted-foreground">BDCourier Rate</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-indigo-700 dark:text-indigo-400">
                      {customerProfile.fraudCache?.successRatePct ?? 'N/A'}%
                    </p>
                  </div>
                </div>

                {/* BDCourier Courier-by-Courier Breakdown */}
                {customerProfile.fraudCache?.rawCourierData && (
                  <div className="rounded-xl border border-border p-4">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="font-bold text-foreground">
                        BDCourier Cross-Courier Ratio
                      </span>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        onClick={() => runFraudCheck(detailOrder.normalizedPhone)}
                        className="h-auto px-0 text-teal-700 dark:text-teal-400"
                      >
                        Refresh Live Score
                      </Button>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {Object.entries(customerProfile.fraudCache.rawCourierData)
                        .filter(([k, v]) => k !== 'summary' && v && typeof v === 'object')
                        .map(([courier, stats]) => {
                          const total = Number(
                            stats.total_parcel ?? stats.total_parcels ?? stats.total ?? 0,
                          );
                          const ok = Number(
                            stats.success_parcel ??
                              stats.total_delivered ??
                              stats.delivered ??
                              0,
                          );
                          if (total === 0) return null;
                          const pct = Math.round((ok / total) * 100);
                          return (
                            <div key={courier} className="rounded-lg bg-muted/50 p-3">
                              <div className="flex justify-between font-mono text-sm">
                                <span className="font-bold uppercase text-foreground">
                                  {courier}
                                </span>
                                <span>
                                  {ok}/{total} ({pct}%)
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                                <div
                                  className={
                                    pct >= 75
                                      ? 'h-full bg-teal-600'
                                      : 'h-full bg-rose-500'
                                  }
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 dark:border-rose-900 dark:bg-rose-950/30">
                  <div>
                    <p className="font-bold text-rose-900 dark:text-rose-200">
                      {customerProfile.blacklistMatches.length > 0
                        ? `Blacklisted (${customerProfile.blacklistMatches.length} entry)`
                        : 'Not on Fraud Blacklist'}
                    </p>
                    <p className="text-sm text-rose-700 dark:text-rose-300">
                      Also has {customerProfile.stats.otherBusinessesOrderCount} order(s)
                      in sister businesses.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() =>
                      handleBlacklistCustomer(
                        detailOrder.normalizedPhone,
                        detailOrder.customerName,
                      )
                    }
                  >
                    <Ban className="h-4 w-4" /> Blacklist Phone
                  </Button>
                </div>

                <div>
                  <p className="mb-2 font-bold text-foreground">
                    Order History in This Business
                  </p>
                  <div className="divide-y divide-border/70 rounded-xl border border-border">
                    {customerProfile.orders.map((ord) => (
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

            {detailTab === 'EDIT' && (
              <form onSubmit={handleSaveOrderEdit} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="mb-1.5 block">Customer Name</Label>
                    <Input
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Customer Phone</Label>
                    <Input
                      required
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="mb-1.5 block">District</Label>
                    <AppSelect
                      value={editDistrict}
                      onValueChange={(val) => {
                        setEditDistrict(val);
                        const upas = getUpazilasForDistrict(val);
                        setEditUpazila(upas[0] || '');
                      }}
                      options={[
                        { value: '', label: 'Select District...' },
                        ...BD_DISTRICTS.map((d) => ({ value: d.name, label: d.name })),
                      ]}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Upazila</Label>
                    <AppSelect
                      value={editUpazila}
                      onValueChange={setEditUpazila}
                      options={
                        getUpazilasForDistrict(editDistrict).length > 0
                          ? getUpazilasForDistrict(editDistrict).map((u) => ({
                              value: u,
                              label: u,
                            }))
                          : [{ value: '', label: 'Select Upazila...' }]
                      }
                    />
                  </div>
                </div>
                <div>
                  <Label className="mb-1.5 block">Delivery Address</Label>
                  <Textarea
                    required
                    rows={2}
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="mb-1.5 flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4" /> Assigned Sales Moderator
                  </Label>
                  <AppSelect
                    value={editAssignedTo}
                    onValueChange={setEditAssignedTo}
                    options={[
                      { value: '', label: 'Unassigned' },
                      ...staff.map((st) => ({
                        value: st.id,
                        label: `${st.fullName} (${st.role})`,
                      })),
                    ]}
                  />
                </div>

                {!detailOrder.stockDeducted ? (
                  <div className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">
                        Upsell / Edit Order Items
                      </span>
                      <Button
                        type="button"
                        size="sm"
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
                      >
                        + Add Upsell SKU
                      </Button>
                    </div>
                    {editItems.map((it, idx) => (
                      <div key={idx} className="grid grid-cols-12 items-center gap-2">
                        <Input
                          value={it.title}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx ? { ...r, title: e.target.value } : r,
                              ),
                            )
                          }
                          className="col-span-6"
                        />
                        <Input
                          type="number"
                          min={1}
                          value={it.quantity}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx
                                  ? { ...r, quantity: Number(e.target.value) }
                                  : r,
                              ),
                            )
                          }
                          className="col-span-2 font-mono"
                        />
                        <Input
                          type="number"
                          min={0}
                          value={it.unitPriceBdt}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((r, rIdx) =>
                                rIdx === idx
                                  ? { ...r, unitPriceBdt: Number(e.target.value) }
                                  : r,
                              ),
                            )
                          }
                          className="col-span-3 font-mono"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() =>
                            setEditItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                          }
                          className="col-span-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                    Stock has already been physically deducted for courier dispatch — line
                    items are locked.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <Label className="mb-1.5 block">Delivery (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={editDeliveryBdt}
                      onChange={(e) => setEditDeliveryBdt(Number(e.target.value))}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Discount (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={editDiscountBdt}
                      onChange={(e) => setEditDiscountBdt(Number(e.target.value))}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Advance Paid (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={editAdvanceBdt}
                      onChange={(e) => setEditAdvanceBdt(Number(e.target.value))}
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Weight (g)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={editWeightGrams}
                      onChange={(e) => setEditWeightGrams(Number(e.target.value))}
                      className="font-mono"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label className="mb-1.5 block">Payment Status</Label>
                    <AppSelect
                      value={editPaymentStatus}
                      onValueChange={setEditPaymentStatus}
                      options={[
                        { value: 'UNPAID', label: 'UNPAID' },
                        { value: 'PARTIAL', label: 'PARTIAL' },
                        { value: 'PAID', label: 'PAID' },
                        { value: 'REFUNDED', label: 'REFUNDED' },
                      ]}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Transaction ID</Label>
                    <Input
                      value={editTransactionId}
                      onChange={(e) => setEditTransactionId(e.target.value)}
                      placeholder="bKash / Nagad TrxID"
                      className="font-mono"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Coupon Code</Label>
                    <Input
                      value={editCouponCode}
                      onChange={(e) => setEditCouponCode(e.target.value.toUpperCase())}
                      className="font-mono uppercase"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const sub = editItems.reduce(
                        (s, i) => s + i.unitPriceBdt * i.quantity,
                        0,
                      );
                      const res = calculateShippingChargeBdt({
                        district: editDistrict,
                        upazila: editUpazila,
                        subtotalBdt: sub,
                        businessDefaults: opSettings,
                      });
                      setEditDeliveryBdt(res.chargeBdt);
                      toast.info(`Zone ${res.zone}: delivery set to ৳${res.chargeBdt}`);
                    }}
                  >
                    Recalculate Zone Delivery
                  </Button>
                  <Button type="submit" variant="brand">
                    Save Order Changes
                  </Button>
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
        <form onSubmit={handleSingleDispatch} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Courier Partner</Label>
            <AppSelect
              value={dProvider}
              onValueChange={setDProvider}
              options={[
                { value: 'STEADFAST', label: 'Steadfast Courier' },
                { value: 'PATHAO', label: 'Pathao Courier' },
                { value: 'REDX', label: 'RedX Courier' },
                { value: 'MANUAL', label: 'Manual / Own Rider' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Estimated Courier Delivery Fee (৳)</Label>
            <Input
              type="number"
              min={0}
              value={dFeeBdt}
              onChange={(e) => setDFeeBdt(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDispatchOrder(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              Book &amp; Deduct Stock
            </Button>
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
        <form onSubmit={handleBulkDispatch} className="space-y-4 text-sm">
          <div>
            <Label className="mb-1.5 block">Courier Partner</Label>
            <AppSelect
              value={bulkProvider}
              onValueChange={setBulkProvider}
              options={[
                { value: 'STEADFAST', label: 'Steadfast Courier' },
                { value: 'PATHAO', label: 'Pathao Courier' },
                { value: 'REDX', label: 'RedX Courier' },
                { value: 'MANUAL', label: 'Manual / Own Rider' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Default Delivery Fee Per Parcel (৳)</Label>
            <Input
              type="number"
              min={0}
              value={bulkFeeBdt}
              onChange={(e) => setBulkFeeBdt(Number(e.target.value))}
              className="font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkDispatchOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={bulkBusy}>
              {bulkBusy ? 'Dispatching...' : `Dispatch ${selectedIds.length} Orders`}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Printable Modal: Batch 4x6 Bangla Thermal Stickers & Warehouse Picklist */}
      {printPayload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 print:static print:block print:bg-white print:p-0">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl print:max-h-none print:rounded-none print:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4 no-print">
              <Tabs
                value={printMode}
                onValueChange={(v) => setPrintMode(v as 'STICKERS' | 'PICKLIST')}
              >
                <TabsList>
                  <TabsTrigger value="STICKERS">
                    4×6 Thermal Stickers ({printPayload.orders.length})
                  </TabsTrigger>
                  <TabsTrigger value="PICKLIST">
                    Warehouse Picklist ({printPayload.pickItems.length} SKUs)
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPrintPayload(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer className="h-4 w-4" /> Print Now
                </Button>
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
                      {new Date(printPayload.generatedAt).toLocaleString()} (Bundles
                      auto-expanded)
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
                        <p className="font-extrabold text-slate-900">
                          {ord.customerName}
                        </p>
                        <p className="font-mono font-bold text-slate-800">
                          {ord.normalizedPhone}
                        </p>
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
                        {opSettings.invoiceFooterNote && (
                          <p className="mt-2 border-t border-dashed border-slate-300 pt-1 text-[11px] text-slate-600">
                            {opSettings.invoiceFooterNote}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <CancelOrderModal
        target={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onConfirmCancel={async ({
          target,
          cancelReasonCode,
          cancelReasonNote,
          addToBlacklist,
        }) => {
          await changeStatus(target.orderId, 'CANCELLED', {
            cancelReasonCode,
            cancelReasonNote: cancelReasonNote || undefined,
          });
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
        }}
      />

      {/* P1 Order Refund Modal */}
      <Modal
        open={refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        title={detailOrder ? `Record Customer Refund — ${detailOrder.orderNumber}` : 'Record Refund'}
        subtitle="Pre-delivery posts Dr 2200 Advance / Cr Cash; Post-delivery posts Dr 4100 Sales Refunds / Cr Cash."
        size="sm"
      >
        <form onSubmit={handleSubmitRefund} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Refund Amount (৳) *</Label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              required
              value={refundAmountBdt}
              onChange={(e) => setRefundAmountBdt(e.target.value)}
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1 block">Paid From Account</Label>
            <AppSelect
              value={refundPayAcct}
              onValueChange={setRefundPayAcct}
              options={[
                { value: '1020', label: '1020 — MFS (bKash / Nagad)' },
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1010', label: '1010 — Bank Account' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1 block">Refund Reason *</Label>
            <Input
              required
              placeholder="e.g. Damaged piece / customer cancelled prepaid order"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
            />
          </div>
          <Input
            placeholder="bKash / Bank TrxID (optional)"
            value={refundRefNo}
            onChange={(e) => setRefundRefNo(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setRefundModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={refundBusy}>
              {refundBusy ? 'Posting...' : 'Post Refund'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* P1 Order Exchange Modal */}
      <Modal
        open={exchangeModalOpen}
        onClose={() => setExchangeModalOpen(false)}
        title={detailOrder ? `Create Exchange Order — ${detailOrder.orderNumber}` : 'Create Exchange'}
        subtitle="Spawns a linked replacement order and optionally queues warehouse return QC on the original parcel."
        size="md"
      >
        <form onSubmit={handleSubmitExchange} className="space-y-3 text-sm">
          <div className="space-y-2">
            <Label className="block">Replacement Items</Label>
            {exchangeItems.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 items-center gap-2">
                <div className="col-span-6">
                  <Input
                    value={it.title}
                    onChange={(e) =>
                      setExchangeItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, title: e.target.value } : row,
                        ),
                      )
                    }
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) =>
                      setExchangeItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, quantity: Number(e.target.value) } : row,
                        ),
                      )
                    }
                    className="font-mono"
                  />
                </div>
                <div className="col-span-3">
                  <Input
                    type="number"
                    min={0}
                    value={it.unitPriceBdt}
                    onChange={(e) =>
                      setExchangeItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, unitPriceBdt: Number(e.target.value) }
                            : row,
                        ),
                      )
                    }
                    className="font-mono"
                  />
                </div>
                <div className="col-span-1 text-right">
                  {exchangeItems.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() =>
                        setExchangeItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block">Delivery Charge (৳)</Label>
              <Input
                type="number"
                min={0}
                value={exchangeDeliveryBdt}
                onChange={(e) => setExchangeDeliveryBdt(Number(e.target.value))}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1 block">Exchange Reason</Label>
              <Input
                placeholder="e.g. Size swap M -> L / defective part"
                value={exchangeReason}
                onChange={(e) => setExchangeReason(e.target.value)}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Checkbox
              checked={exchangeQueueQc}
              onCheckedChange={(v) => setExchangeQueueQc(Boolean(v))}
            />
            <span className="text-xs text-foreground">
              Queue warehouse Return Inspection (QC) on original order
            </span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExchangeModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={exchangeBusy}>
              {exchangeBusy ? 'Creating...' : 'Create Exchange Order'}
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
