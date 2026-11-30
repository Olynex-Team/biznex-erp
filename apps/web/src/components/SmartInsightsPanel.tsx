'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  PackagePlus,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { formatBdt } from '@biznex/shared';
import { apiRequest } from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Progress,
  Skeleton,
  StatusBadge,
} from '@/components/ui';

interface SmartInsightItem {
  id: string;
  severity: 'critical' | 'warning' | 'info' | 'positive';
  category: string;
  title: string;
  description: string;
  metric?: string;
  actionLabel: string;
  href: string;
}

interface OnboardingStep {
  key: string;
  title: string;
  description: string;
  done: boolean;
  href: string;
}

interface ReorderRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  availableQty: number;
  dailyVelocity: number;
  daysRemaining: number | null;
  suggestedReorderQty: number;
  urgency: 'CRITICAL' | 'SOON' | 'DEAD_STOCK' | 'HEALTHY';
}

interface BusinessInsightsPayload {
  health: {
    score: number;
    grade: 'A' | 'B' | 'C' | 'D';
    breakdown: {
      fulfillment: number;
      profitability: number;
      inventory: number;
      cashCollection: number;
    };
  };
  reorderForecast: ReorderRow[];
  insights: SmartInsightItem[];
  onboarding: {
    completedCount: number;
    totalCount: number;
    progressPct: number;
    steps: OnboardingStep[];
  };
}

interface MotherInsightsPayload {
  health: {
    score: number;
    grade: 'A' | 'B' | 'C' | 'D';
    breakdown: {
      fulfillment: number;
      profitability: number;
      liquidity: number;
    };
  };
  topPerformer: {
    id: string;
    name: string;
    revenuePoisha: string;
    netProfitPoisha: string;
    marginPct: number;
  } | null;
  needsAttention: {
    id: string;
    name: string;
    revenuePoisha: string;
    netProfitPoisha: string;
    marginPct: number;
  } | null;
  recommendations: SmartInsightItem[];
  onboarding: {
    completedCount: number;
    totalCount: number;
    progressPct: number;
    steps: OnboardingStep[];
  };
}

interface SmartInsightsPanelProps {
  mode: 'business' | 'mother';
  businessId?: string;
}

