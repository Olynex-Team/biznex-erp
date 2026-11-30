'use client';

import React from 'react';
import Link from 'next/link';

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'teal' | 'amber' | 'rose' | 'indigo';
  badge?: string;
  href?: string;
}

const TONE_MAP: Record<
  NonNullable<KpiCardProps['tone']>,
  { wrapper: string; label: string; value: string; icon: string }
> = {
  default: {
    wrapper: 'border-slate-200 bg-white',
    label: 'text-slate-500',
    value: 'text-slate-900',
    icon: 'bg-slate-100 text-slate-700',
  },
  teal: {
    wrapper: 'border-teal-200 bg-teal-50/55',
    label: 'text-teal-800',
    value: 'text-teal-950',
    icon: 'bg-teal-100 text-teal-700',
  },
  amber: {
    wrapper: 'border-amber-200 bg-amber-50/55',
    label: 'text-amber-800',
    value: 'text-amber-950',
    icon: 'bg-amber-100 text-amber-700',
  },
  rose: {
    wrapper: 'border-rose-200 bg-rose-50/55',
    label: 'text-rose-800',
    value: 'text-rose-950',
    icon: 'bg-rose-100 text-rose-700',
  },
  indigo: {
    wrapper: 'border-indigo-200 bg-indigo-50/55',
    label: 'text-indigo-800',
    value: 'text-indigo-950',
    icon: 'bg-indigo-100 text-indigo-700',
  },
};

export function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'default',
  badge,
  href,
}: KpiCardProps) {
  const s = TONE_MAP[tone];
  const inner = (
    <div
      className={`rounded-xl border p-5 shadow-xs transition ${s.wrapper} ${
        href ? 'hover:border-teal-500 hover:shadow-sm' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={`text-xs font-semibold ${s.label}`}>{label}</span>
        <div className="flex items-center gap-1.5">
          {badge && (
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
              {badge}
            </span>
          )}
          {Icon && (
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${s.icon}`}>
              <Icon className="h-4 w-4" />
            </span>
          )}
        </div>
      </div>
      <div className={`mt-2 font-mono text-2xl font-extrabold tabular-nums ${s.value}`}>
        {value}
      </div>
      {sub && <div className="mt-1.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block">
        {inner}
      </Link>
    );
  }
  return inner;
}
