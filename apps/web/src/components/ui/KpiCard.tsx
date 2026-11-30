'use client';

import React from 'react';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'teal' | 'amber' | 'rose' | 'indigo';
  badge?: string;
  href?: string;
  hint?: string;
}

const TONE_MAP: Record<
  NonNullable<KpiCardProps['tone']>,
  { wrapper: string; label: string; value: string; icon: string }
> = {
  default: {
    wrapper: 'border-border bg-card',
    label: 'text-muted-foreground',
    value: 'text-foreground',
    icon: 'bg-muted text-foreground/80',
  },
  teal: {
    wrapper:
      'border-teal-200 bg-teal-50/55 dark:border-teal-900/80 dark:bg-teal-950/35',
    label: 'text-teal-800 dark:text-teal-300',
    value: 'text-teal-950 dark:text-teal-100',
    icon: 'bg-teal-100 text-teal-700 dark:bg-teal-900/60 dark:text-teal-300',
  },
  amber: {
    wrapper:
      'border-amber-200 bg-amber-50/55 dark:border-amber-900/80 dark:bg-amber-950/35',
    label: 'text-amber-800 dark:text-amber-300',
    value: 'text-amber-950 dark:text-amber-100',
    icon: 'bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300',
  },
  rose: {
    wrapper:
      'border-rose-200 bg-rose-50/55 dark:border-rose-900/80 dark:bg-rose-950/35',
    label: 'text-rose-800 dark:text-rose-300',
    value: 'text-rose-950 dark:text-rose-100',
    icon: 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300',
  },
  indigo: {
    wrapper:
      'border-indigo-200 bg-indigo-50/55 dark:border-indigo-900/80 dark:bg-indigo-950/35',
    label: 'text-indigo-800 dark:text-indigo-300',
    value: 'text-indigo-950 dark:text-indigo-100',
    icon: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300',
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
  hint,
}: KpiCardProps) {
  const s = TONE_MAP[tone];
  const inner = (
    <div
      className={cn(
        'rounded-xl border p-5 shadow-xs transition-all duration-150',
        s.wrapper,
        href && 'hover:-translate-y-0.5 hover:border-teal-500 hover:shadow-md',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-sm font-semibold', s.label)}>
          <span>{label}</span>
          {hint && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help opacity-70 hover:opacity-100">
                  <Info className="h-3.5 w-3.5" />
                </span>
              </TooltipTrigger>
              <TooltipContent>{hint}</TooltipContent>
            </Tooltip>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          {badge && (
            <span className="rounded-full bg-background/80 px-2.5 py-0.5 text-xs font-bold text-foreground/80 ring-1 ring-border">
              {badge}
            </span>
          )}
          {Icon && (
            <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', s.icon)}>
              <Icon className="h-4 w-4" />
            </span>
          )}
        </div>
      </div>
      <div className={cn('mt-2.5 font-mono text-2xl sm:text-3xl font-extrabold tabular-nums', s.value)}>
        {value}
      </div>
      {sub && <div className="mt-2 text-sm text-muted-foreground">{sub}</div>}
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
