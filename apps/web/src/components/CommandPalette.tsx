'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  ClipboardList,
  Handshake,
  Package,
  Search,
  ShieldAlert,
  ShoppingCart,
  UserCheck,
  Wrench,
  X,
  ArrowRight,
  Command,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';

interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  activeBusinessId?: string;
  shortcuts: Array<{ label: string; href: string; group?: string }>;
}

export function CommandPalette({
  open,
  onClose,
  activeBusinessId,
  shortcuts,
}: CommandPaletteProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<
    Array<{ label: string; icon: 'order' | 'sku' | 'biz' | 'fraud' | 'dealer' | 'mto' | 'emp' | 'po'; items: SearchResultItem[] }>
  >([]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setGroups([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setGroups([]);
      return;
    }

    const handle = setTimeout(async () => {
      setLoading(true);
      try {
        if (activeBusinessId) {
          const res = await apiRequest<{
            orders: SearchResultItem[];
            variants: SearchResultItem[];
            suppliers: SearchResultItem[];
            dealers: SearchResultItem[];
            mtoJobs: SearchResultItem[];
            employees: SearchResultItem[];
            purchaseOrders: SearchResultItem[];
          }>(`/businesses/${activeBusinessId}/search?q=${encodeURIComponent(trimmed)}`);

          setGroups(
            [
              { label: 'Orders', icon: 'order' as const, items: res.orders || [] },
              { label: 'Catalog SKUs', icon: 'sku' as const, items: res.variants || [] },
              { label: 'Custom MTO Jobs', icon: 'mto' as const, items: res.mtoJobs || [] },
              { label: 'B2B Dealers', icon: 'dealer' as const, items: res.dealers || [] },
              { label: 'Purchase Orders', icon: 'po' as const, items: res.purchaseOrders || [] },
              { label: 'Suppliers', icon: 'dealer' as const, items: res.suppliers || [] },
              { label: 'Employees', icon: 'emp' as const, items: res.employees || [] },
            ].filter((g) => g.items.length > 0),
          );
        } else {
          const res = await apiRequest<{
            businesses: SearchResultItem[];
            orders: SearchResultItem[];
            variants: SearchResultItem[];
            fraudEntries: SearchResultItem[];
          }>(`/mother/search?q=${encodeURIComponent(trimmed)}`);

          setGroups(
            [
              { label: 'Businesses', icon: 'biz' as const, items: res.businesses || [] },
              { label: 'Orders Across Holding', icon: 'order' as const, items: res.orders || [] },
              { label: 'Catalog SKUs', icon: 'sku' as const, items: res.variants || [] },
              { label: 'Master Fraud Blacklist', icon: 'fraud' as const, items: res.fraudEntries || [] },
            ].filter((g) => g.items.length > 0),
          );
        }
      } catch {
        setGroups([]);
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => clearTimeout(handle);
  }, [open, query, activeBusinessId]);

  const filteredShortcuts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return shortcuts.slice(0, 10);
    return shortcuts.filter((s) => s.label.toLowerCase().includes(q)).slice(0, 8);
  }, [shortcuts, query]);

  if (!open) return null;

  const renderIcon = (
    kind: 'order' | 'sku' | 'biz' | 'fraud' | 'dealer' | 'mto' | 'emp' | 'po',
  ) => {
    switch (kind) {
      case 'order':
        return <ShoppingCart className="h-3.5 w-3.5 text-teal-600" />;
      case 'sku':
        return <Package className="h-3.5 w-3.5 text-indigo-600" />;
      case 'biz':
        return <Building2 className="h-3.5 w-3.5 text-teal-600" />;
      case 'fraud':
        return <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />;
      case 'dealer':
        return <Handshake className="h-3.5 w-3.5 text-amber-600" />;
      case 'mto':
        return <Wrench className="h-3.5 w-3.5 text-sky-600" />;
      case 'emp':
        return <UserCheck className="h-3.5 w-3.5 text-emerald-600" />;
      case 'po':
        return <ClipboardList className="h-3.5 w-3.5 text-slate-600" />;
    }
  };

  function navigateTo(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-16 backdrop-blur-xs no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && groups[0]?.items[0]) {
                navigateTo(groups[0].items[0].href);
              } else if (e.key === 'Enter' && filteredShortcuts[0]) {
                navigateTo(filteredShortcuts[0].href);
              }
            }}
            placeholder="Search orders, phones, SKUs, suppliers, dealers, MTO jobs, or jump to module..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-3">
          {loading && (
            <p className="px-2 py-2 text-xs text-slate-400">Searching live records...</p>
          )}

          {groups.map((g) => (
            <div key={g.label} className="mb-3">
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {g.label}
              </p>
              <div className="space-y-1">
                {g.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.href)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition hover:bg-teal-50/70"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {renderIcon(g.icon)}
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">{item.title}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>
          ))}

          {filteredShortcuts.length > 0 && (
            <div>
              <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Quick Module Jump
              </p>
              <div className="grid gap-1 sm:grid-cols-2">
                {filteredShortcuts.map((s) => (
                  <button
                    key={s.href + s.label}
                    type="button"
                    onClick={() => navigateTo(s.href)}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50/50"
                  >
                    <span className="truncate">{s.label}</span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {!loading &&
            query.trim().length >= 2 &&
            groups.length === 0 &&
            filteredShortcuts.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-500">
                No matching orders, SKUs, partners, or modules for &ldquo;{query}&rdquo;.
              </p>
            )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <span className="flex items-center gap-1">
            <Command className="h-3 w-3" /> Ctrl+K to open anywhere · Esc to close
          </span>
          <span>Enter jumps to top match</span>
        </div>
      </div>
    </div>
  );
}
