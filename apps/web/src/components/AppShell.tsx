'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Building2,
  Calculator,
  Check,
  ChevronsUpDown,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  PlusCircle,
  Search,
  ShieldAlert,
  Sun,
  Users,
  X,
  BookOpen,
  Factory,
  Package,
  ShoppingCart,
  Store,
  Truck,
  KeyRound,
  Sliders,
  Megaphone,
  Handshake,
  Wrench,
  Boxes,
  Receipt,
  ClipboardList,
  CreditCard,
  UserCheck,
  TrendingUp,
  Languages,
  Keyboard,
  MessageSquare,
  Tag,
  Sparkles,
  BarChart3,
  ShoppingBag,
} from 'lucide-react';
import type { BusinessFeatureFlags } from '@biznex/shared';
import { apiRequest, clearStoredTokens, getStoredTokens } from '@/lib/api';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Modal,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';

export interface SessionBusiness {
  id: string;
  name: string;
  slug: string;
  invoicePrefix: string;
  templateKey: string;
  featureFlags: BusinessFeatureFlags;
  role: string;
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  isSuperAdmin: boolean;
  totpEnabled: boolean;
  organization: {
    id: string;
    name: string;
    slug: string;
    currency: string;
    timezone: string;
  };
  businesses: SessionBusiness[];
}

interface AppShellProps {
  activeBusinessId?: string;
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'biznex_sidebar_collapsed';
const UI_MODE_KEY = 'biznex_ui_mode';

export function AppShell({ activeBusinessId, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { locale, toggleLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();

  const [mounted, setMounted] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [uiMode, setUiMode] = useState<'SIMPLE' | 'PRO'>('SIMPLE');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
      const savedMode = window.localStorage.getItem(UI_MODE_KEY);
      if (savedMode === 'PRO' || savedMode === 'SIMPLE') {
        setUiMode(savedMode);
      }
    } catch {
      // ignore
    }
  }, []);