export function SmartInsightsPanel({
  mode,
  businessId,
}: SmartInsightsPanelProps) {
  const [bizData, setBizData] = useState<BusinessInsightsPayload | null>(null);
  const [motherData, setMotherData] = useState<MotherInsightsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [showChecklist, setShowChecklist] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (mode === 'business' && businessId) {
      apiRequest<BusinessInsightsPayload>(`/businesses/${businessId}/insights`)
        .then((res) => {
          if (!active) return;
          setBizData(res);
          setShowChecklist(res.onboarding.completedCount < res.onboarding.totalCount);
        })
        .catch(() => {})
        .finally(() => active && setLoading(false));
    } else if (mode === 'mother') {
      apiRequest<MotherInsightsPayload>('/mother/insights')
        .then((res) => {
          if (!active) return;
          setMotherData(res);
          setShowChecklist(res.onboarding.completedCount < res.onboarding.totalCount);
        })
        .catch(() => {})
        .finally(() => active && setLoading(false));
    }
    return () => {
      active = false;
    };
  }, [mode, businessId]);

  if (loading) {
    return (
      <div className="grid gap-4 lg:grid-cols-12">
        <Skeleton className="h-48 lg:col-span-4" />
        <Skeleton className="h-48 lg:col-span-8" />
      </div>
    );
  }

  const data = mode === 'business' ? bizData : motherData;
  if (!data) return null;

  const insights =
    mode === 'business'
      ? (bizData?.insights ?? [])
      : (motherData?.recommendations ?? []);

  const gradeVariant =
    data.health.grade === 'A'
      ? 'success'
      : data.health.grade === 'B'
        ? 'info'
        : data.health.grade === 'C'
          ? 'warning'
          : 'destructive';

  const urgentReorders =
    bizData?.reorderForecast.filter(
      (r) => r.urgency === 'CRITICAL' || r.urgency === 'SOON',
    ) ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Health Score Card */}
        <Card className="lg:col-span-4">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-muted-foreground">
              <Activity className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              {mode === 'business' ? 'Business Health Score' : 'Group Health Score'}
            </CardTitle>
            <Badge variant={gradeVariant}>Grade {data.health.grade}</Badge>
          </CardHeader>
          <CardContent className="space-y-3.5">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-4xl font-extrabold text-foreground">
                {data.health.score}
              </span>
              <span className="text-sm font-semibold text-muted-foreground">
                / 100
              </span>
            </div>

            {mode === 'business' && bizData ? (
              <div className="space-y-2.5 text-sm">
                {[
                  ['Delivery Fulfillment', bizData.health.breakdown.fulfillment],
                  ['Profit Margin', bizData.health.breakdown.profitability],
                  ['Inventory Health', bizData.health.breakdown.inventory],
                  ['COD Collection', bizData.health.breakdown.cashCollection],
                ].map(([label, val]) => (
                  <div key={String(label)} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono font-bold text-foreground">
                        {val}%
                      </span>
                    </div>
                    <Progress value={Number(val)} className="h-2" />
                  </div>
                ))}
              </div>
            ) : (
              motherData && (
                <div className="space-y-3 text-sm">
                  {motherData.topPerformer && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400">
                          Top Brand
                        </span>
                        <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                          {motherData.topPerformer.marginPct}% margin
                        </span>
                      </div>
                      <Link
                        href={`/b/${motherData.topPerformer.id}`}
                        className="mt-1 block font-bold text-foreground hover:underline"
                      >
                        {motherData.topPerformer.name} ·{' '}
                        {formatBdt(motherData.topPerformer.netProfitPoisha)}
                      </Link>
                    </div>
                  )}
                  {motherData.needsAttention && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/30">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase text-amber-700 dark:text-amber-400">
                          Needs Review
                        </span>
                        <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300">
                          {motherData.needsAttention.marginPct}% margin
                        </span>
                      </div>
                      <Link
                        href={`/b/${motherData.needsAttention.id}/profitability`}
                        className="mt-1 block font-bold text-foreground hover:underline"
                      >
                        {motherData.needsAttention.name}
                      </Link>
                    </div>
                  )}
                </div>
              )
            )}
          </CardContent>
        </Card>

        {/* Right: Smart Actionable Insights + Onboarding Toggle */}
        <Card className="lg:col-span-8">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              Smart Operational Copilot
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowChecklist((v) => !v)}
              className="rounded-full"
            >
              <span>
                Setup Checklist: {data.onboarding.completedCount}/{data.onboarding.totalCount}
              </span>
              {showChecklist ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </Button>
          </CardHeader>

          <CardContent className="space-y-4">
            {insights.length === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="font-bold text-foreground">All operations look healthy!</p>
                  <p className="text-muted-foreground">
                    No overdue COD batches, negative margins, or critical stockout warnings right now.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {insights.slice(0, 4).map((ins) => {
                  const tone =
                    ins.severity === 'critical'
                      ? 'border-rose-200 bg-rose-50/45 dark:border-rose-900/70 dark:bg-rose-950/25'
                      : ins.severity === 'warning'
                        ? 'border-amber-200 bg-amber-50/45 dark:border-amber-900/70 dark:bg-amber-950/25'
                        : ins.severity === 'positive'
                          ? 'border-emerald-200 bg-emerald-50/45 dark:border-emerald-900/70 dark:bg-emerald-950/25'
                          : 'border-border bg-muted/40';
                  return (
                    <div
                      key={ins.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 text-sm ${tone}`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            {ins.severity === 'positive' ? (
                              <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            )}
                            {ins.category}
                          </span>
                          {ins.metric && (
                            <Badge variant="outline" className="font-mono">
                              {ins.metric}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-1.5 font-bold text-foreground">{ins.title}</p>
                        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                          {ins.description}
                        </p>
                      </div>
                      <div className="mt-3">
                        <Button asChild variant="outline" size="sm">
                          <Link href={ins.href}>
                            <span>{ins.actionLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Collapsible Guided Setup Checklist */}
            {showChecklist && (
              <div className="rounded-xl border border-border bg-muted/30 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-bold text-foreground">
                    Guided Getting-Started Checklist ({data.onboarding.progressPct}%)
                  </span>
                  <div className="w-36">
                    <Progress value={data.onboarding.progressPct} className="h-2" />
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {data.onboarding.steps.map((st) => (
                    <Link
                      key={st.key}
                      href={st.href}
                      className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition ${
                        st.done
                          ? 'border-emerald-200/70 bg-emerald-50/40 text-muted-foreground dark:border-emerald-900/50 dark:bg-emerald-950/20'
                          : 'border-border bg-card hover:border-teal-500/60'
                      }`}
                    >
                      {st.done ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0">
                        <p
                          className={`truncate font-semibold ${
                            st.done ? 'line-through' : 'text-foreground'
                          }`}
                        >
                          {st.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {st.description}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Business Mode: Urgent Stockout & 1-Click PO Reorder Strip */}
      {mode === 'business' && businessId && urgentReorders.length > 0 && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-muted-foreground">
              <PackagePlus className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              Smart 30-Day Reorder Forecaster ({urgentReorders.length} SKU Alert)
            </CardTitle>
            <Button asChild variant="outline" size="sm">
              <Link href={`/b/${businessId}/inventory`}>
                <span>Full Forecast in Inventory</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-2.5 pr-3">SKU / Product</th>
                    <th className="py-2.5 pr-3 text-right">Available</th>
                    <th className="py-2.5 pr-3 text-right">Velocity/Day</th>
                    <th className="py-2.5 pr-3 text-right">Cover Days</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">1-Click Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {urgentReorders.slice(0, 5).map((row) => (
                    <tr key={row.variantId}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-foreground">
                          {row.productName}{' '}
                          <span className="font-normal text-muted-foreground">
                            ({row.variantName})
                          </span>
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {row.sku}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-foreground">
                        {row.availableQty}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-muted-foreground">
                        {row.dailyVelocity}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {row.daysRemaining === null ? '—' : `${row.daysRemaining}d`}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={row.urgency} />
                      </td>
                      <td className="py-2.5 text-right">
                        <Button asChild variant="brand" size="sm">
                          <Link
                            href={`/b/${businessId}/procurement?reorderVariantId=${row.variantId}&qty=${Math.max(1, row.suggestedReorderQty || 10)}`}
                          >
                            Create PO (+{Math.max(1, row.suggestedReorderQty || 10)})
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
