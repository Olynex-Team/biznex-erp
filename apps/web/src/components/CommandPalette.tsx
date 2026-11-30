'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import {
  ArrowRight,
  Building2,
  ClipboardList,
  Handshake,
  Package,
  PlusCircle,
  Search,
  ShieldAlert,
  ShoppingCart,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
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
  quickActions?: Array<{ label: string; href: string; badge?: string }>;
}

export function CommandPalette({
  open,
  onClose,
  activeBusinessId,
  shortcuts,
  quickActions = [],
}: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<
    Array<{
      label: string;
      icon: 'order' | 'sku' | 'biz' | 'fraud' | 'dealer' | 'mto' | 'emp' | 'po';
      items: SearchResultItem[];
    }>
  >([]);

  useEffect(() => {
    if (!open) {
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
    }, 200);

    return () => clearTimeout(handle);
  }, [open, query, activeBusinessId]);

  const renderIcon = (
    kind: 'order' | 'sku' | 'biz' | 'fraud' | 'dealer' | 'mto' | 'emp' | 'po',
  ) => {
    switch (kind) {
      case 'order':
        return <ShoppingCart className="h-4 w-4 text-teal-600 dark:text-teal-400" />;
      case 'sku':
        return <Package className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />;
      case 'biz':
        return <Building2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />;
      case 'fraud':
        return <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />;
      case 'dealer':
        return <Handshake className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case 'mto':
        return <Wrench className="h-4 w-4 text-sky-600 dark:text-sky-400" />;
      case 'emp':
        return <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
      case 'po':
        return <ClipboardList className="h-4 w-4 text-muted-foreground" />;
    }
  };

  function navigateTo(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        hideClose
        className="top-[12%] max-w-2xl translate-y-0 gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">Command Search</DialogTitle>
        <Command
          shouldFilter={true}
          className="flex w-full flex-col bg-popover text-popover-foreground"
        >
          <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search orders, phones, SKUs, suppliers, dealers, or run quick action..."
              className="flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <kbd className="rounded border border-border bg-muted px-2 py-0.5 font-mono text-xs font-bold text-muted-foreground">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-[60vh] overflow-y-auto p-2.5">
            {loading && (
              <div className="px-3 py-2 text-sm text-muted-foreground">
                Searching live ERP records...
              </div>
            )}

            <Command.Empty className="py-10 text-center text-sm text-muted-foreground">
              No matching records, actions, or modules found.
            </Command.Empty>

            {groups.map((g) => (
              <Command.Group
                key={g.label}
                heading={g.label}
                className="mb-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {g.items.map((item) => (
                  <Command.Item
                    key={`${g.label}-${item.id}`}
                    value={`${item.title} ${item.subtitle}`}
                    onSelect={() => navigateTo(item.href)}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-sm transition-colors aria-selected:bg-accent aria-selected:text-accent-foreground"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {renderIcon(g.icon)}
                      <div className="min-w-0">
                        <p className="truncate font-bold">{item.title}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 opacity-60" />
                  </Command.Item>
                ))}
              </Command.Group>
            ))}

            {quickActions.length > 0 && (
              <Command.Group
                heading="Quick Actions"
                className="mb-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {quickActions.map((qa) => (
                  <Command.Item
                    key={qa.href + qa.label}
                    value={`action ${qa.label}`}
                    onSelect={() => navigateTo(qa.href)}
                    className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors aria-selected:bg-accent aria-selected:text-accent-foreground"
                  >
                    <span className="flex items-center gap-2.5">
                      <PlusCircle className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                      <span>{qa.label}</span>
                    </span>
                    {qa.badge && (
                      <span className="rounded bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground">
                        {qa.badge}
                      </span>
                    )}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group
              heading="Jump to Module"
              className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {shortcuts.map((s) => (
                <Command.Item
                  key={s.href + s.label}
                  value={s.label}
                  onSelect={() => navigateTo(s.href)}
                  className="flex cursor-pointer items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors aria-selected:bg-accent aria-selected:text-accent-foreground"
                >
                  <span className="truncate">{s.label}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 opacity-60" />
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>

          <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
            <span>↑↓ Navigate · Enter Open · Esc Close</span>
            <span className="font-mono font-bold">Ctrl+K</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