  function toggleUiMode() {
    setUiMode((prev) => {
      const next = prev === 'SIMPLE' ? 'PRO' : 'SIMPLE';
      try {
        window.localStorage.setItem(UI_MODE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (
        e.key === '?' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target instanceof HTMLSelectElement)
      ) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      router.replace('/login');
      return;
    }

    apiRequest<SessionUser>('/auth/me')
      .then((me) => setUser(me))
      .catch(() => {
        clearStoredTokens();
        router.replace('/login');
      })
      .finally(() => setLoading(false));
  }, [router]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  async function handleLogout() {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: { refreshToken },
        auth: false,
      }).catch(() => {});
    }
    clearStoredTokens();
    router.replace('/login');
  }

  const activeBusiness =
    activeBusinessId && user
      ? user.businesses.find((b) => b.id === activeBusinessId)
      : undefined;
  const flags = activeBusiness?.featureFlags;

  const motherLinks = useMemo(() => {
    if (uiMode === 'SIMPLE') {
      const isBn = locale === 'bn';
      return [
        { href: '/mother', label: isBn ? 'সব ব্যবসার ড্যাশবোর্ড' : 'All Businesses', icon: LayoutDashboard },
        { href: '/mother/orders', label: isBn ? 'সব অনলাইন অর্ডার' : 'All Orders', icon: ShoppingCart },
        { href: '/mother/businesses/new', label: isBn ? 'নতুন ব্যবসা খুলুন' : 'Add New Business', icon: PlusCircle },
        { href: '/mother/hq-expenses', label: isBn ? 'হেড অফিস খরচ' : 'Head Office Expenses', icon: Receipt },
        { href: '/mother/users', label: isBn ? 'কর্মী ও পারমিশন' : 'Team & Staff', icon: Users },
        { href: '/mother/billing', label: isBn ? 'প্ল্যান ও সিকিউরিটি' : 'Plan & Security', icon: CreditCard },
      ];
    }
    return [
      { href: '/mother', label: t.nav.motherDashboard, icon: LayoutDashboard },
      { href: '/mother/orders', label: t.nav.unifiedOrders, icon: ShoppingCart },
      { href: '/mother/customers', label: t.nav.motherCustomers, icon: Users },
      { href: '/mother/businesses/new', label: t.nav.createBusiness, icon: PlusCircle },
      { href: '/mother/hq-expenses', label: t.nav.hqExpenses, icon: Receipt },
      { href: '/mother/billing', label: t.nav.billing, icon: CreditCard },
      { href: '/mother/fraud', label: t.nav.masterFraud, icon: ShieldAlert },
      { href: '/mother/users', label: t.nav.userManagement, icon: Users },
      { href: '/mother/simulator', label: t.nav.profitSimulator, icon: Calculator },
    ];
  }, [t, uiMode, locale]);

  const businessNavGroups = useMemo(() => {
    if (!activeBusiness) return [];
    const id = activeBusiness.id;
    const isBn = locale === 'bn';

    if (uiMode === 'SIMPLE') {
      const isCutnexStyle = Boolean(flags?.mtoJobs && !flags?.manufacturing);
      const isFactoryStyle = Boolean(flags?.manufacturing);

      if (isCutnexStyle) {
        return [
          {
            title: isBn ? 'দৈনিক কাজ (সহজ মোড)' : 'Daily Business (Simple)',
            items: [
              { href: `/b/${id}`, label: isBn ? 'ড্যাশবোর্ড' : 'Dashboard', icon: LayoutDashboard, enabled: true },
              { href: `/b/${id}/operations`, label: isBn ? 'লেজার জব ও বিক্রি' : 'Laser Jobs & Sell', icon: Wrench, enabled: true },
              { href: `/b/${id}/mto`, label: isBn ? 'জব বোর্ড ও রেমনেন্ট' : 'Job Board & Remnants', icon: ClipboardList, enabled: true },
              { href: `/b/${id}/procurement`, label: isBn ? 'ক্রয় ও বাকি (Buy)' : 'Buy & Due (বাকি)', icon: ShoppingBag, enabled: true },
              { href: `/b/${id}/catalog`, label: isBn ? 'সিট, গ্যাস ও স্টক' : 'Sheets & Stock', icon: Boxes, enabled: true },
              { href: `/b/${id}/expenses`, label: isBn ? 'খরচ, কর্মী ও মেশিন' : 'Expenses & Staff', icon: Receipt, enabled: true },
              { href: `/b/${id}/reports`, label: isBn ? 'রিপোর্ট ও ক্যাশ বক্স' : 'Reports & Cash Box', icon: BarChart3, enabled: true },
              { href: `/b/${id}?tab=settings`, label: isBn ? 'সেটিংস ও ওয়েবসাইট' : 'Settings & Website', icon: Sliders, enabled: true },
            ],
          },
        ];
      }

      return [
        {
          title: isBn ? 'দৈনিক কাজ (সহজ মোড)' : 'Daily Business (Simple)',
          items: [
            { href: `/b/${id}`, label: isBn ? 'ড্যাশবোর্ড' : 'Dashboard', icon: LayoutDashboard, enabled: true },
            { href: `/b/${id}/orders`, label: isBn ? 'অনলাইন অর্ডার' : 'Online Orders', icon: ShoppingCart, enabled: true },
            { href: `/b/${id}/pos`, label: isBn ? 'কাউন্টার বিক্রি (POS)' : 'Counter Sale (POS)', icon: Store, enabled: Boolean(flags?.offlinePos) },
            { href: `/b/${id}/procurement`, label: isBn ? 'ক্রয় ও বাকি (Buy)' : 'Buy & Due (বাকি)', icon: ShoppingBag, enabled: true },
            { href: `/b/${id}/catalog`, label: isBn ? 'পণ্য ও স্টক' : 'Products & Stock', icon: Boxes, enabled: true },
            { href: `/b/${id}/operations`, label: isBn ? 'ফ্যাক্টরি উৎপাদন' : 'Factory (Make)', icon: Factory, enabled: isFactoryStyle },
            { href: `/b/${id}/expenses`, label: isBn ? 'খরচ, অ্যাড ও কর্মী' : 'Expenses & Staff', icon: Receipt, enabled: true },
            { href: `/b/${id}/reports`, label: isBn ? 'রিপোর্ট ও ক্যাশ বক্স' : 'Reports & Cash Box', icon: BarChart3, enabled: true },
            { href: `/b/${id}?tab=settings`, label: isBn ? 'সেটিংস ও ওয়েবসাইট' : 'Settings & Website', icon: Sliders, enabled: true },
          ].filter((i) => i.enabled),
        },
      ];
    }

    return [
      {
        title: t.workspaceGroups.commerce,
        items: [
          { href: `/b/${id}`, label: t.workspaceNav.overview, icon: LayoutDashboard, enabled: true },
          { href: `/b/${id}/reports`, label: isBn ? 'সহজ রিপোর্ট ও ক্যাশ বক্স' : 'Owner Reports & Cash Box', icon: BarChart3, enabled: true },
          { href: `/b/${id}/operations`, label: t.workspaceNav.dailyOperations, icon: Calculator, enabled: true },
          { href: `/b/${id}/orders`, label: t.workspaceNav.orders, icon: ShoppingCart, enabled: true },
          { href: `/b/${id}/customers`, label: t.workspaceNav.customers, icon: Users, enabled: true },
          { href: `/b/${id}/pos`, label: t.workspaceNav.offlinePos, icon: Store, enabled: Boolean(flags?.offlinePos) },
          { href: `/b/${id}/couriers`, label: t.workspaceNav.couriers, icon: Truck, enabled: Boolean(flags?.courierCod) },
          { href: `/b/${id}/b2b`, label: t.workspaceNav.b2bDealers, icon: Handshake, enabled: Boolean(flags?.b2bDealers) },
        ].filter((i) => i.enabled),
      },
      {
        title: t.workspaceGroups.supplyChain,
        items: [
          { href: `/b/${id}/catalog`, label: t.workspaceNav.catalog, icon: Boxes, enabled: true },
          { href: `/b/${id}/inventory`, label: t.workspaceNav.inventory, icon: Package, enabled: true },
          { href: `/b/${id}/procurement`, label: t.workspaceNav.procurement, icon: ClipboardList, enabled: true },
        ],
      },
      {
        title: t.workspaceGroups.factoryWorkforce,
        items: [
          { href: `/b/${id}/production`, label: t.workspaceNav.production, icon: Factory, enabled: Boolean(flags?.manufacturing) },
          { href: `/b/${id}/mto`, label: t.workspaceNav.mtoJobs, icon: Wrench, enabled: Boolean(flags?.mtoJobs) },
          { href: `/b/${id}/workforce`, label: t.workspaceNav.workforce, icon: UserCheck, enabled: true },
        ].filter((i) => i.enabled),
      },
      {
        title: t.workspaceGroups.financeAnalytics,
        items: [
          { href: `/b/${id}/marketing`, label: t.workspaceNav.adSpend, icon: Megaphone, enabled: true },
          { href: `/b/${id}/coupons`, label: t.workspaceNav.coupons, icon: Tag, enabled: true },
          { href: `/b/${id}/sms`, label: t.workspaceNav.smsAutomation, icon: MessageSquare, enabled: true },
          { href: `/b/${id}/profitability`, label: t.workspaceNav.profitability, icon: TrendingUp, enabled: true },
          { href: `/b/${id}/expenses`, label: t.workspaceNav.expenses, icon: Receipt, enabled: true },
          { href: `/b/${id}/accounting`, label: t.workspaceNav.accounting, icon: BookOpen, enabled: true },
          { href: `/b/${id}?tab=integrations`, label: t.workspaceNav.integrations, icon: KeyRound, enabled: true },
          { href: `/b/${id}?tab=settings`, label: t.workspaceNav.settings, icon: Sliders, enabled: true },
        ],
      },
    ].filter((g) => g.items.length > 0);
  }, [activeBusiness, flags, t, uiMode, locale]);

  const quickActions = useMemo(() => {
    if (!activeBusiness) {
      return [
        { label: 'Create Fresh Business Workspace', href: '/mother/businesses/new', badge: 'Mother' },
        { label: 'Record Mother HQ Expense', href: '/mother/hq-expenses', badge: 'HQ' },
        { label: 'Add Phone to Fraud Blacklist', href: '/mother/fraud', badge: 'Risk' },
        { label: 'Invite Staff Member', href: '/mother/users', badge: 'RBAC' },
      ];
    }
    const id = activeBusiness.id;
    return [
      { label: '1-Step Quick Purchase (Buy & Due)', href: `/b/${id}/procurement?quick=1`, badge: 'Easy', enabled: true },
      { label: 'Cash Box (Add Money / Transfer)', href: `/b/${id}/reports?cashbox=1`, badge: 'Cash', enabled: true },
      { label: 'New Order (Online / Phone)', href: `/b/${id}/orders?new=1`, badge: 'Sell', enabled: true },
      { label: 'Open Counter POS', href: `/b/${id}/pos`, badge: 'POS', enabled: Boolean(flags?.offlinePos) },
      { label: 'Add Product or Raw Material', href: `/b/${id}/catalog`, badge: 'Item', enabled: true },
      { label: 'Record Expense (Rent / Bill)', href: `/b/${id}/expenses`, badge: 'Bill', enabled: true },
      { label: 'Daily Factory / Laser Job', href: `/b/${id}/operations`, badge: 'Work', enabled: true },
    ].filter((a) => a.enabled);
  }, [activeBusiness, flags]);

  const paletteShortcuts = useMemo(() => {
    if (!activeBusiness) {
      return [
        ...motherLinks.map((m) => ({ label: m.label, href: m.href })),
        ...(user?.businesses.map((b) => ({
          label: `Open ${b.name} (${b.invoicePrefix})`,
          href: `/b/${b.id}`,
        })) ?? []),
      ];
    }
    return businessNavGroups.flatMap((g) =>
      g.items.map((item) => ({ label: `${g.title}: ${item.label}`, href: item.href })),
    );
  }, [activeBusiness, motherLinks, businessNavGroups, user]);

  const currentPageLabel = useMemo(() => {
    if (!activeBusiness) {
      return motherLinks.find((m) => m.href === pathname)?.label || t.nav.motherDashboard;
    }
    for (const g of businessNavGroups) {
      const match = g.items.find((i) => !i.href.includes('?') && i.href === pathname);
      if (match) return match.label;
    }
    return t.workspaceNav.overview;
  }, [activeBusiness, motherLinks, businessNavGroups, pathname, t]);

  const initials = useMemo(() => {
    if (!user?.fullName) return 'BZ';
    return user.fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? '')
      .join('');
  }, [user]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
          <p className="text-sm font-medium">Loading Biznex ERP Workspace...</p>
        </div>
      </div>
    );
  }

  const renderSidebar = (isCompact: boolean) => (
    <div className="flex h-full w-full flex-col bg-slate-950 text-slate-100">
      <div
        className={`flex shrink-0 items-center border-b border-slate-800/80 ${
          isCompact ? 'justify-center px-2 py-4' : 'justify-between px-4 py-4'
        }`}
      >
        <Link href="/mother" className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-400 to-teal-600 text-base font-extrabold text-slate-950 shadow-sm">
            B
          </div>
          {!isCompact && (
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-white">
                {t.brand.name}
              </p>
              <p className="truncate text-xs text-slate-400">
                {user.organization.name}
              </p>
            </div>
          )}
        </Link>
        {!isCompact && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setMobileOpen(false)}
            className="text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </Button>
        )}
      </div>

      {/* Radix DropdownMenu Business Switcher */}
      {!isCompact && (
        <div className="shrink-0 border-b border-slate-800/80 p-3">
          <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            Workspace Switcher
          </p>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                className="w-full justify-between border-slate-700/80 bg-slate-900/90 px-3 text-left text-sm font-semibold text-white hover:border-teal-500/70 hover:bg-slate-900 hover:text-white"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Building2 className="h-4 w-4 shrink-0 text-teal-400" />
                  <span className="truncate">
                    {activeBusiness
                      ? `${activeBusiness.name} (${activeBusiness.invoicePrefix})`
                      : 'Mother Dashboard (All)'}
                  </span>
                </span>
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64" align="start">
              <DropdownMenuLabel>{user.organization.name}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {user.isSuperAdmin && (
                <DropdownMenuItem
                  onClick={() => {
                    setMobileOpen(false);
                    router.push('/mother');
                  }}
                >
                  <LayoutDashboard className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <span className="flex-1">Mother Dashboard (All)</span>
                  {pathname === '/mother' && <Check className="h-4 w-4 text-teal-600" />}
                </DropdownMenuItem>
              )}
              {(user.isSuperAdmin || user.businesses.length > 1) && (
                <DropdownMenuItem
                  onClick={() => {
                    setMobileOpen(false);
                    router.push('/mother/orders');
                  }}
                >
                  <ShoppingCart className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <span className="flex-1">{t.nav.unifiedOrders}</span>
                  {pathname === '/mother/orders' && <Check className="h-4 w-4 text-teal-600" />}
                </DropdownMenuItem>
              )}
              {user.businesses.length > 0 && <DropdownMenuSeparator />}
              {user.businesses.map((biz) => (
                <DropdownMenuItem
                  key={biz.id}
                  onClick={() => {
                    setMobileOpen(false);
                    router.push(`/b/${biz.id}`);
                  }}
                >
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="flex-1 truncate">{biz.name}</span>
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {biz.invoicePrefix}
                  </span>
                  {biz.id === activeBusinessId && (
                    <Check className="h-4 w-4 text-teal-600" />
                  )}
                </DropdownMenuItem>
              ))}
              {user.isSuperAdmin && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      setMobileOpen(false);
                      router.push('/mother/businesses/new');
                    }}
                    className="text-teal-700 dark:text-teal-400"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Launch New Business</span>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Navigation */}
      <nav className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-3">
        {!activeBusiness ? (
          <>
            {!isCompact && (
              <p className="px-2 pt-1 text-xs font-bold uppercase tracking-wider text-slate-400">
                Mother Command
              </p>
            )}
            <div className="space-y-1">
              {motherLinks.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                const linkNode = (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center rounded-lg py-2.5 text-sm font-medium transition ${
                      isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } ${
                      active
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </Link>
                );

                return isCompact ? (
                  <Tooltip key={item.href}>
                    <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                    <TooltipContent side="right">{item.label}</TooltipContent>
                  </Tooltip>
                ) : (
                  linkNode
                );
              })}
            </div>

            {!isCompact && user.businesses.length > 0 && (
              <div className="pt-3">
                <p className="px-2 pb-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                  Workspaces ({user.businesses.length})
                </p>
                <div className="space-y-1">
                  {user.businesses.map((biz) => (
                    <Link
                      key={biz.id}
                      href={`/b/${biz.id}`}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-900 hover:text-white"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Building2 className="h-4 w-4 shrink-0 text-teal-400" />
                        <span className="truncate">{biz.name}</span>
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs text-slate-300">
                        {biz.invoicePrefix}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            {!isCompact && (
              <div className="flex items-center justify-between px-2">
                <p className="truncate text-xs font-bold uppercase tracking-wider text-teal-400">
                  {activeBusiness.name}
                </p>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                  {activeBusiness.role}
                </span>
              </div>
            )}

            {businessNavGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                {!isCompact && (
                  <p className="px-2 pb-0.5 pt-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isTabQuery = item.href.includes('?');
                  const active = !isTabQuery && pathname === item.href;
                  const linkNode = (
                    <Link
                      key={item.href + item.label}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center rounded-lg py-2 text-sm font-medium transition ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } ${
                        active
                          ? 'bg-teal-600 text-white shadow-xs'
                          : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-white' : 'text-slate-400'
                        }`}
                      />
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </Link>
                  );

                  return isCompact ? (
                    <Tooltip key={item.href + item.label}>
                      <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  ) : (
                    linkNode
                  );
                })}
              </div>
            ))}

            {user.isSuperAdmin && (
              <div className="pt-2">
                <Link
                  href="/mother"
                  title={isCompact ? t.nav.motherDashboard : undefined}
                  className={`flex items-center rounded-lg border border-slate-800 py-2.5 text-sm font-medium text-slate-300 hover:bg-slate-900 ${
                    isCompact ? 'justify-center px-2' : 'gap-2 px-3'
                  }`}
                >
                  <LayoutDashboard className="h-4 w-4 shrink-0 text-teal-400" />
                  {!isCompact && <span>{t.nav.motherDashboard}</span>}
                </Link>
              </div>
            )}
          </>
        )}
      </nav>

      {/* User footer */}
      <div className="shrink-0 space-y-2 border-t border-slate-800/80 p-3">
        {!isCompact && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleUiMode}
            className="w-full justify-between border-slate-700/80 bg-slate-900/90 text-xs font-semibold text-slate-200 hover:border-teal-500/70 hover:bg-slate-800 hover:text-white"
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-teal-400" />
              <span>
                {uiMode === 'SIMPLE'
                  ? locale === 'bn'
                    ? 'প্রো / অ্যাকাউন্ট্যান্ট মোড'
                    : 'Pro / Accountant Mode'
                  : locale === 'bn'
                    ? 'সহজ মোডে ফিরুন'
                    : 'Back to Simple Mode'}
              </span>
            </span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
              {uiMode}
            </Badge>
          </Button>
        )}
        {!isCompact && (
          <div className="px-1">
            <p className="truncate text-sm font-semibold text-white">
              {user.fullName}
            </p>
            <p className="truncate text-xs text-slate-400">{user.email}</p>
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={handleLogout}
          title={isCompact ? t.nav.signOut : undefined}
          className={`w-full text-rose-300 hover:bg-rose-950/50 hover:text-rose-200 ${
            isCompact ? 'justify-center px-2' : 'justify-start gap-2 px-3'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!isCompact && <span>{t.nav.signOut}</span>}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside
        className={`hidden shrink-0 transition-all duration-200 print:hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:self-start lg:overflow-hidden ${
          collapsed ? 'w-[76px]' : 'w-[272px]'
        }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex print:hidden lg:hidden">
          <div className="h-full w-72 shrink-0 animate-in slide-in-from-left duration-200">
            {renderSidebar(false)}
          </div>
          <div
            className="flex-1 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-card/90 px-4 py-3 backdrop-blur-md print:hidden lg:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={toggleCollapsed}
              className="hidden lg:inline-flex"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Link href="/mother" className="truncate hover:text-foreground">
                  {user.organization.name}
                </Link>
                {activeBusiness && (
                  <>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                    <Link
                      href={`/b/${activeBusiness.id}`}
                      className="truncate font-semibold text-teal-700 hover:underline dark:text-teal-400"
                    >
                      {activeBusiness.name}
                    </Link>
                  </>
                )}
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-semibold text-foreground/85">
                  {currentPageLabel}
                </span>
              </div>
              <h1 className="truncate text-base font-extrabold text-foreground">
                {activeBusiness ? activeBusiness.name : t.mother.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Ctrl+K Search Trigger */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPaletteOpen(true)}
              className="hidden gap-2.5 bg-muted/50 text-muted-foreground hover:border-teal-500/50 hover:bg-card sm:inline-flex"
            >
              <Search className="h-4 w-4" />
              <span>{t.common.quickSearchShortcut}</span>
              <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-xs font-bold text-foreground/80">
                Ctrl+K
              </kbd>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setPaletteOpen(true)}
              className="sm:hidden"
              title="Search (Ctrl+K)"
            >
              <Search className="h-4 w-4" />
            </Button>

            {/* + Quick Create Launcher */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="brand" size="sm">
                  <Plus className="h-4 w-4" />
                  <span className="hidden md:inline">Quick Create</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>
                  {activeBusiness ? `${activeBusiness.name} Actions` : 'Mother HQ Actions'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {quickActions.map((qa) => (
                  <DropdownMenuItem
                    key={qa.href + qa.label}
                    onClick={() => router.push(qa.href)}
                  >
                    <PlusCircle className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span className="flex-1 truncate">{qa.label}</span>
                    {qa.badge && (
                      <Badge variant="secondary">{qa.badge}</Badge>
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Live Action Notifications */}
            {activeBusiness && <NotificationBell businessId={activeBusiness.id} />}

            {/* Simple / Pro Mode Switch */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={uiMode === 'SIMPLE' ? 'outline' : 'secondary'}
                  size="sm"
                  onClick={toggleUiMode}
                  className="hidden gap-1.5 px-2.5 text-xs font-bold md:inline-flex"
                >
                  <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>{uiMode === 'SIMPLE' ? 'Simple' : 'Pro ERP'}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {uiMode === 'SIMPLE'
                  ? 'Simple BD Mode active (7-8 menus). Click to unlock full 21-module Accountant/Pro ERP.'
                  : 'Full Pro ERP active. Click to switch back to Simple BD Mode.'}
              </TooltipContent>
            </Tooltip>

            {/* EN / বাংলা Switch */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={toggleLocale}
                  className="px-3 font-bold"
                >
                  <Languages className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <span>{locale === 'en' ? 'EN' : 'বাং'}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Switch Language (English / বাংলা)</TooltipContent>
            </Tooltip>

            {/* Dark / Light Theme Toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() =>
                    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
                  }
                  aria-label="Toggle color theme"
                >
                  {mounted && resolvedTheme === 'dark' ? (
                    <Sun className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Moon className="h-4 w-4 text-slate-600" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {mounted && resolvedTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              </TooltipContent>
            </Tooltip>

            {/* Keyboard Shortcuts (?) */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  onClick={() => setShortcutsOpen(true)}
                  className="hidden sm:inline-flex"
                  aria-label="Keyboard shortcuts"
                >
                  <Keyboard className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Keyboard Shortcuts (?)</TooltipContent>
            </Tooltip>

            {/* User Profile Avatar Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 rounded-full p-0"
                  aria-label="Account menu"
                >
                  <Avatar className="h-9 w-9">
                    <AvatarFallback>{initials}</AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>
                  <div className="space-y-0.5 normal-case tracking-normal">
                    <p className="text-sm font-bold text-foreground">{user.fullName}</p>
                    <p className="truncate text-xs font-normal text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {user.isSuperAdmin && (
                  <DropdownMenuItem onClick={() => router.push('/mother')}>
                    <LayoutDashboard className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span>Mother Holding Dashboard</span>
                  </DropdownMenuItem>
                )}
                {user.isSuperAdmin && (
                  <DropdownMenuItem onClick={() => router.push('/mother/billing')}>
                    <CreditCard className="h-4 w-4 text-muted-foreground" />
                    <span>Billing &amp; Sessions</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setShortcutsOpen(true)}>
                  <Keyboard className="h-4 w-4 text-muted-foreground" />
                  <span>Keyboard Shortcuts (?)</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-rose-600 focus:text-rose-600 dark:text-rose-400"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{t.nav.signOut}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-7">{children}</main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeBusinessId={activeBusinessId}
        shortcuts={paletteShortcuts}
        quickActions={quickActions}
      />

      <Modal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Keyboard & Operator Shortcuts"
        subtitle="Navigate faster across Orders, Quick POS, Inventory & Mother Command."
        size="md"
      >
        <div className="space-y-2.5 text-sm">
          {[
            ['Ctrl + K / Cmd + K', 'Open Global Command Palette (search Orders, SKUs, Partners)'],
            ['?', 'Open this Keyboard Shortcuts cheatsheet'],
            ['Esc', 'Close active drawer, modal, or command palette'],
            ['Smart Paste (Orders)', 'Paste any Bangla/English WhatsApp message to auto-fill customer, phone, address, zone & SKU'],
            ['Barcode Focus (POS)', 'Scan any EAN/SKU barcode directly inside Quick POS to add items cleanly'],
          ].map(([key, desc]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5"
            >
              <span className="text-foreground/90">{desc}</span>
              <kbd className="shrink-0 rounded border border-border bg-background px-2 py-1 font-mono text-xs font-bold text-foreground">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
