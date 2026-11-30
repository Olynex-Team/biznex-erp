'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  Calculator,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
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
} from 'lucide-react';
import type { BusinessFeatureFlags } from '@biznex/shared';
import { apiRequest, clearStoredTokens, getStoredTokens } from '@/lib/api';
import { getMessages } from '@/i18n/en';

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

export function AppShell({ activeBusinessId, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const t = getMessages('en');

  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const activeBusiness = activeBusinessId
    ? user.businesses.find((b) => b.id === activeBusinessId)
    : undefined;
  const flags = activeBusiness?.featureFlags;

  const motherLinks = [
    { href: '/mother', label: t.nav.motherDashboard, icon: LayoutDashboard },
    { href: '/mother/businesses/new', label: t.nav.createBusiness, icon: PlusCircle },
    { href: '/mother/hq-expenses', label: t.nav.hqExpenses, icon: Receipt },
    { href: '/mother/billing', label: t.nav.billing, icon: CreditCard },
    { href: '/mother/fraud', label: t.nav.masterFraud, icon: ShieldAlert },
    { href: '/mother/users', label: t.nav.userManagement, icon: Users },
    { href: '/mother/simulator', label: t.nav.profitSimulator, icon: Calculator },
  ];

  const businessLinks: Array<{
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    enabled: boolean;
    badge?: string;
  }> = activeBusiness
    ? [
        { href: `/b/${activeBusiness.id}`, label: t.workspaceNav.overview, icon: LayoutDashboard, enabled: true },
        { href: `/b/${activeBusiness.id}/orders`, label: t.workspaceNav.orders, icon: ShoppingCart, enabled: true },
        { href: `/b/${activeBusiness.id}/pos`, label: t.workspaceNav.offlinePos, icon: Store, enabled: Boolean(flags?.offlinePos) },
        { href: `/b/${activeBusiness.id}/b2b`, label: t.workspaceNav.b2bDealers, icon: Handshake, enabled: Boolean(flags?.b2bDealers) },
        { href: `/b/${activeBusiness.id}/catalog`, label: t.workspaceNav.catalog, icon: Boxes, enabled: true },
        { href: `/b/${activeBusiness.id}/inventory`, label: t.workspaceNav.inventory, icon: Package, enabled: true },
        { href: `/b/${activeBusiness.id}/couriers`, label: t.workspaceNav.couriers, icon: Truck, enabled: Boolean(flags?.courierCod) },
        { href: `/b/${activeBusiness.id}/procurement`, label: t.workspaceNav.procurement, icon: ClipboardList, enabled: true },
        { href: `/b/${activeBusiness.id}/production`, label: t.workspaceNav.production, icon: Factory, enabled: Boolean(flags?.manufacturing) },
        { href: `/b/${activeBusiness.id}/mto`, label: t.workspaceNav.mtoJobs, icon: Wrench, enabled: Boolean(flags?.mtoJobs) },
        { href: `/b/${activeBusiness.id}/workforce`, label: t.workspaceNav.workforce, icon: UserCheck, enabled: true },
        { href: `/b/${activeBusiness.id}/marketing`, label: t.workspaceNav.adSpend, icon: Megaphone, enabled: true },
        { href: `/b/${activeBusiness.id}/profitability`, label: t.workspaceNav.profitability, icon: TrendingUp, enabled: true },
        { href: `/b/${activeBusiness.id}/expenses`, label: t.workspaceNav.expenses, icon: Receipt, enabled: true },
        { href: `/b/${activeBusiness.id}/accounting`, label: t.workspaceNav.accounting, icon: BookOpen, enabled: true },
        { href: `/b/${activeBusiness.id}#integrations`, label: t.workspaceNav.integrations, icon: KeyRound, enabled: true },
        { href: `/b/${activeBusiness.id}#settings`, label: t.workspaceNav.settings, icon: Sliders, enabled: true },
      ].filter((item) => item.enabled)
    : [];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <Link href="/mother" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-500 font-bold text-slate-950">
            B
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-white">
              {t.brand.name}
            </p>
            <p className="text-[11px] text-slate-400">
              {user.organization.name}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Business Switcher */}
      <div className="border-b border-slate-800 p-3">
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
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
            className="w-full appearance-none rounded-lg border border-slate-700 bg-slate-900 py-2 pl-3 pr-8 text-sm font-medium text-white focus:border-teal-500 focus:outline-none"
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
          <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400" />
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto p-3">
        {!activeBusiness ? (
          <>
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Mother Command
            </p>
            {motherLinks.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}

            {user.businesses.length > 0 && (
              <div className="pt-4">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Your Businesses ({user.businesses.length})
                </p>
                {user.businesses.map((biz) => (
                  <Link
                    key={biz.id}
                    href={`/b/${biz.id}`}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-900 hover:text-white"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Building2 className="h-4 w-4 shrink-0 text-teal-400" />
                      <span className="truncate">{biz.name}</span>
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
                      {biz.invoicePrefix}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between px-2">
              <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-teal-400">
                {activeBusiness.name}
              </p>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                {activeBusiness.role}
              </span>
            </div>
            {businessLinks.map((item) => {
              const Icon = item.icon;
              const isHash = item.href.includes('#');
              const active = !isHash && pathname === item.href;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-white' : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
            {user.isSuperAdmin && (
              <div className="pt-4">
                <Link
                  href="/mother"
                  className="flex items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-900"
                >
                  <LayoutDashboard className="h-3.5 w-3.5 text-teal-400" />
                  Back to Mother Dashboard
                </Link>
              </div>
            )}
          </>
        )}
      </nav>

      {/* User footer */}
      <div className="border-t border-slate-800 p-3">
        <div className="mb-2 px-2">
          <p className="truncate text-sm font-semibold text-white">
            {user.fullName}
          </p>
          <p className="truncate text-xs text-slate-400">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-300 transition hover:bg-rose-950/50"
        >
          <LogOut className="h-4 w-4" />
          <span>{t.nav.signOut}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-64 shrink-0 print:hidden lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex print:hidden lg:hidden">
          <div className="w-72 shrink-0">{sidebarContent}</div>
          <div
            className="flex-1 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur print:hidden lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {activeBusiness ? activeBusiness.name : 'Mother Dashboard'}
              </h1>
              <p className="text-xs text-slate-500">
                {activeBusiness
                  ? `Isolated Business Workspace · Currency: BDT (৳) · Asia/Dhaka`
                  : `${user.organization.name} · Consolidated Multi-Business Control`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeBusiness && flags?.offlinePos && (
              <Link
                href={`/b/${activeBusiness.id}/pos`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-700"
              >
                <Store className="h-3.5 w-3.5" />
                <span>Quick POS</span>
              </Link>
            )}
            {user.isSuperAdmin && (
              <Link
                href="/mother/businesses/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>New Business</span>
              </Link>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
