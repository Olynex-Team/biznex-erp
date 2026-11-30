'use client';

import React from 'react';
import { cn } from '@/lib/cn';

const STATUS_STYLE_MAP: Record<string, string> = {
  // Orders & Shipments
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  PENDING_BOOKING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  FOLLOW_UP: 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300',
  CONFIRMED: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  PACKING: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  BOOKED: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  IN_TRANSIT: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
  DISPATCHED: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  DELIVERED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  PARTIAL_DELIVERED: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
  RETURN_IN_TRANSIT: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
  RETURNED: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  CANCELLED: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  // Fraud
  SAFE: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800',
  WARNING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  RISK: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  BLOCKED: 'bg-rose-600 text-white',
  // Returns / Production / MTO / PO / Payroll / Forecast
  PENDING_INSPECTION: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  COMPLETED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  QUEUED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  FABRICATING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  QC_PASSED: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  READY_TO_SHIP: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
  PLANNED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  IN_PROGRESS: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  DRAFT: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  ORDERED: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  PARTIAL_RECEIVED: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  RECEIVED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  APPROVED: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  PAID: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  PARTIAL: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  UNPAID: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
  // Expiry & Reorder buckets
  EXPIRED: 'bg-rose-600 text-white',
  CRITICAL: 'bg-rose-600 text-white',
  CRITICAL_30D: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  SOON: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  WARNING_60D: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/60 dark:text-yellow-300',
  WATCH_90D: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
  DEAD_STOCK: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  HEALTHY: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
};

interface StatusBadgeProps {
  status: string;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className = '' }: StatusBadgeProps) {
  const key = status.toUpperCase();
  const style =
    STATUS_STYLE_MAP[key] || 'bg-secondary text-secondary-foreground';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide uppercase',
        style,
        className,
      )}
    >
      {label || status.replace(/_/g, ' ')}
    </span>
  );
}
