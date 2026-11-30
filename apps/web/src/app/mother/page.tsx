'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  FileSpreadsheet,
  PlusCircle,
  ShieldAlert,
  Users,
  Wallet,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { apiDownload, apiRequest } from '@/lib/api';

interface MotherOverview {
  counts: {
    businesses: number;
    activeBusinesses: number;
    activeUsers: number;
    masterFraudEntries: number;
  };
  orderFunnel?: {
    rawOrders: number;
    confirmedOrders: number;
    deliveredOrders: number;
    returnedOrders: number;
    offlinePosSales: number;
  };
  consolidated: {
    totalRevenuePoisha: string;
    totalCogsPoisha: string;
    totalExpensePoisha: string;
    totalHqExpensePoisha?: string;
    totalNetProfitPoisha: string;
    groupNetProfitAfterHqPoisha?: string;
    totalProfitMarginPct: number;
    totalCashBankMfsPoisha: string;
    totalCourierReceivablePoisha: string;
    totalB2bReceivablePoisha?: string;
    totalInventoryAssetPoisha?: string;
    totalPayablePoisha: string;
    netLiquidPositionPoisha?: string;
  };
  businesses: Array<{
    id: string;
    name: string;
    slug: string;
    invoicePrefix: string;
    templateKey: string;
    isActive: boolean;
    counts: {
      memberships: number;
      warehouses: number;
      websiteConnectors: number;
      journalEntries: number;
      fraudBlacklistEntries: number;
    };
    financials: {
      revenuePoisha: string;
      netProfitPoisha: string;
      profitMarginPct: number;
      cashBankMfsPoisha: string;
      courierReceivablePoisha: string;
    };
  }>;
  recentAudits: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
    actor?: { fullName: string; email: string } | null;
    business?: { name: string } | null;
  }>;
}

