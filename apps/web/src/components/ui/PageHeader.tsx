'use client';

import React from 'react';
import { Badge } from './badge';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: string;
  actions?: React.ReactNode;
}

export function PageHeader({ title, subtitle, badge, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-2xl font-extrabold tracking-tight text-foreground">
            {title}
          </h2>
          {badge && (
            <Badge
              variant="outline"
              className="border-teal-300 bg-teal-50/70 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300"
            >
              {badge}
            </Badge>
          )}
        </div>
        {subtitle && (
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
