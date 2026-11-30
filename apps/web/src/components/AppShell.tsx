'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  Calculator,
  ChevronDown,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PlusCircle,
  Search,
  ShieldAlert,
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
} from 'lucide-react';
import type { BusinessFeatureFlags } from '@biznex/shared';
import { apiRequest, clearStoredTokens, getStoredTokens } from '@/lib/api';
import { useLocale } from '@/i18n/LocaleProvider';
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

export function AppShell({ activeBusinessId, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { locale, toggleLocale, t } = useLocale();

  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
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

  const activeBusiness = activeBusinessId && user
    ? user.businesses.find((b) => b.id === activeBusinessId)
    : undefined;
  const flags = activeBusiness?.featureFlags;

  const motherLinks = useMemo(
    () => [
      { href: '/mother', label: t.nav.motherDashboard, icon: LayoutDashboard },
      { href: '/mother/businesses/new', label: t.nav.createBusiness, icon: PlusCircle },
      { href: '/mother/hq-expenses', label: t.nav.hqExpenses, icon: Receipt },
      { href: '/mother/billing', label: t.nav.billing, icon: CreditCard },
      { href: '/mother/fraud', label: t.nav.masterFraud, icon: ShieldAlert },
      { href: '/mother/users', label: t.nav.userManagement, icon: Users },
      { href: '/mother/simulator', label: t.nav.profitSimulator, icon: Calculator },
    ],
    [t],
  );

  const businessNavGroups = useMemo(() => {
    if (!activeBusiness) return [];
    const id = activeBusiness.id;
    return [
      {
        title: t.workspaceGroups.commerce,
        items: [
          { href: `/b/${id}`, label: t.workspaceNav.overview, icon: LayoutDashboard, enabled: true },
          { href: `/b/${id}/orders`, label: t.workspaceNav.orders, icon: ShoppingCart, enabled: true },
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
          { href: `/b/${id}/profitability`, label: t.workspaceNav.profitability, icon: TrendingUp, enabled: true },
          { href: `/b/${id}/expenses`, label: t.workspaceNav.expenses, icon: Receipt, enabled: true },
          { href: `/b/${id}/accounting`, label: t.workspaceNav.accounting, icon: BookOpen, enabled: true },
          { href: `/b/${id}?tab=integrations`, label: t.workspaceNav.integrations, icon: KeyRound, enabled: true },
          { href: `/b/${id}?tab=settings`, label: t.workspaceNav.settings, icon: Sliders, enabled: true },
        ],
      },
    ].filter((g) => g.items.length > 0);
  }, [activeBusiness, flags, t]);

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

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
          <p className="text-sm font-medium">Loading Biznex ERP Workspace...</p>
        </div>
      </div>
    );
  }

  const renderSidebar = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className={`flex items-center border-b border-slate-800 ${isCompact ? 'justify-center px-2 py-4' : 'justify-between px-4 py-4'}`}>
        <Link href="/mother" className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-500 font-extrabold text-slate-950">
            B
          </div>
          {!isCompact && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-white">
                {t.brand.name}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {user.organization.name}
              </p>
            </div>
          )}
        </Link>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Business Switcher */}
      {!isCompact && (
        <div className="border-b border-slate-800 p-3">
          <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Workspace Switcher
          </label>
          <div className="relative">
            <select
              value={activeBusinessId || '__MOTHER__'}
              onChange={(e) => {
                const val = e.target.value;
                setMobileOpen(false);
                if (val === '__MOTHER__') router.push('/mother');
                else router.push(`/b/${val}`);
              }}
              className="w-full appearance-none rounded-lg border border-slate-700 bg-slate-900 py-2 pl-3 pr-8 text-xs font-semibold text-white focus:border-teal-500 focus:outline-none"
            >
              {user.isSuperAdmin && (
                <option value="__MOTHER__">Mother Dashboard (All)</option>
              )}
              {user.businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name} ({biz.invoicePrefix})
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 space-y-3 overflow-y-auto p-2.5">
        {!activeBusiness ? (
          <>
            {!isCompact && (
              <p className="px-2 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Mother Command
              </p>
            )}
            <div className="space-y-0.5">
              {motherLinks.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={isCompact ? item.label : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center rounded-lg py-2 text-xs font-medium transition ${
                      isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } ${
                      active
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {!isCompact && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>

            {!isCompact && user.businesses.length > 0 && (
              <div className="pt-3">
                <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Workspaces ({user.businesses.length})
                </p>
                <div className="space-y-0.5">
                  {user.businesses.map((biz) => (
                    <Link
                      key={biz.id}
                      href={`/b/${biz.id}`}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-slate-300 transition hover:bg-slate-900 hover:text-white"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Building2 className="h-4 w-4 shrink-0 text-teal-400" />
                        <span className="truncate">{biz.name}</span>
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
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
                <p className="truncate text-[11px] font-bold uppercase tracking-wider text-teal-400">
                  {activeBusiness.name}
                </p>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                  {activeBusiness.role}
                </span>
              </div>
            )}

            {businessNavGroups.map((group) => (
              <div key={group.title} className="space-y-0.5">
                {!isCompact && (
                  <p className="px-2 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {group.title}
                  </p>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isTabQuery = item.href.includes('?');
                  const active = !isTabQuery && pathname === item.href;
                  return (
                    <Link
                      key={item.href + item.label}
                      href={item.href}
                      title={isCompact ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center rounded-lg py-2 text-xs font-medium transition ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } ${
                        active
                          ? 'bg-teal-600 text-white'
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
                })}
              </div>
            ))}

            {user.isSuperAdmin && (
              <div className="pt-2">
                <Link
                  href="/mother"
                  title={isCompact ? t.nav.motherDashboard : undefined}
                  className={`flex items-center rounded-lg border border-slate-800 py-2 text-xs font-medium text-slate-300 hover:bg-slate-900 ${
                    isCompact ? 'justify-center px-2' : 'gap-2 px-3'
                  }`}
                >
                  <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-teal-400" />
                  {!isCompact && <span>{t.nav.motherDashboard}</span>}
                </Link>
              </div>
            )}
          </>
        )}
      </nav>

      {/* User footer */}
      <div className="border-t border-slate-800 p-3">
        {!isCompact && (
          <div className="mb-2 px-1">
            <p className="truncate text-xs font-semibold text-white">
              {user.fullName}
            </p>
            <p className="truncate text-[11px] text-slate-400">{user.email}</p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title={isCompact ? t.nav.signOut : undefined}
          className={`flex w-full items-center rounded-lg py-2 text-xs text-rose-300 transition hover:bg-rose-950/50 ${
            isCompact ? 'justify-center px-2' : 'gap-2 px-2.5'
          }`}
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!isCompact && <span>{t.nav.signOut}</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside
        className={`hidden shrink-0 transition-all duration-200 print:hidden lg:block ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex print:hidden lg:hidden">
          <div className="w-72 shrink-0">{renderSidebar(false)}</div>
          <div
            className="flex-1 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur print:hidden lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:inline-flex"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <Link href="/mother" className="truncate hover:text-slate-700">
                  {user.organization.name}
                </Link>
                {activeBusiness && (
                  <>
                    <ChevronRight className="h-3 w-3 shrink-0" />
                    <Link
                      href={`/b/${activeBusiness.id}`}
                      className="truncate font-semibold text-teal-700 hover:underline"
                    >
                      {activeBusiness.name}
                    </Link>
                  </>
                )}
                <ChevronRight className="h-3 w-3 shrink-0" />
                <span className="truncate font-semibold text-slate-700">
                  {currentPageLabel}
                </span>
              </div>
              <h1 className="truncate text-sm font-extrabold text-slate-900">
                {activeBusiness ? activeBusiness.name : t.mother.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Ctrl+K Search Trigger */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition hover:border-slate-300 hover:bg-white sm:inline-flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t.common.quickSearchShortcut}</span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 sm:hidden"
              title="Search (Ctrl+K)"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Live Action Notifications */}
            {activeBusiness && <NotificationBell businessId={activeBusiness.id} />}

            {/* EN / বাংলা Switch */}
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
              title="Switch UI Language (English / বাংলা)"
            >
              <Languages className="h-3.5 w-3.5 text-teal-600" />
              <span>{locale === 'en' ? 'EN' : 'বাং'}</span>
            </button>

            {activeBusiness && flags?.offlinePos && (
              <Link
                href={`/b/${activeBusiness.id}/pos`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
              >
                <Store className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quick POS</span>
              </Link>
            )}

            {user.isSuperAdmin && !activeBusiness && (
              <Link
                href="/mother/businesses/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.nav.createBusiness}</span>
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-7">{children}</main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        activeBusinessId={activeBusinessId}
        shortcuts={paletteShortcuts}
      />
    </div>
  );
}