export default function MotherDashboardPage() {
  const [data, setData] = useState<MotherOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<MotherOverview>('/mother/overview')
      .then(setData)
      .catch((err) =>
        setError(err instanceof Error ? err.message : 'Failed to load overview'),
      );
  }, []);

  return (
    <AppShell>
      {error && (
        <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Consolidated Financial KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Consolidated Revenue</span>
                <TrendingUp className="h-4 w-4 text-teal-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {formatBdt(data.consolidated.totalRevenuePoisha)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                COGS + Expenses:{' '}
                {formatBdt(
                  BigInt(data.consolidated.totalCogsPoisha) +
                    BigInt(data.consolidated.totalExpensePoisha),
                )}
              </p>
            </div>

            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-teal-800">
                <span>Group Net Profit (After HQ)</span>
                <Wallet className="h-4 w-4 text-teal-700" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-teal-900">
                {formatBdt(
                  data.consolidated.groupNetProfitAfterHqPoisha ??
                    data.consolidated.totalNetProfitPoisha,
                )}
              </p>
              <p className="mt-1 text-xs font-medium text-teal-700">
                {data.consolidated.totalProfitMarginPct.toFixed(2)}% margin · HQ Overhead:{' '}
                {formatBdt(data.consolidated.totalHqExpensePoisha ?? '0')}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Cash Bridge &amp; Receivables</span>
                <Truck className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {formatBdt(data.consolidated.totalCashBankMfsPoisha)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                COD {formatBdt(data.consolidated.totalCourierReceivablePoisha)} · B2B{' '}
                {formatBdt(data.consolidated.totalB2bReceivablePoisha ?? '0')} · Payables{' '}
                {formatBdt(data.consolidated.totalPayablePoisha)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Active Footprint</span>
                <Building2 className="h-4 w-4 text-slate-700" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-slate-900">
                {data.counts.activeBusinesses}{' '}
                <span className="text-sm font-medium text-slate-500">
                  Businesses
                </span>
              </p>
              <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> {data.counts.activeUsers} staff
                </span>
                <span className="inline-flex items-center gap-1 text-rose-600">
                  <ShieldAlert className="h-3.5 w-3.5" />{' '}
                  {data.counts.masterFraudEntries} fraud entries
                </span>
              </div>
            </div>
          </div>

          {/* Consolidated Order Funnel Strip */}
          {data.orderFunnel && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: 'Raw Online Orders', val: data.orderFunnel.rawOrders, tone: 'text-slate-900' },
                { label: 'Confirmed', val: data.orderFunnel.confirmedOrders, tone: 'text-blue-700' },
                { label: 'Delivered', val: data.orderFunnel.deliveredOrders, tone: 'text-teal-700' },
                { label: 'Returned', val: data.orderFunnel.returnedOrders, tone: 'text-rose-600' },
                { label: 'Offline POS Sales', val: data.orderFunnel.offlinePosSales, tone: 'text-indigo-700' },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
                  <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
                  <p className={`mt-1 text-xl font-extrabold ${s.tone}`}>{s.val}</p>
                </div>
              ))}
            </div>
          )}

          {/* Dynamic Business Workspaces */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Business Workspaces
                </h2>
                <p className="text-xs text-slate-500">
                  Each business operates with isolated stock, couriers, website connectors, and its own double-entry ledger.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiDownload(
                        '/mother/reports/export/portfolio.xlsx',
                        'biznex-mother-portfolio.xlsx',
                      );
                      toast.success('Downloaded Mother Portfolio Excel (.xlsx)');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Export failed');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Export Portfolio (.xlsx)
                </button>
                <Link
                  href="/mother/businesses/new"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <PlusCircle className="h-4 w-4" />
                  Create New Business
                </Link>
              </div>
            </div>

            {data.businesses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                <Building2 className="mx-auto mb-3 h-10 w-10 text-slate-400" />
                <h3 className="text-sm font-bold text-slate-900">
                  Your ERP Starts Completely Fresh
                </h3>
                <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                  Create your first business profile (e.g., Khamari Agro, Axvoro BD, Cutnex, or Asfa Food). Biznex automatically provisions its default warehouse, 37-account Bangladesh Chart of Accounts, and Website Connector keys.
                </p>
                <Link
                  href="/mother/businesses/new"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <PlusCircle className="h-4 w-4" />
                  Launch Business Setup Wizard
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.businesses.map((biz) => (
                  <Link
                    key={biz.id}
                    href={`/b/${biz.id}`}
                    className="group rounded-xl border border-slate-200 p-4 transition hover:border-teal-500 hover:shadow-sm"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="inline-block rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                          {biz.invoicePrefix}
                        </span>
                        <h3 className="mt-1.5 text-base font-bold text-slate-900 group-hover:text-teal-700">
                          {biz.name}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {biz.templateKey.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-teal-600" />
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
                      <div>
                        <span className="text-slate-500">Revenue</span>
                        <p className="font-mono font-bold text-slate-900">
                          {formatBdt(biz.financials.revenuePoisha)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Net Profit</span>
                        <p className="font-mono font-bold text-teal-700">
                          {formatBdt(biz.financials.netProfitPoisha)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-3 text-[11px] text-slate-500">
                      <span>{biz.counts.websiteConnectors} websites</span>
                      <span>·</span>
                      <span>{biz.counts.journalEntries} ledger entries</span>
                      <span>·</span>
                      <span>{biz.counts.memberships} assigned staff</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Audit Trail */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Recent Security & System Audit Log
            </h2>
            {data.recentAudits.length === 0 ? (
              <p className="text-xs text-slate-500">No audit events recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Action</th>
                      <th className="py-2 pr-4 font-semibold">Business</th>
                      <th className="py-2 pr-4 font-semibold">Actor</th>
                      <th className="py-2 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentAudits.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-4 font-mono font-semibold text-slate-800">
                          {log.action}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">
                          {log.business?.name || 'Mother HQ'}
                        </td>
                        <td className="py-2 pr-4 text-slate-600">
                          {log.actor?.fullName || 'System'}
                        </td>
                        <td className="py-2 text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
