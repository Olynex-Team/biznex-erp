'use client';

import React from 'react';

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-10 text-center">
      {Icon && <Icon className="mx-auto mb-3 h-10 w-10 text-slate-400" />}
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
