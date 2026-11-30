'use client';

import React from 'react';

const STATUS_STYLE_MAP: Record<string, string> = {
  // Orders & Shipments
  PENDING: 'bg-amber-100 text-amber-800',
  PENDING_BOOKING: 'bg-amber-100 text-amber-800',
  FOLLOW_UP: 'bg-purple-100 text-purple-800',
  CONFIRMED: 'bg-blue-100 text-blue-800',
  PACKING: 'bg-indigo-100 text-indigo-800',
  BOOKED: 'bg-sky-100 text-sky-800',
  IN_TRANSIT: 'bg-cyan-100 text-cyan-800',
  DISPATCHED: 'bg-sky-100 text-sky-800',
  DELIVERED: 'bg-emerald-100 text-emerald-800',
  PARTIAL_DELIVERED: 'bg-teal-100 text-teal-800',
  RETURN_IN_TRANSIT: 'bg-orange-100 text-orange-800',
  RETURNED: 'bg-rose-100 text-rose-800',
  CANCELLED: 'bg-slate-200 text-slate-600',
  // Fraud
  SAFE: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  WARNING: 'bg-amber-100 text-amber-800',
  RISK: 'bg-rose-100 text-rose-800',
  BLOCKED: 'bg-rose-600 text-white',
  // Returns / Production / MTO / PO / Payroll
  PENDING_INSPECTION: 'bg-amber-100 text-amber-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  QUEUED: 'bg-slate-100 text-slate-700',
  FABRICATING: 'bg-amber-100 text-amber-800',
  QC_PASSED: 'bg-indigo-100 text-indigo-800',
  READY_TO_SHIP: 'bg-teal-100 text-teal-800',
  PLANNED: 'bg-slate-100 text-slate-700',
  IN_PROGRESS: 'bg-amber-100 text-amber-800',
  DRAFT: 'bg-slate-100 text-slate-700',
  ORDERED: 'bg-blue-100 text-blue-800',
  PARTIAL_RECEIVED: 'bg-amber-100 text-amber-800',
  RECEIVED: 'bg-emerald-100 text-emerald-800',
  APPROVED: 'bg-blue-100 text-blue-800',
  PAID: 'bg-emerald-100 text-emerald-800',
  PARTIAL: 'bg-amber-100 text-amber-800',
  UNPAID: 'bg-rose-100 text-rose-700',
  // Expiry buckets
  EXPIRED: 'bg-rose-600 text-white',
  CRITICAL_30D: 'bg-amber-100 text-amber-800',
  WARNING_60D: 'bg-yellow-100 text-yellow-800',
  WATCH_90D: 'bg-sky-100 text-sky-800',
  HEALTHY: 'bg-emerald-100 text-emerald-800',
};

interface StatusBadgeProps {
  status: string;
  label?: string;
  className?: string;
}

export function StatusBadge({ status, label, className = '' }: StatusBadgeProps) {
  const key = status.toUpperCase();
  const style = STATUS_STYLE_MAP[key] || 'bg-slate-100 text-slate-700';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wide uppercase ${style} ${className}`}
    >
      {label || status.replace(/_/g, ' ')}
    </span>
  );
}
