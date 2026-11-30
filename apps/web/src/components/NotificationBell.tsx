'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Bell, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import {
  Badge,
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';
import { useLocale } from '@/i18n/LocaleProvider';

interface NotificationItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  description: string;
  count: number;
  href: string;
}

export function NotificationBell({ businessId }: { businessId: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadNotifications = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await apiRequest<{ totalCount: number; items: NotificationItem[] }>(
        `/businesses/${businessId}/notifications`,
      );
      setTotalCount(res.totalCount || 0);
      setItems(res.items || []);
    } catch {
      // ignore transient errors
    } finally {
      setRefreshing(false);
    }
  }, [businessId]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className="relative"
          title={t.notifications.title}
        >
          <Bell className="h-4 w-4" />
          {totalCount > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-xs font-bold text-white shadow-xs">
              {totalCount > 99 ? '99+' : totalCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-96 overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-foreground">
              {t.notifications.title}
            </span>
            <Badge variant="secondary" className="font-mono">
              {totalCount}
            </Badge>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={loadNotifications}
            title="Refresh alerts"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>

        <div className="max-h-80 divide-y divide-border/70 overflow-y-auto">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <CheckCircle2 className="h-7 w-7 text-teal-600 dark:text-teal-400" />
              <p className="text-sm font-medium text-muted-foreground">
                {t.notifications.allClear}
              </p>
            </div>
          ) : (
            items.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/60"
              >
                {item.severity === 'critical' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                ) : item.severity === 'warning' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              </Link>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
