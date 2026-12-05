'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  BellRing,
  BookOpen,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  Download,
  Factory,
  Handshake,
  KeyRound,
  LayoutDashboard,
  Link2,
  Megaphone,
  Package,
  Pencil,
  Play,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShoppingCart,
  Sliders,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  UserCheck,
  Wallet,
  Webhook,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  BusinessFeatureFlags,
  BusinessOperationalSettings,
  DEFAULT_OPERATIONAL_SETTINGS,
  formatBdt,
  hasPermission,
  parseOperationalSettings,
  poishaToBdt,
  UserRole,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { CashBoxModal } from '@/components/CashBoxModal';
import { SmartInsightsPanel } from '@/components/SmartInsightsPanel';
import {
  AppSelect,
  Badge,
  Button,
  Input,
  KpiCard,
  Label,
  Modal,
  PageHeader,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface BusinessDetail {
  id: string;
  name: string;
  slug: string;
  invoicePrefix: string;
  templateKey: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  buildingInfo?: string | null;
  featureFlags: BusinessFeatureFlags;
  operationalSettings?: BusinessOperationalSettings;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  websiteConnectors: Array<{
    id: string;
    name: string;
    platform?: 'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY';
    domain: string;
    apiKeyPrefix: string;
    webhookUrl?: string | null;
    isActive: boolean;
    lastEventAt?: string | null;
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
    grossProfitPoisha?: string;
    expensePoisha: string;
    operatingExpensePoisha?: string;
    depreciationPoisha?: string;
    operatingProfitPoisha?: string;
    operatingMarginPct?: number;
    netProfitPoisha: string;
    profitMarginPct: number;
    cashBankMfsPoisha: string;
    courierReceivablePoisha: string;
    inventoryAssetPoisha: string;
    payablePoisha: string;
    adSpendPoisha: string;
  };
  capex?: {
    mode: 'REVENUE_PCT' | 'PROFIT_PCT' | 'SEPARATE_ONLY' | 'FIXED_DEPRECIATION';
    ratePct: number;
    totalInvestedPoisha: string;
    totalRecoveredPoisha: string;
    remainingCapexPoisha: string;
    paybackPct: number;
    suggestedReservePoisha: string;
    distributableOperatingProfitPoisha: string;
    estimatedPaybackMonths: number | null;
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

interface BusinessAnalytics {
  months: number;
  monthlySeries: Array<{
    monthKey: string;
    label: string;
    revenuePoisha: string;
    cogsPoisha: string;
    expensePoisha: string;
    adSpendPoisha: string;
    netProfitPoisha: string;
    ordersCount: number;
    deliveredCount: number;
    returnedCount: number;
  }>;
  expenseBreakdown: Array<{ category: string; amountPoisha: string }>;
  courierPerformance: Array<{
    provider: string;
    total: number;
    delivered: number;
    returned: number;
    inTransit: number;
    deliveryRatePct: number;
    returnRatePct: number;
    totalCodPoisha: string;
    totalFeesPoisha: string;
  }>;
  sourceBreakdown: Array<{
    source: string;
    ordersCount: number;
    deliveredCount: number;
    revenuePoisha: string;
  }>;
  topProducts: Array<{
    key: string;
    name: string;
    sku: string;
    units: number;
    revenuePoisha: string;
    cogsPoisha: string;
    grossProfitPoisha: string;
  }>;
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

interface WebhookDeliveryLogItem {
  id: string;
  connectorId: string;
  eventName: string;
  targetUrl: string;
  status: 'SUCCESS' | 'FAILED';
  httpStatus: number | null;
  responseSnippet: string | null;
  durationMs: number | null;
  attemptCount: number;
  createdAt: string;
  connector?: {
    id: string;
    name: string;
    domain: string;
    platform?: string;
  };
}

interface ExternalSkuMappingItem {
  id: string;
  externalSku: string;
  variantId: string;
  connectorId?: string | null;
  note?: string | null;
  variant: {
    id: string;
    sku: string;
    variantName: string;
    product: { id: string; name: string };
  };
  connector?: { id: string; name: string; domain: string } | null;
}

interface CatalogVariantOption {
  id: string;
  sku: string;
  label: string;
}

interface MeSessionInfo {
  isSuperAdmin: boolean;
  businesses: Array<{ id: string; role: string }>;
}

type WorkspaceTab = 'OVERVIEW' | 'INTEGRATIONS' | 'SETTINGS' | 'COA';

const PIE_COLORS = ['#0d9488', '#0f172a', '#f59e0b', '#6366f1', '#ec4899', '#ef4444'];

const FLAG_DESCRIPTIONS: Record<keyof BusinessFeatureFlags, string> = {
  manufacturing: 'BOM recipes, WIP raw-material issue & factory yield costing',
  fefoExpiry: 'Perishable lot expiry dates & <30d/60d/90d FEFO dispatch priority',
  mtoJobs: 'Custom Make-to-Order shop-floor fabrication tickets & specs',
  courierCod: 'Steadfast, Pathao & RedX booking, gated return QC & COD payouts',
  offlinePos: 'Showroom Quick POS counter with barcode scan & split payments',
  b2bDealers: 'Wholesale dealer credit limits, challans & aging ledgers',
  landedCost: 'Import PO USD/CNY exchange rates & freight/customs allocation',
  autoDeductOnCourierBooking: 'Physical stock-out boundary triggered when courier books',
};

export function BusinessWorkspaceClient({ businessId }: { businessId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('OVERVIEW');
  const [months, setMonths] = useState(6);
  const [period, setPeriod] = useState<string>('ALL');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [canViewFinance, setCanViewFinance] = useState(true);

  const [biz, setBiz] = useState<BusinessDetail | null>(null);
  const [overview, setOverview] = useState<BusinessOverview | null>(null);
  const [analytics, setAnalytics] = useState<BusinessAnalytics | null>(null);
  const [trial, setTrial] = useState<TrialBalance | null>(null);
  const [coaSearch, setCoaSearch] = useState('');

  // External SKU Mapping state (Integrations tab)
  const [skuMappings, setSkuMappings] = useState<ExternalSkuMappingItem[]>([]);
  const [variantOptions, setVariantOptions] = useState<CatalogVariantOption[]>([]);
  const [newExtSku, setNewExtSku] = useState('');
  const [newExtVariantId, setNewExtVariantId] = useState('');
  const [newExtNote, setNewExtNote] = useState('');
  const [savingSkuMapping, setSavingSkuMapping] = useState(false);

  // Vault state (including dynamic Pathao / RedX fields)
  const [provider, setProvider] = useState('STEADFAST');
  const [credLabel, setCredLabel] = useState('Primary Account');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [pathaoUsername, setPathaoUsername] = useState('');
  const [pathaoPassword, setPathaoPassword] = useState('');
  const [pathaoStoreId, setPathaoStoreId] = useState('');
  const [redxArea, setRedxArea] = useState('Dhaka');
  const [smsSenderId, setSmsSenderId] = useState('');
  const [smsApiUrl, setSmsApiUrl] = useState('https://bulksmsbd.net/api/smsapi');

  // Storefront connector state
  const [newConnDomain, setNewConnDomain] = useState('');
  const [newConnPlatform, setNewConnPlatform] = useState<
    'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY'
  >('CUSTOM');
  const [newConnWebhook, setNewConnWebhook] = useState('');
  const [freshConnKey, setFreshConnKey] = useState<{
    apiKeyOnce: string;
    webhookSecretOnce: string;
    platform?: string;
  } | null>(null);

  // Webhook delivery telemetry & connector management modals
  const [deliveries, setDeliveries] = useState<WebhookDeliveryLogItem[]>([]);
  const [deliveriesLoading, setDeliveriesLoading] = useState(false);
  const [deliveryConnectorFilter, setDeliveryConnectorFilter] = useState('ALL');
  const [replayingLogId, setReplayingLogId] = useState<string | null>(null);
  const [pingingConnId, setPingingConnId] = useState<string | null>(null);
  const [editConn, setEditConn] = useState<
    BusinessDetail['websiteConnectors'][number] | null
  >(null);
  const [editConnName, setEditConnName] = useState('');
  const [editConnWebhook, setEditConnWebhook] = useState('');
  const [editConnActive, setEditConnActive] = useState(true);
  const [savingConn, setSavingConn] = useState(false);
  const [snippetConn, setSnippetConn] = useState<
    BusinessDetail['websiteConnectors'][number] | null
  >(null);
  const [snippetFramework, setSnippetFramework] = useState<'NEXTJS' | 'EXPRESS'>(
    'NEXTJS',
  );

  // Business profile edit state
  const [pName, setPName] = useState('');
  const [pPrefix, setPPrefix] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pBuilding, setPBuilding] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Operational rules, shipping zones & WhatsApp templates
  const [opSettings, setOpSettings] = useState<BusinessOperationalSettings>(
    DEFAULT_OPERATIONAL_SETTINGS,
  );
  const [savingOpSettings, setSavingOpSettings] = useState(false);
  const [cashBoxOpen, setCashBoxOpen] = useState(false);

  // Scheduled automation & nightly reconciliation runs
  const [automationRuns, setAutomationRuns] = useState<
    Array<{
      id: string;
      jobType: string;
      status: string;
      triggeredBy: string;
      summaryText: string;
      durationMs: number;
      createdAt: string;
    }>
  >([]);
  const [automationLoading, setAutomationLoading] = useState(false);
  const [runningJob, setRunningJob] = useState<
    'reconcile' | 'alerts' | 'courier-sync' | null
  >(null);

  useEffect(() => {
    const qTab = searchParams.get('tab')?.toUpperCase();
    if (qTab === 'INTEGRATIONS') setActiveTab('INTEGRATIONS');
    else if (qTab === 'SETTINGS') setActiveTab('SETTINGS');
    else if (qTab === 'COA') setActiveTab('COA');
    else if (qTab === 'OVERVIEW') setActiveTab('OVERVIEW');
  }, [searchParams]);

  // Role-based landing & finance visibility guard
  useEffect(() => {
    let active = true;
    apiRequest<MeSessionInfo>('/auth/me')
      .then((me) => {
        if (!active) return;
        if (me.isSuperAdmin) {
          setCanViewFinance(true);
          return;
        }
        const membership = me.businesses.find((b) => b.id === businessId);
        const role = (membership?.role || '') as UserRole;
        const financeOk = Boolean(role && hasPermission(role, 'accounting:read'));
        setCanViewFinance(financeOk);

        const explicitTab = searchParams.get('tab');
        if (!financeOk && !explicitTab) {
          if (role === 'PRODUCTION_MANAGER') {
            router.replace(`/b/${businessId}/operations`);
          } else if (role === 'PACKING_STAFF' || role === 'SALES_MODERATOR') {
            router.replace(`/b/${businessId}/orders`);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [businessId, router, searchParams]);

  async function load(m = months, p = period, fromVal = customFrom, toVal = customTo) {
    try {
      const ovQs = new URLSearchParams();
      if (p && p !== 'ALL') ovQs.set('period', p);
      if (p === 'CUSTOM') {
        if (fromVal) ovQs.set('from', fromVal);
        if (toVal) ovQs.set('to', toVal);
      }
      const ovUrl = ovQs.toString()
        ? `/businesses/${businessId}/overview?${ovQs.toString()}`
        : `/businesses/${businessId}/overview`;

      const [detail, ov, an, tb] = await Promise.all([
        apiRequest<BusinessDetail>(`/businesses/${businessId}`),
        apiRequest<BusinessOverview>(ovUrl).catch(() => null),
        apiRequest<BusinessAnalytics>(
          `/businesses/${businessId}/analytics?months=${m}`,
        ).catch(() => null),
        apiRequest<TrialBalance>(`/businesses/${businessId}/ledger/trial-balance`).catch(
          () => null,
        ),
      ]);
      setBiz(detail);
      setOverview(ov);
      setAnalytics(an);
      setTrial(tb);
      setPName(detail.name);
      setPPrefix(detail.invoicePrefix);
      setPPhone(detail.phone || '');
      setPEmail(detail.email || '');
      setPAddress(detail.address || '');
      setPBuilding(detail.buildingInfo || '');
      setOpSettings(parseOperationalSettings(detail.operationalSettings));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load business');
    }
  }

  useEffect(() => {
    load(months, period, customFrom, customTo);
  }, [businessId, months, period, customFrom, customTo]);

  async function loadSkuMappings() {
    try {
      const [mappings, products] = await Promise.all([
        apiRequest<ExternalSkuMappingItem[]>(
          `/businesses/${businessId}/connectors/sku-mappings`,
        ).catch(() => []),
        apiRequest<
          Array<{
            id: string;
            name: string;
            variants: Array<{ id: string; sku: string; variantName: string }>;
          }>
        >(`/businesses/${businessId}/catalog/products`).catch(() => []),
      ]);
      setSkuMappings(mappings);
      const opts: CatalogVariantOption[] = [];
      for (const p of products) {
        for (const v of p.variants || []) {
          opts.push({
            id: v.id,
            sku: v.sku,
            label: `${v.sku} — ${p.name}${v.variantName ? ` (${v.variantName})` : ''}`,
          });
        }
      }
      setVariantOptions(opts);
    } catch {
      setSkuMappings([]);
    }
  }

  async function saveSkuMapping(e: React.FormEvent) {
    e.preventDefault();
    if (!newExtSku.trim() || !newExtVariantId) {
      toast.error('Enter an external SKU/slug and select a Biznex variant');
      return;
    }
    setSavingSkuMapping(true);
    try {
      await apiRequest(`/businesses/${businessId}/connectors/sku-mappings`, {
        method: 'POST',
        body: {
          externalSku: newExtSku.trim(),
          variantId: newExtVariantId,
          note: newExtNote.trim() || undefined,
        },
      });
      toast.success(`Mapped "${newExtSku.trim()}" to Biznex catalog variant`);
      setNewExtSku('');
      setNewExtNote('');
      await loadSkuMappings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save SKU mapping');
    } finally {
      setSavingSkuMapping(false);
    }
  }

  async function removeSkuMapping(mappingId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/connectors/sku-mappings/${mappingId}`, {
        method: 'DELETE',
      });
      toast.success('Removed external SKU mapping');
      await loadSkuMappings();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove mapping');
    }
  }

  async function loadDeliveries(connectorFilter = deliveryConnectorFilter) {
    setDeliveriesLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '40' });
      if (connectorFilter && connectorFilter !== 'ALL') {
        qs.set('connectorId', connectorFilter);
      }
      const rows = await apiRequest<WebhookDeliveryLogItem[]>(
        `/businesses/${businessId}/connectors/deliveries?${qs.toString()}`,
      );
      setDeliveries(rows);
    } catch {
      setDeliveries([]);
    } finally {
      setDeliveriesLoading(false);
    }
  }

  async function loadAutomationRuns() {
    setAutomationLoading(true);
    try {
      const rows = await apiRequest<
        Array<{
          id: string;
          jobType: string;
          status: string;
          triggeredBy: string;
          summaryText: string;
          durationMs: number;
          createdAt: string;
        }>
      >(`/businesses/${businessId}/automation/runs?limit=20`);
      setAutomationRuns(rows);
    } catch {
      setAutomationRuns([]);
    } finally {
      setAutomationLoading(false);
    }
  }

  async function triggerAutomationJob(job: 'reconcile' | 'alerts' | 'courier-sync') {
    setRunningJob(job);
    try {
      const res = await apiRequest<{ log?: { summaryText?: string; status?: string } }>(
        `/businesses/${businessId}/automation/run/${job}`,
        { method: 'POST' },
      );
      const msg = res.log?.summaryText || 'Automation job completed';
      if (res.log?.status === 'FAILED') toast.error(msg);
      else if (res.log?.status === 'WARNING') toast.warning(msg);
      else toast.success(msg);
      await loadAutomationRuns();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Automation trigger failed');
    } finally {
      setRunningJob(null);
    }
  }

  useEffect(() => {
    if (activeTab === 'INTEGRATIONS') {
      void loadDeliveries(deliveryConnectorFilter);
      void loadSkuMappings();
    }
    if (activeTab === 'SETTINGS') {
      void loadAutomationRuns();
    }
  }, [activeTab, businessId, deliveryConnectorFilter]);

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

  async function saveBusinessProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiRequest(`/businesses/${businessId}`, {
        method: 'PATCH',
        body: {
          name: pName,
          invoicePrefix: pPrefix,
          phone: pPhone,
          email: pEmail,
          address: pAddress,
          buildingInfo: pBuilding,
        },
      });
      toast.success('Business profile updated');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveOperationalSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingOpSettings(true);
    try {
      await apiRequest(`/businesses/${businessId}/operational-settings`, {
        method: 'PATCH',
        body: opSettings,
      });
      toast.success('Operations, shipping zones & CAPEX recovery rules saved');
      await load();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to save operational rules',
      );
    } finally {
      setSavingOpSettings(false);
    }
  }

  async function lockMonthlyCapexReserve() {
    const month = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 7);
    try {
      const saved = await apiRequest<{ allocatedPoisha: string }>(
        `/businesses/${businessId}/assets/recovery/allocate`,
        { method: 'POST', body: { periodMonth: month } },
      );
      toast.success(
        `Locked ${formatBdt(saved.allocatedPoisha)} toward CAPEX payback for ${month}`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record CAPEX recovery');
    }
  }

  async function saveCourierCredential(e: React.FormEvent) {
    e.preventDefault();
    try {
      const secrets: Record<string, string> =
        provider === 'PATHAO'
          ? {
              clientId: apiKeyInput,
              clientSecret: secretKeyInput,
              username: pathaoUsername,
              password: pathaoPassword,
              storeId: pathaoStoreId,
            }
          : provider === 'REDX'
            ? {
                apiKey: apiKeyInput,
                defaultDeliveryArea: redxArea || 'Dhaka',
              }
            : provider === 'SMS_GATEWAY'
              ? {
                  apiKey: apiKeyInput,
                  senderId: smsSenderId,
                  apiUrl: smsApiUrl || 'https://bulksmsbd.net/api/smsapi',
                }
              : {
                  apiKey: apiKeyInput,
                  ...(secretKeyInput ? { secretKey: secretKeyInput } : {}),
                };

      await apiRequest(`/businesses/${businessId}/credentials`, {
        method: 'POST',
        body: { provider, label: credLabel, secrets },
      });
      toast.success(`${provider} credentials encrypted & saved in vault`);
      setApiKeyInput('');
      setSecretKeyInput('');
      setPathaoUsername('');
      setPathaoPassword('');
      setPathaoStoreId('');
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

  function openEditConnector(wc: BusinessDetail['websiteConnectors'][number]) {
    setEditConn(wc);
    setEditConnName(wc.name);
    setEditConnWebhook(wc.webhookUrl || '');
    setEditConnActive(wc.isActive);
  }

  async function saveConnectorUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editConn) return;
    setSavingConn(true);
    try {
      await apiRequest(`/businesses/${businessId}/connectors/${editConn.id}`, {
        method: 'PATCH',
        body: {
          name: editConnName,
          webhookUrl: editConnWebhook,
          isActive: editConnActive,
        },
      });
      toast.success('Storefront connector updated');
      setEditConn(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update connector');
    } finally {
      setSavingConn(false);
    }
  }

  async function sendConnectorPing(connectorId: string) {
    setPingingConnId(connectorId);
    try {
      const res = await apiRequest<WebhookDeliveryLogItem>(
        `/businesses/${businessId}/connectors/${connectorId}/test`,
        { method: 'POST', body: {} },
      );
      if (res.status === 'SUCCESS') {
        toast.success(
          `Test ping delivered (HTTP ${res.httpStatus ?? 200} in ${res.durationMs ?? 0}ms)`,
        );
      } else {
        toast.error(`Test ping failed: ${res.responseSnippet || 'Unreachable'}`);
      }
      await Promise.all([load(), loadDeliveries(deliveryConnectorFilter)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Webhook test ping failed');
    } finally {
      setPingingConnId(null);
    }
  }

  async function replayWebhookLog(logId: string) {
    setReplayingLogId(logId);
    try {
      const res = await apiRequest<WebhookDeliveryLogItem>(
        `/businesses/${businessId}/connectors/deliveries/${logId}/replay`,
        { method: 'POST', body: {} },
      );
      if (res.status === 'SUCCESS') {
        toast.success(
          `Replayed webhook (HTTP ${res.httpStatus ?? 200} in ${res.durationMs ?? 0}ms)`,
        );
      } else {
        toast.error(`Replay failed: ${res.responseSnippet || 'Error'}`);
      }
      await loadDeliveries(deliveryConnectorFilter);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Replay failed');
    } finally {
      setReplayingLogId(null);
    }
  }

  const monthlyChartData = useMemo(
    () =>
      (analytics?.monthlySeries ?? []).map((m) => ({
        label: m.label,
        revenue: Math.round(poishaToBdt(m.revenuePoisha)),
        costs: Math.round(poishaToBdt(BigInt(m.cogsPoisha) + BigInt(m.expensePoisha))),
        netProfit: Math.round(poishaToBdt(m.netProfitPoisha)),
      })),
    [analytics],
  );

  const expensePieData = useMemo(
    () =>
      (analytics?.expenseBreakdown ?? []).slice(0, 6).map((e) => ({
        name: e.category.replace(/_/g, ' '),
        value: Math.round(poishaToBdt(e.amountPoisha)),
      })),
    [analytics],
  );

  const filteredCoa = useMemo(() => {
    if (!trial) return [];
    const q = coaSearch.trim().toLowerCase();
    if (!q) return trial.accounts;
    return trial.accounts.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q),
    );
  }, [trial, coaSearch]);

  return (
    <AppShell activeBusinessId={businessId}>
      {!biz ? (
        <div className="h-40 animate-pulse rounded-xl border border-slate-200 bg-white" />
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={`${biz.name} (${biz.invoicePrefix})`}
            subtitle={`${biz.templateKey.replace(/_/g, ' ')} · ${biz.warehouses.length} Warehouse(s) · ${biz._count.accounts} CoA Accounts`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {activeTab === 'OVERVIEW' && (
                  <>
                    <AppSelect
                      value={period}
                      onValueChange={(v) => setPeriod(v)}
                      triggerClassName="w-36"
                      options={[
                        { value: 'ALL', label: 'All Time' },
                        { value: 'TODAY', label: 'Today' },
                        { value: 'THIS_MONTH', label: 'This Month' },
                        { value: 'LAST_MONTH', label: 'Last Month' },
                        { value: 'THIS_QUARTER', label: 'This Quarter' },
                        { value: 'CUSTOM', label: 'Custom Dates' },
                      ]}
                    />
                    {period === 'CUSTOM' && (
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="date"
                          value={customFrom}
                          onChange={(e) => setCustomFrom(e.target.value)}
                          className="h-9 w-36 text-xs"
                        />
                        <Input
                          type="date"
                          value={customTo}
                          onChange={(e) => setCustomTo(e.target.value)}
                          className="h-9 w-36 text-xs"
                        />
                      </div>
                    )}
                    <AppSelect
                      value={String(months)}
                      onValueChange={(v) => setMonths(Number(v))}
                      triggerClassName="w-32"
                      options={[
                        { value: '3', label: '3 Months' },
                        { value: '6', label: '6 Months' },
                        { value: '12', label: '12 Months' },
                      ]}
                    />
                  </>
                )}
                <Tabs
                  value={activeTab}
                  onValueChange={(v) => setActiveTab(v as WorkspaceTab)}
                >
                  <TabsList>
                    <TabsTrigger value="OVERVIEW">
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      <span>Overview &amp; BI</span>
                    </TabsTrigger>
                    <TabsTrigger value="INTEGRATIONS">
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Vault &amp; Stores</span>
                    </TabsTrigger>
                    <TabsTrigger value="SETTINGS">
                      <Sliders className="h-3.5 w-3.5" />
                      <span>Modules &amp; Profile</span>
                    </TabsTrigger>
                    {canViewFinance && (
                      <TabsTrigger value="COA">
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Trial Balance</span>
                      </TabsTrigger>
                    )}
                  </TabsList>
                </Tabs>
              </div>
            }
          />

          {/* TAB 1: EXECUTIVE OVERVIEW & BI */}
          {activeTab === 'OVERVIEW' && (
            <div className="space-y-6">
              {/* Simple BD Quick Action Bar */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-xs">
                {canViewFinance && (
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => setCashBoxOpen(true)}
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Cash Box (Add Money / Transfer)</span>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link href={`/b/${businessId}/procurement?quick=1`}>
                    <ClipboardList className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span>Buy / Purchase (1-Step)</span>
                  </Link>
                </Button>
                {biz.featureFlags.mtoJobs && !biz.featureFlags.manufacturing ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/b/${businessId}/operations`}>
                      <Wrench className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <span>New Laser Job</span>
                    </Link>
                  </Button>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      href={
                        biz.featureFlags.offlinePos
                          ? `/b/${businessId}/pos`
                          : `/b/${businessId}/orders?new=1`
                      }
                    >
                      <ShoppingCart className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {biz.featureFlags.offlinePos ? 'Counter Sale (POS)' : 'New Order'}
                      </span>
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link href={`/b/${businessId}/expenses`}>
                    <Receipt className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    <span>Add Expense (Rent / Bill)</span>
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/b/${businessId}/reports`}>
                    <TrendingUp className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <span>Simple Reports</span>
                  </Link>
                </Button>
              </div>

              {/* Guided First-Time Setup Checklist (auto-hides once business is active) */}
              {overview &&
                canViewFinance &&
                (BigInt(overview.financials.cashBankMfsPoisha) === 0n ||
                  BigInt(overview.financials.inventoryAssetPoisha) === 0n ||
                  (overview.orders.totalRawOrders === 0 &&
                    overview.orders.offlinePosSales === 0 &&
                    BigInt(overview.financials.revenuePoisha) === 0n)) && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 shadow-xs dark:border-teal-900 dark:bg-teal-950/20">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-foreground">
                          Quick Start Checklist — Set Up {biz.name} in 4 Simple Steps
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          No accounting knowledge needed. Complete these steps and all ledgers
                          balance automatically.
                        </p>
                      </div>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                      {[
                        {
                          done:
                            BigInt(overview.financials.cashBankMfsPoisha) !== 0n ||
                            BigInt(overview.capex?.totalInvestedPoisha || '0') > 0n,
                          title: '1. Add Starting Cash / Bank',
                          sub: 'Record opening cash or capital',
                          onClick: () => setCashBoxOpen(true),
                          href: null,
                        },
                        {
                          done:
                            BigInt(overview.financials.inventoryAssetPoisha) > 0n ||
                            BigInt(overview.financials.revenuePoisha) > 0n,
                          title: '2. Add Products / Materials',
                          sub: 'Sellable items or raw sheets',
                          onClick: null,
                          href: `/b/${businessId}/catalog`,
                        },
                        {
                          done: BigInt(overview.financials.inventoryAssetPoisha) > 0n,
                          title: '3. Record First Purchase',
                          sub: '1-step Buy + Paid/Due (বাকি)',
                          onClick: null,
                          href: `/b/${businessId}/procurement?quick=1`,
                        },
                        {
                          done:
                            overview.orders.totalRawOrders > 0 ||
                            overview.orders.offlinePosSales > 0 ||
                            BigInt(overview.financials.revenuePoisha) > 0n,
                          title: '4. Make First Sale / Sync API',
                          sub: 'Counter sale, Laser job or Website',
                          onClick: null,
                          href:
                            biz.featureFlags.mtoJobs && !biz.featureFlags.manufacturing
                              ? `/b/${businessId}/operations`
                              : `/b/${businessId}/orders`,
                        },
                      ].map((step) => (
                        <div
                          key={step.title}
                          className={`flex flex-col justify-between rounded-xl border p-3 ${
                            step.done
                              ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
                              : 'border-border bg-card'
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                              <CheckCircle2
                                className={`h-4 w-4 shrink-0 ${
                                  step.done ? 'text-emerald-600' : 'text-muted-foreground/40'
                                }`}
                              />
                              <span>{step.title}</span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{step.sub}</p>
                          </div>
                          {!step.done && (
                            <div className="mt-2.5">
                              {step.onClick ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="brand"
                                  onClick={step.onClick}
                                  className="w-full"
                                >
                                  Start Now
                                </Button>
                              ) : (
                                <Button asChild size="xs" variant="outline" className="w-full">
                                  <Link href={step.href!}>Open</Link>
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              <SmartInsightsPanel mode="business" businessId={businessId} />
              {overview && canViewFinance && (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label="Total Revenue"
                    value={formatBdt(overview.financials.revenuePoisha)}
                    icon={TrendingUp}
                    sub={
                      <>
                        COGS: {formatBdt(overview.financials.cogsPoisha)} · Ads:{' '}
                        {formatBdt(overview.financials.adSpendPoisha)}
                      </>
                    }
                  />
                  <KpiCard
                    label="Operating Profit (EBITDA)"
                    value={formatBdt(
                      overview.financials.operatingProfitPoisha ??
                        overview.financials.netProfitPoisha,
                    )}
                    tone="teal"
                    icon={Wallet}
                    badge={`${(
                      overview.financials.operatingMarginPct ??
                      overview.financials.profitMarginPct
                    ).toFixed(1)}%`}
                    sub={
                      <span className="text-teal-800 dark:text-teal-300">
                        OpEx:{' '}
                        {formatBdt(
                          overview.financials.operatingExpensePoisha ??
                            overview.financials.expensePoisha,
                        )}{' '}
                        (Excludes Machine CAPEX)
                      </span>
                    }
                  />
                  <KpiCard
                    label="Cash, Bank & MFS"
                    value={formatBdt(overview.financials.cashBankMfsPoisha)}
                    icon={Truck}
                    sub={
                      <>
                        Pending COD:{' '}
                        <strong className="text-slate-700">
                          {formatBdt(overview.financials.courierReceivablePoisha)}
                        </strong>
                      </>
                    }
                  />
                  <KpiCard
                    label="Inventory Value"
                    value={formatBdt(overview.financials.inventoryAssetPoisha)}
                    icon={Package}
                    sub={
                      <div className="flex flex-wrap gap-1.5 text-sm">
                        <span className="text-amber-700 dark:text-amber-400">
                          {overview.alerts.lowStockSkus} low
                        </span>
                        <span>·</span>
                        <span className="text-rose-700 dark:text-rose-400">
                          {overview.alerts.pendingReturnInspections} returns QC
                        </span>
                        <span>·</span>
                        <span className="text-rose-700 dark:text-rose-400">
                          {overview.alerts.overdueCodParcels} overdue COD
                        </span>
                      </div>
                    }
                  />
                </div>
              )}

              {/* Permanent Investment & CAPEX Payback Tracker */}
              {canViewFinance &&
                overview?.capex &&
                BigInt(overview.capex.totalInvestedPoisha) > 0n && (
                  <div className="rounded-xl border border-teal-200 bg-card p-5 shadow-xs dark:border-teal-900">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-bold text-foreground">
                            Permanent Machinery Investment (CAPEX) Payback Tracker
                          </h3>
                          <Badge variant="info">
                            {overview.capex.mode === 'REVENUE_PCT'
                              ? `${overview.capex.ratePct}% of Revenue`
                              : overview.capex.mode === 'PROFIT_PCT'
                                ? `${overview.capex.ratePct}% of Operating Profit`
                                : overview.capex.mode.replace(/_/g, ' ')}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Machinery purchases stay off daily product costing —{' '}
                          {overview.capex.paybackPct.toFixed(1)}% recovered so far.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="brand"
                        size="sm"
                        onClick={() => void lockMonthlyCapexReserve()}
                      >
                        Lock This Month&apos;s Reserve (
                        {formatBdt(overview.capex.suggestedReservePoisha)})
                      </Button>
                    </div>
                    <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all"
                        style={{ width: `${Math.min(100, overview.capex.paybackPct)}%` }}
                      />
                    </div>
                    <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="text-muted-foreground">Total Invested</p>
                        <p className="font-mono text-base font-bold text-foreground">
                          {formatBdt(overview.capex.totalInvestedPoisha)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Recovered So Far</p>
                        <p className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                          {formatBdt(overview.capex.totalRecoveredPoisha)} (
                          {overview.capex.paybackPct.toFixed(1)}%)
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Remaining Balance</p>
                        <p className="font-mono text-base font-bold text-amber-600 dark:text-amber-400">
                          {formatBdt(overview.capex.remainingCapexPoisha)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Distributable Cash Profit</p>
                        <p className="font-mono text-base font-bold text-foreground">
                          {formatBdt(overview.capex.distributableOperatingProfitPoisha)}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

              {/* Alerts Banner */}
              {overview &&
                (overview.alerts.pendingReturnInspections > 0 ||
                  overview.alerts.overdueCodParcels > 0 ||
                  (overview.alerts.expiringSoonBatches ?? 0) > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <span>
                        Action Needed: {overview.alerts.pendingReturnInspections}{' '}
                        return(s) awaiting QC · {overview.alerts.overdueCodParcels}{' '}
                        overdue COD payout(s)
                        {(overview.alerts.expiringSoonBatches ?? 0) > 0
                          ? ` · ${overview.alerts.expiringSoonBatches} FEFO batch(es) <30d`
                          : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(overview.alerts.expiringSoonBatches ?? 0) > 0 && (
                        <Link
                          href={`/b/${businessId}/inventory`}
                          className="rounded-lg border border-amber-700 px-3 py-1.5 text-sm font-semibold text-amber-950 transition hover:bg-amber-100 dark:border-amber-600 dark:text-amber-200 dark:hover:bg-amber-900/40"
                        >
                          FEFO Expiry
                        </Link>
                      )}
                      <Link
                        href={`/b/${businessId}/couriers`}
                        className="rounded-lg bg-amber-900 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-amber-800 dark:bg-amber-700 dark:hover:bg-amber-600"
                      >
                        Courier &amp; COD Desk
                      </Link>
                    </div>
                  </div>
                )}

              {/* Charts Row */}
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
                  <h3 className="text-base font-bold text-foreground">
                    Monthly Revenue vs. Costs &amp; Net Profit
                  </h3>
                  <p className="mb-3 text-sm text-muted-foreground">
                    Live double-entry ledger performance for {biz.name}
                  </p>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={monthlyChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                        <YAxis
                          tick={{ fontSize: 12, fill: '#64748b' }}
                          tickFormatter={(v) => `৳${Number(v).toLocaleString('en-IN')}`}
                        />
                        <Tooltip
                          formatter={(val: unknown) =>
                            `৳${Number(val || 0).toLocaleString('en-IN')}`
                          }
                          contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar
                          dataKey="revenue"
                          name="Revenue"
                          fill="#0d9488"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="costs"
                          name="COGS + OpEx"
                          fill="#f59e0b"
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          type="monotone"
                          dataKey="netProfit"
                          name="Net Profit"
                          stroke="#0f172a"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-4">
                  <h3 className="text-base font-bold text-foreground">
                    Expense &amp; Ad Spend Mix
                  </h3>
                  <p className="mb-3 text-sm text-muted-foreground">
                    Operating overhead + marketing spend breakdown
                  </p>
                  {expensePieData.length === 0 ? (
                    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                      No expenses or ad spend logged yet
                    </div>
                  ) : (
                    <div className="h-72 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={expensePieData}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={48}
                            outerRadius={82}
                            paddingAngle={3}
                          >
                            {expensePieData.map((_, idx) => (
                              <Cell
                                key={idx}
                                fill={PIE_COLORS[idx % PIE_COLORS.length]}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: unknown) =>
                              `৳${Number(val || 0).toLocaleString('en-IN')}`
                            }
                            contentStyle={{ fontSize: '13px', borderRadius: '10px' }}
                          />
                          <Legend wrapperStyle={{ fontSize: '12px' }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Courier Provider Performance + Top Products */}
              {analytics && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                    <h3 className="mb-3 text-base font-bold text-foreground">
                      Courier Delivery vs. Return Rate by Provider
                    </h3>
                    {analytics.courierPerformance.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">
                        No shipments dispatched yet.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {analytics.courierPerformance.map((cp) => (
                          <div
                            key={cp.provider}
                            className="rounded-lg border border-border bg-muted/40 p-3.5 text-sm"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-foreground">
                                {cp.provider} ({cp.total} parcels)
                              </span>
                              <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                                {cp.deliveryRatePct}% Delivered ·{' '}
                                <span className="text-rose-600 dark:text-rose-400">
                                  {cp.returnRatePct}% Ret
                                </span>
                              </span>
                            </div>
                            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-muted">
                              <div
                                className="bg-teal-600"
                                style={{ width: `${cp.deliveryRatePct}%` }}
                              />
                              <div
                                className="bg-rose-500"
                                style={{ width: `${cp.returnRatePct}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                    <h3 className="mb-3 text-base font-bold text-foreground">
                      Top Products (Delivered &amp; POS)
                    </h3>
                    {analytics.topProducts.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">
                        No delivered orders or POS sales yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                            <tr>
                              <th className="py-2.5 pr-2">Product</th>
                              <th className="py-2.5 pr-2 text-right">Units</th>
                              <th className="py-2.5 pr-2 text-right">Revenue</th>
                              <th className="py-2.5 text-right">Gross Profit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {analytics.topProducts.map((p) => (
                              <tr key={p.key}>
                                <td className="py-2.5 pr-2 font-semibold text-foreground">
                                  {p.name}
                                </td>
                                <td className="py-2.5 pr-2 text-right font-mono">
                                  {p.units}
                                </td>
                                <td className="py-2.5 pr-2 text-right font-mono">
                                  {formatBdt(p.revenuePoisha)}
                                </td>
                                <td className="py-2.5 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                                  {formatBdt(p.grossProfitPoisha)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Operations Launchpad */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    href: `/b/${businessId}/operations`,
                    title: 'Daily Operations Hub',
                    sub: 'Buy sheets, daily output, cut jobs & scrap',
                    icon: Sliders,
                  },
                  {
                    href: `/b/${businessId}/orders`,
                    title: 'Orders & Fraud Queue',
                    sub: `${overview?.orders.totalRawOrders ?? 0} online · ${overview?.orders.deliveredOrders ?? 0} delivered`,
                    icon: ShoppingCart,
                  },
                  {
                    href: `/b/${businessId}/pos`,
                    title: 'Offline Quick POS',
                    sub: `${overview?.orders.offlinePosSales ?? 0} showroom sales`,
                    icon: Store,
                    show: biz.featureFlags.offlinePos,
                  },
                  {
                    href: `/b/${businessId}/catalog`,
                    title: 'Catalog & Bundles',
                    sub: 'Products, SKUs & Combos',
                    icon: Boxes,
                  },
                  {
                    href: `/b/${businessId}/inventory`,
                    title: 'Warehouses & FEFO',
                    sub: 'Multi-hub transfers & audits',
                    icon: Package,
                  },
                  {
                    href: `/b/${businessId}/procurement`,
                    title: 'Procurement & GRN',
                    sub: `${overview?.operations?.openPurchaseOrders ?? 0} open POs · Landed Cost`,
                    icon: ClipboardList,
                  },
                  {
                    href: `/b/${businessId}/production`,
                    title: 'Production & BOM',
                    sub: `${overview?.operations?.activeProductionOrders ?? 0} active factory runs`,
                    icon: Factory,
                    show: biz.featureFlags.manufacturing,
                  },
                  {
                    href: `/b/${businessId}/mto`,
                    title: 'Custom MTO Jobs',
                    sub: `${overview?.operations?.openMtoJobs ?? 0} open shop-floor tickets`,
                    icon: Wrench,
                    show: biz.featureFlags.mtoJobs,
                  },
                  {
                    href: `/b/${businessId}/workforce`,
                    title: 'Workforce & Payroll',
                    sub: `${overview?.operations?.activeEmployees ?? 0} staff · KPIs & Wages`,
                    icon: UserCheck,
                  },
                  {
                    href: `/b/${businessId}/couriers`,
                    title: 'Couriers, QC & COD',
                    sub: 'Steadfast, Pathao, RedX CSV',
                    icon: Truck,
                    show: biz.featureFlags.courierCod,
                  },
                  {
                    href: `/b/${businessId}/marketing`,
                    title: 'Ad Spend & ROAS',
                    sub: 'BDT & USD×Rate ROI',
                    icon: Megaphone,
                  },
                  {
                    href: `/b/${businessId}/profitability`,
                    title: 'Real Profit Engine',
                    sub: 'Live Actual + What-If Sim',
                    icon: TrendingUp,
                  },
                  {
                    href: `/b/${businessId}/b2b`,
                    title: 'B2B Dealers & Challans',
                    sub: 'Credit limits & wholesale',
                    icon: Handshake,
                    show: biz.featureFlags.b2bDealers,
                  },
                  {
                    href: `/b/${businessId}/accounting`,
                    title: 'CFO Accounting Suite',
                    sub: 'P&L, BS, Cash Flow, Excel',
                    icon: BookOpen,
                  },
                  {
                    href: `/b/${businessId}/expenses`,
                    title: 'Rent & Expenses',
                    sub: 'Auto double-entry ledger',
                    icon: Receipt,
                  },
                ]
                  .filter((c) => c.show !== false)
                  .map((card) => {
                    const Icon = card.icon;
                    return (
                      <Link
                        key={card.href}
                        href={card.href}
                        className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-xs transition hover:border-teal-500"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-400">
                          <Icon className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-foreground">
                            {card.title}
                          </p>
                          <p className="truncate text-sm text-muted-foreground">
                            {card.sub}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 2: INTEGRATIONS & CREDENTIAL VAULT */}
          {activeTab === 'INTEGRATIONS' && (
            <section className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={saveCourierCredential}
                className="rounded-xl border border-border bg-card p-6 shadow-xs"
              >
                <div className="mb-4 flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h2 className="text-base font-bold text-foreground">
                    Encrypted Courier &amp; BDCourier Vault (AES-256-GCM)
                  </h2>
                </div>
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <AppSelect
                      value={provider}
                      onValueChange={setProvider}
                      options={[
                        { value: 'STEADFAST', label: 'Steadfast Courier' },
                        { value: 'PATHAO', label: 'Pathao Courier' },
                        { value: 'REDX', label: 'RedX Courier' },
                        { value: 'BDCOURIER', label: 'BDCourier Fraud API' },
                        { value: 'SMS_GATEWAY', label: 'BD SMS Gateway' },
                        { value: 'PAYMENT_GATEWAY', label: 'EPS / bKash / SSLCommerz' },
                      ]}
                    />
                    <Input
                      required
                      value={credLabel}
                      onChange={(e) => setCredLabel(e.target.value)}
                      placeholder="Label"
                    />
                  </div>
                  <Input
                    required
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={
                      provider === 'PATHAO'
                        ? 'Client ID *'
                        : provider === 'REDX'
                          ? 'RedX API Access Token *'
                          : 'API Key / Bearer Token *'
                    }
                  />
                  {provider !== 'BDCOURIER' &&
                    provider !== 'REDX' &&
                    provider !== 'SMS_GATEWAY' && (
                      <Input
                        type="password"
                        value={secretKeyInput}
                        onChange={(e) => setSecretKeyInput(e.target.value)}
                        placeholder={
                          provider === 'PATHAO'
                            ? 'Client Secret *'
                            : 'Secret Key (encrypted at rest)'
                        }
                      />
                    )}
                  {provider === 'SMS_GATEWAY' && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        required
                        value={smsSenderId}
                        onChange={(e) => setSmsSenderId(e.target.value)}
                        placeholder="Sender ID (e.g. 8809617612345) *"
                      />
                      <Input
                        value={smsApiUrl}
                        onChange={(e) => setSmsApiUrl(e.target.value)}
                        placeholder="BulkSMSBD API URL"
                      />
                    </div>
                  )}
                  {provider === 'PATHAO' && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input
                        required
                        value={pathaoUsername}
                        onChange={(e) => setPathaoUsername(e.target.value)}
                        placeholder="Pathao Username *"
                      />
                      <Input
                        required
                        type="password"
                        value={pathaoPassword}
                        onChange={(e) => setPathaoPassword(e.target.value)}
                        placeholder="Password *"
                      />
                      <Input
                        required
                        value={pathaoStoreId}
                        onChange={(e) => setPathaoStoreId(e.target.value)}
                        placeholder="Store ID *"
                        className="font-mono"
                      />
                    </div>
                  )}
                  {provider === 'REDX' && (
                    <Input
                      value={redxArea}
                      onChange={(e) => setRedxArea(e.target.value)}
                      placeholder="Default Delivery Area (e.g. Dhaka)"
                    />
                  )}
                  <Button type="submit">Encrypt &amp; Save Credentials</Button>
                </div>
                {biz.integrationCredentials.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    {biz.integrationCredentials.map((c) => (
                      <Badge key={c.id} variant="success">
                        {c.provider} · {c.label}
                      </Badge>
                    ))}
                  </div>
                )}
              </form>

              <form
                onSubmit={generateConnector}
                className="rounded-xl border border-border bg-card p-6 shadow-xs"
              >
                <h2 className="mb-4 text-base font-bold text-foreground">
                  Storefront Connectors (Custom SDK · WooCommerce · Shopify)
                </h2>
                <div className="space-y-3">
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <AppSelect
                      value={newConnPlatform}
                      onValueChange={(v) =>
                        setNewConnPlatform(v as 'CUSTOM' | 'WOOCOMMERCE' | 'SHOPIFY')
                      }
                      options={[
                        { value: 'CUSTOM', label: 'Custom Next.js / SDK' },
                        { value: 'WOOCOMMERCE', label: 'WooCommerce Plugin' },
                        { value: 'SHOPIFY', label: 'Shopify Webhook' },
                      ]}
                    />
                    <Input
                      required
                      value={newConnDomain}
                      onChange={(e) => setNewConnDomain(e.target.value)}
                      placeholder="Store URL (e.g. https://khamariagro.com)"
                      className="sm:col-span-2"
                    />
                  </div>
                  <Input
                    value={newConnWebhook}
                    onChange={(e) => setNewConnWebhook(e.target.value)}
                    placeholder="Optional Outbound Webhook URL (https://.../api/webhooks/biznex)"
                  />
                  <Button type="submit" variant="brand">
                    Generate Connector Key
                  </Button>
                </div>
                {freshConnKey && (
                  <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3.5 font-mono text-sm dark:border-amber-900 dark:bg-amber-950/35">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">Key: {freshConnKey.apiKeyOnce}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          navigator.clipboard.writeText(freshConnKey.apiKeyOnce);
                          toast.success('Copied API key');
                        }}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        Webhook: {freshConnKey.webhookSecretOnce}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          navigator.clipboard.writeText(freshConnKey.webhookSecretOnce);
                          toast.success('Copied Webhook Secret');
                        }}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
                <ul className="mt-4 space-y-2.5 text-sm">
                  {biz.websiteConnectors.map((wc) => (
                    <li
                      key={wc.id}
                      className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-foreground">
                            {wc.domain}
                          </span>
                          <Badge variant={wc.isActive ? 'success' : 'secondary'}>
                            {wc.isActive ? 'ACTIVE' : 'PAUSED'}
                          </Badge>
                          <Badge variant="outline">
                            {wc.platform || 'CUSTOM'} · {wc.apiKeyPrefix}…
                          </Badge>
                        </div>
                        <p className="truncate text-sm text-muted-foreground">
                          Webhook: {wc.webhookUrl || 'Not configured'}
                          {wc.lastEventAt
                            ? ` · Last event ${new Date(wc.lastEventAt).toLocaleString()}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditConnector(wc)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!wc.webhookUrl || pingingConnId === wc.id}
                          onClick={() => void sendConnectorPing(wc.id)}
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>
                            {pingingConnId === wc.id ? 'Sending...' : 'Test Ping'}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSnippetConn(wc);
                            setSnippetFramework('NEXTJS');
                          }}
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          <span>Setup</span>
                        </Button>
                      </div>
                    </li>
                  ))}
                  {biz.websiteConnectors.length === 0 && (
                    <li className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                      No storefront connectors configured yet. Generate a key above to
                      link Khamari Agro, Axvoro BD, or WooCommerce.
                    </li>
                  )}
                </ul>
              </form>

              <section className="rounded-xl border border-border bg-card p-6 shadow-xs lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Webhook className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <div>
                      <h2 className="text-base font-bold text-foreground">
                        Outbound Webhook Delivery Telemetry
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        HMAC-SHA256 signed real-time events (`order.status_changed`,
                        `order.dispatched`, `stock.updated`, `catalog.updated`,
                        `coupon.updated`)
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-56">
                      <AppSelect
                        value={deliveryConnectorFilter}
                        onValueChange={setDeliveryConnectorFilter}
                        options={[
                          { value: 'ALL', label: 'All Storefront Connectors' },
                          ...biz.websiteConnectors.map((wc) => ({
                            value: wc.id,
                            label: wc.domain,
                          })),
                        ]}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={deliveriesLoading}
                      onClick={() => void loadDeliveries(deliveryConnectorFilter)}
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${deliveriesLoading ? 'animate-spin' : ''}`}
                      />
                      <span>Refresh</span>
                    </Button>
                  </div>
                </div>

                {deliveries.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    No webhook delivery attempts recorded yet. Configure a connector
                    webhook URL and click &ldquo;Test Ping&rdquo; or update an order
                    status.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border bg-muted/50 text-sm text-muted-foreground">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">Event</th>
                          <th className="px-3.5 py-2.5 font-semibold">Target</th>
                          <th className="px-3.5 py-2.5 font-semibold">Status</th>
                          <th className="px-3.5 py-2.5 font-semibold">HTTP / Latency</th>
                          <th className="px-3.5 py-2.5 font-semibold">Attempts</th>
                          <th className="px-3.5 py-2.5 font-semibold">Response</th>
                          <th className="px-3.5 py-2.5 font-semibold">Time</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {deliveries.map((d) => (
                          <tr key={d.id} className="hover:bg-muted/30">
                            <td className="px-3.5 py-2.5 font-mono font-semibold text-foreground">
                              {d.eventName}
                            </td>
                            <td className="max-w-xs truncate px-3.5 py-2.5 text-muted-foreground">
                              {d.connector?.domain || d.targetUrl}
                            </td>
                            <td className="px-3.5 py-2.5">
                              <Badge
                                variant={
                                  d.status === 'SUCCESS' ? 'success' : 'destructive'
                                }
                              >
                                {d.status}
                              </Badge>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-foreground">
                              {d.httpStatus ?? 'ERR'} · {d.durationMs ?? 0}ms
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-muted-foreground">
                              #{d.attemptCount}
                            </td>
                            <td className="max-w-xs truncate px-3.5 py-2.5 text-muted-foreground">
                              {d.responseSnippet || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-muted-foreground">
                              {new Date(d.createdAt).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={replayingLogId === d.id}
                                onClick={() => void replayWebhookLog(d.id)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>
                                  {replayingLogId === d.id ? 'Replaying...' : 'Replay'}
                                </span>
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* External Storefront SKU / Slug Mapping */}
              <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
                      <Link2 className="h-4 w-4 text-teal-600" />
                      <span>External Storefront SKU &amp; Slug Mapping</span>
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Map external website product slugs or SKUs (e.g.{' '}
                      <code className="font-mono text-xs">khamari-smart-weeder</code>) to
                      canonical Biznex variants so online orders and stock checks never
                      orphan.
                    </p>
                  </div>
                  <Badge variant="outline">{skuMappings.length} Mapped</Badge>
                </div>

                <form
                  onSubmit={saveSkuMapping}
                  className="mb-5 grid gap-3 sm:grid-cols-4"
                >
                  <div className="space-y-1">
                    <Label>External Storefront SKU / Slug *</Label>
                    <Input
                      required
                      placeholder="e.g. khamari-smart-weeder"
                      value={newExtSku}
                      onChange={(e) => setNewExtSku(e.target.value)}
                      className="font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Target Biznex Product Variant *</Label>
                    <AppSelect
                      value={newExtVariantId}
                      onValueChange={(v) => setNewExtVariantId(v)}
                      placeholder="Select Biznex SKU..."
                      options={variantOptions.map((o) => ({
                        value: o.id,
                        label: o.label,
                      }))}
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label>Note</Label>
                      <Input
                        placeholder="Optional note"
                        value={newExtNote}
                        onChange={(e) => setNewExtNote(e.target.value)}
                      />
                    </div>
                    <Button type="submit" variant="brand" disabled={savingSkuMapping}>
                      {savingSkuMapping ? 'Saving...' : 'Map SKU'}
                    </Button>
                  </div>
                </form>

                {skuMappings.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                    No external SKU mappings yet. Add one above if your storefront sends a
                    product slug or legacy SKU that differs from your Biznex SKU.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="px-3.5 py-2.5 font-semibold">
                            External SKU / Slug
                          </th>
                          <th className="px-3.5 py-2.5 font-semibold">
                            Biznex Canonical SKU
                          </th>
                          <th className="px-3.5 py-2.5 font-semibold">
                            Product &amp; Variant
                          </th>
                          <th className="px-3.5 py-2.5 font-semibold">Note</th>
                          <th className="px-3.5 py-2.5 text-right font-semibold">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {skuMappings.map((m) => (
                          <tr key={m.id} className="hover:bg-muted/30">
                            <td className="px-3.5 py-2.5 font-mono font-semibold text-foreground">
                              {m.externalSku}
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-teal-700 dark:text-teal-400">
                              {m.variant.sku}
                            </td>
                            <td className="px-3.5 py-2.5 text-foreground">
                              {m.variant.product.name}
                              {m.variant.variantName ? ` — ${m.variant.variantName}` : ''}
                            </td>
                            <td className="px-3.5 py-2.5 text-muted-foreground">
                              {m.note || '—'}
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void removeSkuMapping(m.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Remove</span>
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </section>
          )}

          {/* TAB 3: MODULES & PROFILE SETTINGS */}
          {activeTab === 'SETTINGS' && (
            <div className="space-y-6">
              <form
                onSubmit={saveBusinessProfile}
                className="rounded-xl border border-border bg-card p-6 shadow-xs"
              >
                <h2 className="mb-4 text-base font-bold text-foreground">
                  Business Identity &amp; Invoice Header Settings
                </h2>
                <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Business Name *</Label>
                    <Input
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Invoice Prefix *</Label>
                    <Input
                      required
                      value={pPrefix}
                      onChange={(e) => setPPrefix(e.target.value.toUpperCase())}
                      className="font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Hotline / Phone</Label>
                    <Input value={pPhone} onChange={(e) => setPPhone(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Support Email</Label>
                    <Input value={pEmail} onChange={(e) => setPEmail(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Address</Label>
                    <Input
                      value={pAddress}
                      onChange={(e) => setPAddress(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Building / Factory Info</Label>
                    <Input
                      value={pBuilding}
                      onChange={(e) => setPBuilding(e.target.value)}
                    />
                  </div>
                </div>
                <Button type="submit" disabled={savingProfile} className="mt-5">
                  {savingProfile ? 'Saving...' : 'Save Business Profile'}
                </Button>
              </form>

              <form
                onSubmit={saveOperationalSettings}
                className="rounded-xl border border-border bg-card p-6 shadow-xs"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Operations, Shipping Zones, Fraud Guard &amp; WhatsApp Rules
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Defaults used across Orders Desk, Courier Auto-Booking, and
                      Storefront sync
                    </p>
                  </div>
                  <Button type="submit" variant="brand" disabled={savingOpSettings}>
                    {savingOpSettings ? 'Saving Rules...' : 'Save Operational Rules'}
                  </Button>
                </div>

                <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label>Default Courier Partner</Label>
                    <AppSelect
                      value={opSettings.defaultCourier}
                      onValueChange={(v) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          defaultCourier:
                            v as BusinessOperationalSettings['defaultCourier'],
                        }))
                      }
                      options={[
                        { value: 'STEADFAST', label: 'Steadfast Courier' },
                        { value: 'PATHAO', label: 'Pathao Courier' },
                        { value: 'REDX', label: 'RedX Courier' },
                        { value: 'MANUAL', label: 'Manual / Own Rider' },
                      ]}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Inside Dhaka Charge (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.defaultInsideDhakaBdt}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          defaultInsideDhakaBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sub-Dhaka (Gazipur/Narayanganj) (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.defaultSubDhakaBdt}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          defaultSubDhakaBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Outside Dhaka Charge (৳)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.defaultOutsideDhakaBdt}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          defaultOutsideDhakaBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Free Shipping Min Order (৳, 0 = off)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.freeShippingMinOrderBdt}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          freeShippingMinOrderBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Duplicate Detection Window (Hours)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={720}
                      value={opSettings.duplicateWindowHours}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          duplicateWindowHours: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Auto-Risk BDCourier Threshold (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={100}
                      value={opSettings.fraudAutoRiskThresholdPct}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          fraudAutoRiskThresholdPct: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Expense Approval Threshold (৳, 0 = off)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.expenseApprovalThresholdBdt ?? 0}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          expenseApprovalThresholdBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>PO Approval Threshold (৳, 0 = off)</Label>
                    <Input
                      type="number"
                      min={0}
                      value={opSettings.poApprovalThresholdBdt ?? 0}
                      onChange={(e) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          poApprovalThresholdBdt: Number(e.target.value),
                        }))
                      }
                      className="font-mono"
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 p-3.5">
                    <div>
                      <p className="text-sm font-semibold text-foreground">
                        Auto-Book Courier on Confirm
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Use default courier on 1-click confirm
                      </p>
                    </div>
                    <Switch
                      checked={opSettings.autoBookCourierOnConfirm}
                      onCheckedChange={(v) =>
                        setOpSettings((prev) => ({
                          ...prev,
                          autoBookCourierOnConfirm: Boolean(v),
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="mt-4 space-y-1.5">
                  <Label>Thermal Sticker / Invoice Footer Note</Label>
                  <Input
                    value={opSettings.invoiceFooterNote}
                    onChange={(e) =>
                      setOpSettings((prev) => ({
                        ...prev,
                        invoiceFooterNote: e.target.value,
                      }))
                    }
                    placeholder="e.g., পণ্য হাতে পেয়ে চেক করে রিসিভ করুন। হেল্পলাইন: 017XXXXXXXX"
                  />
                </div>

                <div className="mt-5 rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-900 dark:bg-teal-950/20">
                  <p className="mb-1 text-sm font-bold text-foreground">
                    Permanent Machinery Investment (CAPEX) Payback Rule
                  </p>
                  <p className="mb-3 text-sm text-muted-foreground">
                    Keep fixed equipment investments (Laser machine, welding/cutting
                    setup) separate from daily product costing so slow months never show
                    artificial losses.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>Payback Allocation Mode</Label>
                      <AppSelect
                        value={opSettings.capexRecoveryMode}
                        onValueChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            capexRecoveryMode: v as typeof opSettings.capexRecoveryMode,
                          }))
                        }
                        options={[
                          {
                            value: 'REVENUE_PCT',
                            label: '% of Monthly Revenue (Recommended)',
                          },
                          {
                            value: 'PROFIT_PCT',
                            label: '% of Operating Profit (Safe Reserve)',
                          },
                          {
                            value: 'SEPARATE_ONLY',
                            label: 'Track ROI Separately (No Deduction)',
                          },
                          {
                            value: 'FIXED_DEPRECIATION',
                            label: 'Fixed Straight-Line (Tax / CA)',
                          },
                        ]}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Payback Reserve Rate (%)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={opSettings.capexRecoveryPct}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            capexRecoveryPct: Number(e.target.value),
                          }))
                        }
                        className="font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Show Tax Dep. on Ops View
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Off = clean daily EBITDA
                        </p>
                      </div>
                      <Switch
                        checked={opSettings.includeDepreciationInOperatingPnl}
                        onCheckedChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            includeDepreciationInOperatingPnl: Boolean(v),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 dark:border-indigo-900 dark:bg-indigo-950/20">
                  <div className="mb-3 flex items-center gap-2">
                    <BellRing className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <p className="text-sm font-bold text-foreground">
                      Scheduled Automation &amp; Operational Alert Preferences
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1.5">
                      <Label>Alert Recipient Phone (BD Mobile)</Label>
                      <Input
                        value={opSettings.autoAlertPhone ?? ''}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            autoAlertPhone: e.target.value,
                          }))
                        }
                        placeholder="017XXXXXXXX (fallback: business phone)"
                        className="font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Low-Stock SMS Alerts
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Daily 09:00 Dhaka scan
                        </p>
                      </div>
                      <Switch
                        checked={opSettings.enableLowStockAlerts ?? true}
                        onCheckedChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            enableLowStockAlerts: Boolean(v),
                          }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          FEFO Expiry Alerts
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Batches expiring &lt; 30d
                        </p>
                      </div>
                      <Switch
                        checked={opSettings.enableFefoExpiryAlerts ?? true}
                        onCheckedChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            enableFefoExpiryAlerts: Boolean(v),
                          }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          Auto Courier Polling
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Sync parcels every 30 min
                        </p>
                      </div>
                      <Switch
                        checked={opSettings.enableAutoCourierPolling ?? true}
                        onCheckedChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            enableAutoCourierPolling: Boolean(v),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900 dark:bg-amber-950/20">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-foreground">
                        Bangladesh NBR VAT &amp; Mushak-6.3 Tax Configuration
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Opt-in VAT split into GL 2300 (VAT &amp; Tax Payable) on delivered/POS
                        orders &amp; official Mushak-6.3 Tax Invoices
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        Enable Auto-VAT
                      </span>
                      <Switch
                        checked={opSettings.vatEnabled ?? false}
                        onCheckedChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            vatEnabled: Boolean(v),
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="space-y-1.5">
                      <Label>13-Digit NBR BIN</Label>
                      <Input
                        value={opSettings.binNumber ?? ''}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            binNumber: e.target.value,
                          }))
                        }
                        placeholder="001234567-0102"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>12-Digit e-TIN</Label>
                      <Input
                        value={opSettings.tinNumber ?? ''}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            tinNumber: e.target.value,
                          }))
                        }
                        placeholder="123456789012"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Default VAT Rate (%)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={opSettings.defaultVatRatePct ?? 15}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            defaultVatRatePct: Number(e.target.value),
                          }))
                        }
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>VAT Pricing Mode</Label>
                      <AppSelect
                        value={opSettings.vatPricingMode ?? 'INCLUSIVE'}
                        onValueChange={(v) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            vatPricingMode: v as 'INCLUSIVE' | 'EXCLUSIVE',
                          }))
                        }
                        options={[
                          { value: 'INCLUSIVE', label: 'Inclusive (MRP Retail)' },
                          { value: 'EXCLUSIVE', label: 'Exclusive (+VAT B2B)' },
                        ]}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Mushak-6.3 Prefix</Label>
                      <Input
                        value={opSettings.mushakSeriesPrefix ?? 'M63'}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            mushakSeriesPrefix: e.target.value.toUpperCase(),
                          }))
                        }
                        placeholder="M63"
                        className="font-mono uppercase"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-5 border-t border-border pt-4">
                  <p className="mb-3 text-sm font-bold text-foreground">
                    WhatsApp Moderator Templates (Variables: {'{name}'}, {'{orderNumber}'}
                    , {'{total}'}, {'{businessName}'})
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Order Confirmation (Bangla)</Label>
                      <Textarea
                        rows={2}
                        value={opSettings.whatsappTemplates.confirmBn}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            whatsappTemplates: {
                              ...prev.whatsappTemplates,
                              confirmBn: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>No Answer Follow-Up (Bangla)</Label>
                      <Textarea
                        rows={2}
                        value={opSettings.whatsappTemplates.noAnswerBn}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            whatsappTemplates: {
                              ...prev.whatsappTemplates,
                              noAnswerBn: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Advance Payment Request (Bangla)</Label>
                      <Textarea
                        rows={2}
                        value={opSettings.whatsappTemplates.advancePaymentBn}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            whatsappTemplates: {
                              ...prev.whatsappTemplates,
                              advancePaymentBn: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Abandoned Checkout Recovery (Bangla)</Label>
                      <Textarea
                        rows={2}
                        value={opSettings.whatsappTemplates.abandonedBn}
                        onChange={(e) =>
                          setOpSettings((prev) => ({
                            ...prev,
                            whatsappTemplates: {
                              ...prev.whatsappTemplates,
                              abandonedBn: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </form>

              <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <h2 className="text-base font-bold text-foreground">
                        Automation &amp; Nightly Reconciliation Console
                      </h2>
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      BullMQ Cron Schedules: Courier Sync (every 30m) · Low-Stock &amp; FEFO
                      Alerts (09:00 Dhaka) · Trial Balance &amp; Inventory Reconciliation (02:00
                      Dhaka)
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      disabled={runningJob !== null}
                      onClick={() => triggerAutomationJob('reconcile')}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {runningJob === 'reconcile'
                        ? 'Reconciling...'
                        : 'Run Reconciliation Now'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={runningJob !== null}
                      onClick={() => triggerAutomationJob('alerts')}
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      {runningJob === 'alerts'
                        ? 'Scanning...'
                        : 'Run Low-Stock & Expiry Alerts'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={runningJob !== null}
                      onClick={() => triggerAutomationJob('courier-sync')}
                    >
                      <Truck className="h-3.5 w-3.5" />
                      {runningJob === 'courier-sync'
                        ? 'Syncing...'
                        : 'Trigger Courier Sync'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => loadAutomationRuns()}
                      title="Refresh Run History"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${automationLoading ? 'animate-spin' : ''}`}
                      />
                    </Button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3">Timestamp</th>
                        <th className="py-2 pr-3">Job Type</th>
                        <th className="py-2 pr-3">Trigger</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3 text-right">Duration</th>
                        <th className="py-2">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {automationRuns.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-6 text-center text-sm text-muted-foreground"
                          >
                            No automation runs recorded yet. Click any action above to run an
                            instant check.
                          </td>
                        </tr>
                      ) : (
                        automationRuns.map((run) => (
                          <tr key={run.id} className="hover:bg-muted/40">
                            <td className="whitespace-nowrap py-2 pr-3 font-mono text-xs text-muted-foreground">
                              {new Date(run.createdAt).toLocaleString()}
                            </td>
                            <td className="whitespace-nowrap py-2 pr-3 font-mono text-xs font-semibold text-foreground">
                              {run.jobType}
                            </td>
                            <td className="whitespace-nowrap py-2 pr-3">
                              <Badge variant="outline">{run.triggeredBy}</Badge>
                            </td>
                            <td className="whitespace-nowrap py-2 pr-3">
                              <Badge
                                variant={
                                  run.status === 'SUCCESS'
                                    ? 'default'
                                    : run.status === 'FAILED'
                                      ? 'destructive'
                                      : 'secondary'
                                }
                              >
                                {run.status}
                              </Badge>
                            </td>
                            <td className="whitespace-nowrap py-2 pr-3 text-right font-mono text-xs text-muted-foreground">
                              {run.durationMs}ms
                            </td>
                            <td className="py-2 text-xs text-foreground">
                              {run.summaryText}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
                <div className="mb-4 flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h2 className="text-sm font-bold text-foreground">
                    Active Module Toggles (Live Per-Business Configuration)
                  </h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {(
                    Object.keys(biz.featureFlags) as Array<keyof BusinessFeatureFlags>
                  ).map((key) => {
                    const enabled = biz.featureFlags[key];
                    return (
                      <div
                        key={key}
                        className={`flex flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                          enabled
                            ? 'border-teal-500/60 bg-teal-50/60 text-foreground dark:border-teal-700 dark:bg-teal-950/35'
                            : 'border-border bg-muted/40 text-muted-foreground'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-foreground">{key}</span>
                          <Switch
                            checked={enabled}
                            onCheckedChange={() => toggleFlag(key)}
                            aria-label={`Toggle ${key}`}
                          />
                        </div>
                        <p className="mt-2 text-sm leading-snug text-muted-foreground">
                          {FLAG_DESCRIPTIONS[key]}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: CHART OF ACCOUNTS & TRIAL BALANCE */}
          {activeTab === 'COA' && trial && (
            <section className="rounded-xl border border-border bg-card p-6 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <BookOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <h2 className="text-base font-bold text-foreground">
                    Auto Double-Entry Chart of Accounts
                  </h2>
                  <Badge
                    variant="outline"
                    className="font-mono text-teal-800 dark:text-teal-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Dr: {formatBdt(trial.totalDebitPoisha)} · Cr:{' '}
                    {formatBdt(trial.totalCreditPoisha)}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={coaSearch}
                      onChange={(e) => setCoaSearch(e.target.value)}
                      placeholder="Search code or account..."
                      className="pl-9"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      exportToCsv(
                        `${biz.slug}-trial-balance.csv`,
                        ['Code', 'Account Name', 'Type', 'Net Balance (BDT)'],
                        filteredCoa.map((a) => [
                          a.code,
                          a.name,
                          a.type,
                          poishaToBdt(a.netBalancePoisha),
                        ]),
                      )
                    }
                  >
                    <Download className="h-4 w-4" />
                    <span>CSV</span>
                  </Button>
                  <Button asChild size="sm">
                    <Link href={`/b/${businessId}/accounting`}>
                      Open Full CFO Accounting
                    </Link>
                  </Button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Code</th>
                      <th className="px-3.5 py-2.5 font-semibold">Account Name</th>
                      <th className="px-3.5 py-2.5 font-semibold">Type</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {filteredCoa.map((a) => (
                      <tr key={a.id} className="hover:bg-muted/30">
                        <td className="px-3.5 py-2.5 font-mono font-bold text-foreground">
                          {a.code}
                        </td>
                        <td className="px-3.5 py-2.5 text-foreground">{a.name}</td>
                        <td className="px-3.5 py-2.5">
                          <Badge variant="secondary">{a.type}</Badge>
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-foreground tabular-nums">
                          {formatBdt(a.netBalancePoisha)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Edit Website Connector Modal */}
          <Modal
            open={Boolean(editConn)}
            onClose={() => setEditConn(null)}
            title="Edit Storefront Connector"
            subtitle={
              editConn ? `${editConn.domain} (${editConn.apiKeyPrefix}…)` : undefined
            }
            size="md"
          >
            <form onSubmit={saveConnectorUpdate} className="space-y-4">
              <div className="space-y-1.5">
                <Label>Connector Name</Label>
                <Input
                  required
                  value={editConnName}
                  onChange={(e) => setEditConnName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Outbound Webhook URL</Label>
                <Input
                  value={editConnWebhook}
                  onChange={(e) => setEditConnWebhook(e.target.value)}
                  placeholder="https://storefront.example.com/api/webhooks/biznex"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Connector Active
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Allow inbound API requests and outbound HMAC webhook broadcasts
                  </p>
                </div>
                <Switch
                  checked={editConnActive}
                  onCheckedChange={setEditConnActive}
                  aria-label="Toggle connector active"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditConn(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="brand" disabled={savingConn}>
                  {savingConn ? 'Saving...' : 'Save Connector'}
                </Button>
              </div>
            </form>
          </Modal>

          {/* Storefront Integration Snippet Modal */}
          <Modal
            open={Boolean(snippetConn)}
            onClose={() => setSnippetConn(null)}
            title="Two-Way Storefront Bridge Setup"
            subtitle={
              snippetConn
                ? `${snippetConn.domain} · API Prefix ${snippetConn.apiKeyPrefix}…`
                : undefined
            }
            size="lg"
          >
            <div className="space-y-4 text-sm">
              <Tabs
                value={snippetFramework}
                onValueChange={(v) => setSnippetFramework(v as 'NEXTJS' | 'EXPRESS')}
              >
                <TabsList>
                  <TabsTrigger value="NEXTJS">Next.js (Khamari Agro)</TabsTrigger>
                  <TabsTrigger value="EXPRESS">Express.js (Axvoro BD)</TabsTrigger>
                </TabsList>
              </Tabs>

              {snippetFramework === 'NEXTJS' ? (
                <div className="space-y-3">
                  <p className="text-muted-foreground">
                    Add these environment variables in your Next.js storefront
                    `.env.local` (already wired in `src/lib/biznex.ts`,
                    `src/actions/orderActions.ts`, and `/api/webhooks/biznex`):
                  </p>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-slate-950 p-3.5 font-mono text-sm text-emerald-300">
                    {`BIZNEX_API_URL=http://localhost:4000
BIZNEX_API_KEY=${snippetConn?.apiKeyPrefix || 'bzn_live_xxx'}<full_key_from_creation>
BIZNEX_WEBHOOK_SECRET=<webhook_secret_from_creation>

# Webhook Callback URL to configure on this connector:
# https://your-khamari-domain.com/api/webhooks/biznex`}
                  </pre>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-muted-foreground">
                    Add these environment variables in `axvoro-bd-server/.env` (already
                    wired in `src/app/lib/biznex.ts`, `order.service.ts`, and `POST
                    /api/webhooks/biznex`):
                  </p>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-slate-950 p-3.5 font-mono text-sm text-sky-300">
                    {`BIZNEX_API_URL=http://localhost:4000
BIZNEX_API_KEY=${snippetConn?.apiKeyPrefix || 'bzn_live_xxx'}<full_key_from_creation>
BIZNEX_WEBHOOK_SECRET=<webhook_secret_from_creation>

# Webhook Callback URL to configure on this connector:
# https://api.axvorobd.com/api/webhooks/biznex`}
                  </pre>
                </div>
              )}

              <div className="rounded-lg border border-border bg-muted/40 p-3.5 space-y-1.5">
                <p className="font-semibold text-foreground">
                  Available Two-Way Bridge Endpoints (`X-Biznex-Api-Key`)
                </p>
                <ul className="space-y-1 font-mono text-sm text-muted-foreground">
                  <li>POST /connect/orders — Push online orders (idempotent)</li>
                  <li>
                    GET /connect/catalog/products — Fetch active products, SKUs &amp; live
                    stock
                  </li>
                  <li>GET /connect/catalog/stock?skus=SKU1,SKU2 — Live sellable stock</li>
                  <li>
                    POST /connect/fraud/check — BDCourier + cross-brand blacklist score
                  </li>
                  <li>POST /connect/coupons/validate — Validate ERP promo codes</li>
                  <li>
                    GET /connect/orders/:ref/track — Live status &amp; courier tracking
                  </li>
                </ul>
              </div>
            </div>
          </Modal>

          <CashBoxModal
            businessId={businessId}
            open={cashBoxOpen}
            onClose={() => setCashBoxOpen(false)}
            onSuccess={() => void load()}
          />
        </div>
      )}
    </AppShell>
  );
}
