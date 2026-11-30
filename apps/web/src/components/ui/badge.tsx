import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide transition-colors',
  {
    variants: {
      variant: {
        default:
          'bg-slate-900 text-white dark:bg-teal-500/20 dark:text-teal-300 dark:ring-1 dark:ring-teal-500/40',
        secondary:
          'bg-secondary text-secondary-foreground',
        destructive:
          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-1 dark:ring-rose-800',
        outline:
          'border border-border text-foreground',
        success:
          'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-1 dark:ring-emerald-800',
        warning:
          'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-1 dark:ring-amber-800',
        info:
          'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-1 dark:ring-sky-800',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
