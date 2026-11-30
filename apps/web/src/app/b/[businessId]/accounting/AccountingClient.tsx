'use client';

import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Building,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { bdtToPoisha, formatBdt, poishaToBdt } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import { PageHeader, exportToCsv } from '@/components/ui';
import { apiDownload, apiRequest } from '@/lib/api';

interface PnlData {
  revenueLines: Array<{ code: string; name: string; amountPoisha: string }>;
  cogsLines: Array<{ code: string; name: string; amountPoisha: string }>;
  expenseLines: Array<{ code: string; name: string; amountPoisha: string }>;
  totalRevenuePoisha: string;
  totalCogsPoisha: string;
  grossProfitPoisha: string;
  grossMarginPct: number;
  totalExpensePoisha: string;
  netProfitPoisha: string;
  netMarginPct: number;
}

interface BalanceSheetData {
  asOf: string;
  assets: Array<{ code: string; name: string; subType: string; balancePoisha: string }>;
  liabilities: Array<{ code: string; name: string; subType: string; balancePoisha: string }>;
  equity: Array<{ code: string; name: string; subType: string; balancePoisha: string }>;
  currentEarningsPoisha: string;
  totalAssetsPoisha: string;
  totalLiabilitiesPoisha: string;
  totalEquityWithEarningsPoisha: string;
  totalLiabilitiesAndEquityPoisha: string;
  isBalanced: boolean;
}

interface CashFlowData {
  openingCashPoisha: string;
  operating: { inflowPoisha: string; outflowPoisha: string; netPoisha: string };
  investing: { inflowPoisha: string; outflowPoisha: string; netPoisha: string };
  financing: { inflowPoisha: string; outflowPoisha: string; netPoisha: string };
  netCashChangePoisha: string;
  closingCashPoisha: string;
  profitVsCashBridge: {
    netProfitPoisha: string;
    courierCodReceivablePoisha: string;
    b2bDealerReceivablePoisha: string;
    inventoryTiedUpPoisha: string;
    unpaidPayablesPoisha: string;
  };
}

interface AccountRow {
  id: string;
  code: string;
  name: string;
  type: string;
  subType: string;
  isSystem: boolean;
  totalDebitPoisha: string;
  totalCreditPoisha: string;
  netBalancePoisha: string;
}

interface AccountBookData {
  account: { code: string; name: string; type: string };
  openingBalancePoisha: string;
  closingBalancePoisha: string;
  rows: Array<{
    lineId: string;
    entryNumber: string;
    entryDate: string;
    sourceType: string;
    description: string;
    debitPoisha: string;
    creditPoisha: string;
    runningBalancePoisha: string;
  }>;
}

interface ReconciliationRow {
  id: string;
  accountCode: string;
  statementDate: string;
  statementBalancePoisha: string;
  ledgerBalancePoisha: string;
  differencePoisha: string;
  isMatched: boolean;
  note?: string | null;
}

interface JournalRow {
  id: string;
  entryNumber: string;
  entryDate: string;
  sourceType: string;
  description: string;
  totalDebitPoisha: string;
  reversedEntryId?: string | null;
  lines: Array<{
    id: string;
    debitPoisha: string;
    creditPoisha: string;
    account: { code: string; name: string };
  }>;
}

interface FixedAssetsData {
  summary: {
    assetCount: number;
    totalCostPoisha: string;
    totalAccumulatedDepPoisha: string;
    totalNetBookValuePoisha: string;
  };
  items: Array<{
    id: string;
    assetCode: string;
    name: string;
    category: string;
    purchaseDate: string;
    purchaseCostPoisha: string;
    salvageValuePoisha: string;
    usefulLifeMonths: number;
    accumulatedDepPoisha: string;
    monthlyDepPoisha: string;
    netBookValuePoisha: string;
    lastDepreciatedMonth?: string | null;
  }>;
}

function getCurrentMonth(): string {
  return new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export function AccountingClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'PNL' | 'BS' | 'CF' | 'BOOKS' | 'VOUCHERS' | 'ASSETS'>('PNL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [pnl, setPnl] = useState<PnlData | null>(null);
  const [bs, setBs] = useState<BalanceSheetData | null>(null);
  const [cf, setCf] = useState<CashFlowData | null>(null);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [bookCode, setBookCode] = useState('1000');
  const [book, setBook] = useState<AccountBookData | null>(null);
  const [recons, setRecons] = useState<ReconciliationRow[]>([]);
  const [journals, setJournals] = useState<JournalRow[]>([]);
  const [assets, setAssets] = useState<FixedAssetsData | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Manual Voucher form
  const [vDesc, setVDesc] = useState('');
  const [vSource, setVSource] = useState('MANUAL');
  const [vLines, setVLines] = useState<Array<{ accountCode: string; debitBdt: string; creditBdt: string; memo: string }>>([
    { accountCode: '1010', debitBdt: '', creditBdt: '', memo: '' },
    { accountCode: '3000', debitBdt: '', creditBdt: '', memo: '' },
  ]);

  // Add CoA Account form
  const [newAcctCode, setNewAcctCode] = useState('');
  const [newAcctName, setNewAcctName] = useState('');
  const [newAcctType, setNewAcctType] = useState('ASSET');
  const [newAcctSub, setNewAcctSub] = useState('BANK');

  // Bank Reconciliation form
  const [recDate, setRecDate] = useState(new Date().toISOString().slice(0, 10));
  const [recBalBdt, setRecBalBdt] = useState('');
  const [recNote, setRecNote] = useState('');

  // Fixed Asset form
  const [assetName, setAssetName] = useState('');
  const [assetCat, setAssetCat] = useState('MACHINERY');
  const [assetDate, setAssetDate] = useState(new Date().toISOString().slice(0, 10));
  const [assetCost, setAssetCost] = useState(100000);
  const [assetSalvage, setAssetSalvage] = useState(5000);
  const [assetLife, setAssetLife] = useState(60);
  const [assetPayAcct, setAssetPayAcct] = useState('1010');
  const [depMonth, setDepMonth] = useState(getCurrentMonth());

  async function loadAll() {
    const qs = new URLSearchParams();
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const asOfQ = toDate ? `?asOf=${toDate}` : '';

    try {
      const [p, b, c, accts, rcs, jrn, ast] = await Promise.all([
        apiRequest<PnlData>(`/businesses/${businessId}/ledger/statements/pnl${q}`),
        apiRequest<BalanceSheetData>(`/businesses/${businessId}/ledger/statements/balance-sheet${asOfQ}`),
        apiRequest<CashFlowData>(`/businesses/${businessId}/ledger/statements/cash-flow${q}`),
        apiRequest<AccountRow[]>(`/businesses/${businessId}/ledger/accounts`),
        apiRequest<ReconciliationRow[]>(`/businesses/${businessId}/ledger/reconciliations`),
        apiRequest<{ items: JournalRow[] }>(`/businesses/${businessId}/ledger/entries?limit=40`),
        apiRequest<FixedAssetsData>(`/businesses/${businessId}/assets`),
      ]);
      setPnl(p);
      setBs(b);
      setCf(c);
      setAccounts(accts);
      setRecons(rcs);
      setJournals(jrn.items);
      setAssets(ast);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load financial statements');
    }
  }

  async function loadBook(code = bookCode) {
    const qs = new URLSearchParams({ accountCode: code });
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    try {
      const data = await apiRequest<AccountBookData>(
        `/businesses/${businessId}/ledger/books?${qs.toString()}`,
      );
      setBook(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load account book');
    }
  }

  useEffect(() => {
    loadAll();
  }, [businessId, fromDate, toDate]);

  useEffect(() => {
    loadBook(bookCode);
  }, [businessId, bookCode, fromDate, toDate]);

  async function handleExportExcel() {
    const qs = new URLSearchParams();
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    try {
      await apiDownload(
        `/businesses/${businessId}/reports/export/financials.xlsx${q}`,
        `financial-statements.xlsx`,
      );
      toast.success('Downloaded multi-sheet Excel financial report (.xlsx)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    }
  }

  async function handlePostVoucher(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/ledger/entries`, {
        method: 'POST',
        body: {
          description: vDesc,
          sourceType: vSource,
          lines: vLines.map((l) => ({
            accountCode: l.accountCode,
            debitPoisha: bdtToPoisha(Number(l.debitBdt || 0)).toString(),
            creditPoisha: bdtToPoisha(Number(l.creditBdt || 0)).toString(),
            memo: l.memo || undefined,
          })),
        },
      });
      toast.success('Balanced double-entry voucher posted!');
      setVDesc('');
      setVLines([
        { accountCode: '1010', debitBdt: '', creditBdt: '', memo: '' },
        { accountCode: '3000', debitBdt: '', creditBdt: '', memo: '' },
      ]);
      await loadAll();
      await loadBook(bookCode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Voucher failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReverseVoucher(entryId: string) {
    try {
      await apiRequest(`/businesses/${businessId}/ledger/entries/${entryId}/reverse`, {
        method: 'POST',
      });
      toast.success('Immutable reversal voucher posted');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reversal failed');
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/ledger/accounts`, {
        method: 'POST',
        body: {
          code: newAcctCode,
          name: newAcctName,
          type: newAcctType,
          subType: newAcctSub,
        },
      });
      toast.success('Custom account added to Chart of Accounts');
      setNewAcctCode('');
      setNewAcctName('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create account');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReconcile(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiRequest<ReconciliationRow>(
        `/businesses/${businessId}/ledger/reconciliations`,
        {
          method: 'POST',
          body: {
            accountCode: bookCode,
            statementDate: recDate,
            statementBalanceBdt: Number(recBalBdt),
            note: recNote || undefined,
          },
        },
      );
      toast.success(
        res.isMatched
          ? `Account ${bookCode} reconciled cleanly (৳0.00 variance)!`
          : `Reconciliation saved with variance ${formatBdt(res.differencePoisha)}`,
      );
      setRecBalBdt('');
      setRecNote('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reconciliation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAsset(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/assets`, {
        method: 'POST',
        body: {
          name: assetName,
          category: assetCat,
          purchaseDate: assetDate,
          purchaseCostBdt: Number(assetCost),
          salvageValueBdt: Number(assetSalvage),
          usefulLifeMonths: Number(assetLife),
          paymentAccountCode: assetPayAcct,
        },
      });
      toast.success('Fixed asset capitalized (Dr 1500 / Cr Bank/Cash/Capital)');
      setAssetName('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to register asset');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRunDepreciation() {
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        assetsDepreciated: number;
        totalDepreciationPoisha: string;
        message?: string;
      }>(`/businesses/${businessId}/assets/depreciate`, {
        method: 'POST',
        body: { periodMonth: depMonth },
      });
      if (res.assetsDepreciated === 0) {
        toast.info(res.message || 'No eligible assets to depreciate');
      } else {
        toast.success(
          `Depreciated ${res.assetsDepreciated} asset(s) totaling ${formatBdt(res.totalDepreciationPoisha)} (Dr 6600 / Cr 1510)`,
        );
      }
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Depreciation run failed');
    } finally {
      setSubmitting(false);
    }
  }

  const totalDraftDebit = vLines.reduce((s, l) => s + Number(l.debitBdt || 0), 0);
  const totalDraftCredit = vLines.reduce((s, l) => s + Number(l.creditBdt || 0), 0);

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-6">
        {/* Header & Export Toolbar */}
        <div className="print:hidden">
          <PageHeader
            title="CFO Accounting Suite & Financial Statements"
            subtitle="Double-Entry P&L, Balance Sheet, Cash Flow, Profit Bridge, Cash/Bank/MFS Books, Manual Vouchers & Fixed Assets."
            actions={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  title="From Date"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  title="To / As-Of Date"
                />
                <button
                  type="button"
                  onClick={() =>
                    exportToCsv(
                      'chart-of-accounts.csv',
                      ['Code', 'Account Name', 'Type', 'Debit (BDT)', 'Credit (BDT)', 'Net Balance (BDT)'],
                      accounts.map((a) => [
                        a.code,
                        a.name,
                        a.type,
                        poishaToBdt(a.totalDebitPoisha),
                        poishaToBdt(a.totalCreditPoisha),
                        poishaToBdt(a.netBalancePoisha),
                      ]),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Print / PDF
                </button>
              </div>
            }
          />
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 text-xs font-bold print:hidden">
          {(
            [
              ['PNL', 'Profit & Loss'],
              ['BS', 'Balance Sheet'],
              ['CF', 'Cash Flow & Bridge'],
              ['BOOKS', 'Cash/Bank/MFS Books'],
              ['VOUCHERS', 'Vouchers & CoA'],
              ['ASSETS', 'Fixed Assets & Dep.'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-lg px-3 py-1.5 transition ${
                tab === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: PROFIT & LOSS */}
        {tab === 'PNL' && pnl && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Profit &amp; Loss Statement (Income Statement)
                </h3>
                <p className="text-xs text-slate-500">
                  {fromDate || toDate ? `Period: ${fromDate || 'Start'} → ${toDate || 'Today'}` : 'All Time · Integer Poisha Double-Entry Ledger'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-500">Net Profit</p>
                <p className={`font-mono text-xl font-extrabold ${BigInt(pnl.netProfitPoisha) >= 0n ? 'text-teal-700' : 'text-rose-700'}`}>
                  {formatBdt(pnl.netProfitPoisha)} ({pnl.netMarginPct.toFixed(1)}%)
                </p>
              </div>
            </div>

            <div className="space-y-5 text-xs">
              <div>
                <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Revenue</p>
                {pnl.revenueLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-slate-100 py-1.5">
                    <span><strong className="font-mono text-slate-500">{l.code}</strong> {l.name}</span>
                    <span className="font-mono font-semibold">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between bg-slate-50 px-2 py-2 font-bold text-slate-900">
                  <span>Total Net Revenue</span>
                  <span className="font-mono">{formatBdt(pnl.totalRevenuePoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div>
                <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Cost of Goods Sold (COGS &amp; Logistics)</p>
                {pnl.cogsLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-slate-100 py-1.5">
                    <span><strong className="font-mono text-slate-500">{l.code}</strong> {l.name}</span>
                    <span className="font-mono">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between bg-teal-50 px-2 py-2 font-bold text-teal-900">
                  <span>Gross Profit ({pnl.grossMarginPct.toFixed(2)}% Margin)</span>
                  <span className="font-mono">{formatBdt(pnl.grossProfitPoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div>
                <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Operating Expenses</p>
                {pnl.expenseLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-slate-100 py-1.5">
                    <span><strong className="font-mono text-slate-500">{l.code}</strong> {l.name}</span>
                    <span className="font-mono">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between bg-slate-900 px-3 py-2.5 text-sm font-extrabold text-white">
                  <span>Net Profit ({pnl.netMarginPct.toFixed(2)}%)</span>
                  <span className="font-mono">{formatBdt(pnl.netProfitPoisha, { showDecimals: true })}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: BALANCE SHEET */}
        {tab === 'BS' && bs && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Balance Sheet</h3>
                <p className="text-xs text-slate-500">As of {new Date(bs.asOf).toLocaleDateString()}</p>
              </div>
              <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${bs.isBalanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                <Scale className="h-3.5 w-3.5" />
                {bs.isBalanced ? 'ASSETS = LIABILITIES + EQUITY (EXACT MATCH)' : 'OUT OF BALANCE'}
              </span>
            </div>

            <div className="grid gap-6 lg:grid-cols-2 text-xs">
              <div>
                <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Assets</p>
                {bs.assets.map((a) => (
                  <div key={a.code} className="flex justify-between border-b border-slate-100 py-1.5">
                    <span><strong className="font-mono text-slate-500">{a.code}</strong> {a.name}</span>
                    <span className="font-mono font-semibold">{formatBdt(a.balancePoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="mt-2 flex justify-between bg-slate-900 px-3 py-2 font-bold text-white">
                  <span>Total Assets</span>
                  <span className="font-mono">{formatBdt(bs.totalAssetsPoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Liabilities</p>
                  {bs.liabilities.map((l) => (
                    <div key={l.code} className="flex justify-between border-b border-slate-100 py-1.5">
                      <span><strong className="font-mono text-slate-500">{l.code}</strong> {l.name}</span>
                      <span className="font-mono font-semibold">{formatBdt(l.balancePoisha, { showDecimals: true })}</span>
                    </div>
                  ))}
                  <div className="flex justify-between bg-slate-100 px-2 py-1.5 font-bold text-slate-900">
                    <span>Total Liabilities</span>
                    <span className="font-mono">{formatBdt(bs.totalLiabilitiesPoisha, { showDecimals: true })}</span>
                  </div>
                </div>

                <div>
                  <p className="mb-2 font-bold uppercase tracking-wider text-slate-500">Owner Equity &amp; Retained Earnings</p>
                  {bs.equity.map((q) => (
                    <div key={q.code} className="flex justify-between border-b border-slate-100 py-1.5">
                      <span><strong className="font-mono text-slate-500">{q.code}</strong> {q.name}</span>
                      <span className="font-mono font-semibold">{formatBdt(q.balancePoisha, { showDecimals: true })}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-b border-slate-100 py-1.5 text-teal-800">
                    <span><strong className="font-mono">CUR</strong> Current Period Net Profit (Unclosed Earnings)</span>
                    <span className="font-mono font-bold">{formatBdt(bs.currentEarningsPoisha, { showDecimals: true })}</span>
                  </div>
                  <div className="mt-2 flex justify-between bg-slate-900 px-3 py-2 font-bold text-white">
                    <span>Total Liabilities + Equity</span>
                    <span className="font-mono">{formatBdt(bs.totalLiabilitiesAndEquityPoisha, { showDecimals: true })}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CASH FLOW & PROFIT VS. CASH BRIDGE */}
        {tab === 'CF' && cf && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7 text-xs">
              <h3 className="mb-4 text-sm font-extrabold text-slate-900">
                Direct Cash Flow Statement (Cash + Bank + MFS)
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between rounded bg-slate-50 px-3 py-2 font-bold">
                  <span>Opening Cash, Bank &amp; MFS</span>
                  <span className="font-mono">{formatBdt(cf.openingCashPoisha)}</span>
                </div>
                <div className="rounded border border-slate-200 p-3 space-y-1">
                  <p className="font-bold text-slate-800">1. Operating Activities</p>
                  <div className="flex justify-between text-slate-600">
                    <span>Cash Inflows (POS, COD Settlements, B2B Collections)</span>
                    <span className="font-mono text-emerald-700">+{formatBdt(cf.operating.inflowPoisha)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Cash Outflows (Suppliers, Ads, Rent, Payroll, Expenses)</span>
                    <span className="font-mono text-rose-600">−{formatBdt(cf.operating.outflowPoisha)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-1 font-bold">
                    <span>Net Operating Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.operating.netPoisha)}</span>
                  </div>
                </div>
                <div className="rounded border border-slate-200 p-3 space-y-1">
                  <p className="font-bold text-slate-800">2. Investing Activities (Fixed Assets &amp; Machinery)</p>
                  <div className="flex justify-between font-bold">
                    <span>Net Investing Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.investing.netPoisha)}</span>
                  </div>
                </div>
                <div className="rounded border border-slate-200 p-3 space-y-1">
                  <p className="font-bold text-slate-800">3. Financing Activities (Owner Capital, Drawings, Loans)</p>
                  <div className="flex justify-between font-bold">
                    <span>Net Financing Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.financing.netPoisha)}</span>
                  </div>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-900 px-3 py-2.5 text-sm font-extrabold text-white">
                  <span>Closing Cash, Bank &amp; MFS Balance</span>
                  <span className="font-mono">{formatBdt(cf.closingCashPoisha)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-6 shadow-xs lg:col-span-5 text-xs">
              <h3 className="mb-1 text-sm font-extrabold text-teal-950">
                &ldquo;Where Is My Profit?&rdquo; — Profit vs. Cash Bridge
              </h3>
              <p className="mb-4 text-[11px] text-teal-800">
                Reconciles accounting profit with actual working capital tied up in couriers, dealers &amp; stock.
              </p>
              <div className="space-y-2.5">
                <div className="flex justify-between rounded bg-white p-2.5 font-bold">
                  <span>Accrual Net Profit</span>
                  <span className="font-mono text-teal-800">{formatBdt(cf.profitVsCashBridge.netProfitPoisha)}</span>
                </div>
                <div className="flex justify-between rounded bg-white/80 p-2.5">
                  <span>Tied in Pending Courier COD (1100)</span>
                  <span className="font-mono font-bold text-amber-700">{formatBdt(cf.profitVsCashBridge.courierCodReceivablePoisha)}</span>
                </div>
                <div className="flex justify-between rounded bg-white/80 p-2.5">
                  <span>Tied in B2B Dealer Receivables (1110)</span>
                  <span className="font-mono font-bold text-amber-700">{formatBdt(cf.profitVsCashBridge.b2bDealerReceivablePoisha)}</span>
                </div>
                <div className="flex justify-between rounded bg-white/80 p-2.5">
                  <span>Capital Held in Inventory (12xx)</span>
                  <span className="font-mono font-bold text-slate-900">{formatBdt(cf.profitVsCashBridge.inventoryTiedUpPoisha)}</span>
                </div>
                <div className="flex justify-between rounded bg-white/80 p-2.5">
                  <span>Unpaid Supplier &amp; Salary Payables (2000/2100)</span>
                  <span className="font-mono font-bold text-rose-700">{formatBdt(cf.profitVsCashBridge.unpaidPayablesPoisha)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CASH / BANK / MFS BOOKS & RECONCILIATION */}
        {tab === 'BOOKS' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-teal-600" />
                    <select
                      value={bookCode}
                      onChange={(e) => setBookCode(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.code}>
                          {a.code} — {a.name} ({formatBdt(a.netBalancePoisha)})
                        </option>
                      ))}
                    </select>
                  </div>
                  {book && (
                    <span className="rounded-full bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-white">
                      Closing: {formatBdt(book.closingBalancePoisha, { showDecimals: true })}
                    </span>
                  )}
                </div>

                {book && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Date / Entry #</th>
                          <th className="py-2 pr-3">Description</th>
                          <th className="py-2 pr-3 text-right">Debit</th>
                          <th className="py-2 pr-3 text-right">Credit</th>
                          <th className="py-2 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {book.rows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-400">
                              No transactions in this account yet.
                            </td>
                          </tr>
                        ) : (
                          book.rows.map((r) => (
                            <tr key={r.lineId}>
                              <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">
                                <div>{new Date(r.entryDate).toLocaleDateString()}</div>
                                <div>{r.entryNumber}</div>
                              </td>
                              <td className="py-2 pr-3 text-slate-800">{r.description}</td>
                              <td className="py-2 pr-3 text-right font-mono text-emerald-700">
                                {BigInt(r.debitPoisha) > 0n ? formatBdt(r.debitPoisha) : '—'}
                              </td>
                              <td className="py-2 pr-3 text-right font-mono text-rose-600">
                                {BigInt(r.creditPoisha) > 0n ? formatBdt(r.creditPoisha) : '—'}
                              </td>
                              <td className="py-2 text-right font-mono font-bold text-slate-900">
                                {formatBdt(r.runningBalancePoisha)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="space-y-4 lg:col-span-4">
                <form
                  onSubmit={handleReconcile}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs text-xs space-y-3"
                >
                  <h3 className="text-sm font-bold text-slate-900">
                    Reconcile Statement ({bookCode})
                  </h3>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Statement Date</span>
                    <input
                      type="date"
                      required
                      value={recDate}
                      onChange={(e) => setRecDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Actual Bank/bKash Ending Balance (৳)</span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={recBalBdt}
                      onChange={(e) => setRecBalBdt(e.target.value)}
                      placeholder="e.g., 452000.00"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <input
                    value={recNote}
                    onChange={(e) => setRecNote(e.target.value)}
                    placeholder="Reconciliation note..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-600 py-2 font-bold text-white hover:bg-teal-700"
                  >
                    Compare &amp; Save Reconciliation
                  </button>
                </form>

                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs text-xs">
                  <h4 className="mb-2 font-bold text-slate-900">Recent Reconciliations</h4>
                  <div className="space-y-2">
                    {recons.slice(0, 6).map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
                        <div className="flex justify-between font-bold">
                          <span>{r.accountCode} · {new Date(r.statementDate).toLocaleDateString()}</span>
                          <span className={r.isMatched ? 'text-emerald-700' : 'text-rose-600'}>
                            {r.isMatched ? 'MATCHED' : `Diff ${formatBdt(r.differencePoisha)}`}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Stmt: {formatBdt(r.statementBalancePoisha)} · GL: {formatBdt(r.ledgerBalancePoisha)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: MANUAL JOURNAL VOUCHERS & CHART OF ACCOUNTS EDITOR */}
        {tab === 'VOUCHERS' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handlePostVoucher}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8 text-xs space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Post Manual Journal Voucher (Owner Capital, Drawings, Bank Transfers, Adjustments)
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                      totalDraftDebit > 0 && Math.abs(totalDraftDebit - totalDraftCredit) < 0.001
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    Dr ৳{totalDraftDebit.toFixed(2)} vs Cr ৳{totalDraftCredit.toFixed(2)}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    required
                    value={vDesc}
                    onChange={(e) => setVDesc(e.target.value)}
                    placeholder="Voucher description (e.g. Owner capital injected into bank) *"
                    className="rounded-lg border border-slate-300 px-3 py-2 sm:col-span-2"
                  />
                  <select
                    value={vSource}
                    onChange={(e) => setVSource(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="MANUAL">MANUAL</option>
                    <option value="OWNER_CAPITAL">OWNER_CAPITAL</option>
                    <option value="EXPENSE">EXPENSE</option>
                  </select>
                </div>

                {vLines.map((line, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <select
                      value={line.accountCode}
                      onChange={(e) =>
                        setVLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, accountCode: e.target.value } : l)),
                        )
                      }
                      className="rounded border border-slate-300 px-2 py-1.5 sm:col-span-5"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.code}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={line.debitBdt}
                      onChange={(e) =>
                        setVLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, debitBdt: e.target.value } : l)),
                        )
                      }
                      placeholder="Debit (৳)"
                      className="rounded border border-slate-300 px-2 py-1.5 sm:col-span-2"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={line.creditBdt}
                      onChange={(e) =>
                        setVLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, creditBdt: e.target.value } : l)),
                        )
                      }
                      placeholder="Credit (৳)"
                      className="rounded border border-slate-300 px-2 py-1.5 sm:col-span-2"
                    />
                    <input
                      value={line.memo}
                      onChange={(e) =>
                        setVLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, memo: e.target.value } : l)),
                        )
                      }
                      placeholder="Line memo"
                      className="rounded border border-slate-300 px-2 py-1.5 sm:col-span-2"
                    />
                    <div className="flex items-center justify-end sm:col-span-1">
                      {vLines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setVLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setVLines((prev) => [
                        ...prev,
                        { accountCode: '1000', debitBdt: '', creditBdt: '', memo: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 font-semibold text-teal-700"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Line
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-lg bg-slate-900 px-5 py-2 font-bold text-white hover:bg-slate-800"
                  >
                    Post Balanced Voucher
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleCreateAccount}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4 text-xs space-y-3"
              >
                <h3 className="text-sm font-bold text-slate-900">Add Custom CoA Account</h3>
                <input
                  required
                  value={newAcctCode}
                  onChange={(e) => setNewAcctCode(e.target.value)}
                  placeholder="Account Code (e.g. 1011, 1021, 6150)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
                <input
                  required
                  value={newAcctName}
                  onChange={(e) => setNewAcctName(e.target.value)}
                  placeholder="Account Name (e.g. City Bank A/C)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newAcctType}
                    onChange={(e) => setNewAcctType(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="ASSET">ASSET</option>
                    <option value="LIABILITY">LIABILITY</option>
                    <option value="EQUITY">EQUITY</option>
                    <option value="REVENUE">REVENUE</option>
                    <option value="COGS">COGS</option>
                    <option value="EXPENSE">EXPENSE</option>
                  </select>
                  <input
                    value={newAcctSub}
                    onChange={(e) => setNewAcctSub(e.target.value)}
                    placeholder="SubType (BANK/CASH/CUSTOM)"
                    className="rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-teal-600 py-2 font-bold text-white hover:bg-teal-700"
                >
                  Add to Chart of Accounts
                </button>
              </form>
            </div>

            {/* Journal Register with Immutable Reversal */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-sm font-bold text-slate-900">
                Immutable Journal Register (Click Reverse for Mirror Reversal Entry)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Entry # / Date</th>
                      <th className="py-2 pr-3">Source</th>
                      <th className="py-2 pr-3">Description &amp; Lines</th>
                      <th className="py-2 pr-3 text-right">Amount</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {journals.map((j) => (
                      <tr key={j.id}>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">
                          <div className="font-bold text-slate-900">{j.entryNumber}</div>
                          <div className="text-slate-400">{new Date(j.entryDate).toLocaleDateString()}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[10px] text-slate-600">{j.sourceType}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900">{j.description}</p>
                          <p className="text-[10px] text-slate-500">
                            {j.lines
                              .map((l) =>
                                BigInt(l.debitPoisha) > 0n
                                  ? `Dr ${l.account.code} ${formatBdt(l.debitPoisha)}`
                                  : `Cr ${l.account.code} ${formatBdt(l.creditPoisha)}`,
                              )
                              .join(' · ')}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold">
                          {formatBdt(j.totalDebitPoisha)}
                        </td>
                        <td className="py-2.5 text-right">
                          {j.sourceType !== 'REVERSAL' && (
                            <button
                              type="button"
                              onClick={() => handleReverseVoucher(j.id)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              <RotateCcw className="h-3 w-3" /> Reverse
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: FIXED ASSETS & MONTHLY DEPRECIATION */}
        {tab === 'ASSETS' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleCreateAsset}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5 text-xs space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Building className="h-4 w-4 text-teal-600" />
                  <h3 className="text-sm font-bold text-slate-900">Capitalize New Fixed Asset</h3>
                </div>
                <input
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="Asset Name (e.g. CO2 Laser Machine, Delivery Van) *"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={assetCat}
                    onChange={(e) => setAssetCat(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="MACHINERY">MACHINERY</option>
                    <option value="EQUIPMENT">EQUIPMENT</option>
                    <option value="FURNITURE">FURNITURE</option>
                    <option value="VEHICLE">VEHICLE</option>
                    <option value="IT_HARDWARE">IT_HARDWARE</option>
                    <option value="LEASEHOLD">LEASEHOLD</option>
                  </select>
                  <input
                    type="date"
                    required
                    value={assetDate}
                    onChange={(e) => setAssetDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label>
                    <span className="mb-1 block font-semibold">Cost (৳)</span>
                    <input
                      type="number"
                      min={1}
                      value={assetCost}
                      onChange={(e) => setAssetCost(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Salvage (৳)</span>
                    <input
                      type="number"
                      min={0}
                      value={assetSalvage}
                      onChange={(e) => setAssetSalvage(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="mb-1 block font-semibold">Life (Mos)</span>
                    <input
                      type="number"
                      min={1}
                      value={assetLife}
                      onChange={(e) => setAssetLife(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 px-2 py-1.5"
                    />
                  </label>
                </div>
                <select
                  value={assetPayAcct}
                  onChange={(e) => setAssetPayAcct(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="1010">Funded via 1010 Bank</option>
                  <option value="1000">Funded via 1000 Cash</option>
                  <option value="2000">Funded via 2000 Supplier Payable</option>
                  <option value="3000">Funded via 3000 Owner Capital</option>
                </select>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-slate-900 py-2 font-bold text-white hover:bg-slate-800"
                >
                  Register Fixed Asset (Dr 1500)
                </button>
              </form>

              <div className="space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs text-xs">
                  <div>
                    <p className="font-bold text-slate-900">Run Monthly Straight-Line Depreciation</p>
                    <p className="text-[11px] text-slate-500">
                      Auto-posts Dr 6600 Depreciation Expense / Cr 1510 Accumulated Depreciation (idempotent per month).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="month"
                      value={depMonth}
                      onChange={(e) => setDepMonth(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleRunDepreciation}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3.5 py-1.5 font-bold text-white hover:bg-teal-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Run Depreciation
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                  {assets && (
                    <div className="mb-3 flex flex-wrap justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">
                        Fixed Asset Register ({assets.summary.assetCount} active)
                      </span>
                      <span className="font-mono font-bold text-teal-800">
                        Net Book Value: {formatBdt(assets.summary.totalNetBookValuePoisha)}
                      </span>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Asset</th>
                          <th className="py-2 pr-3 text-right">Cost</th>
                          <th className="py-2 pr-3 text-right">Monthly Dep.</th>
                          <th className="py-2 pr-3 text-right">Accum. Dep.</th>
                          <th className="py-2 text-right">Net Book Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {assets?.items.map((a) => (
                          <tr key={a.id}>
                            <td className="py-2 pr-3">
                              <p className="font-bold text-slate-900">{a.name}</p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {a.assetCode} · {a.category} · {a.usefulLifeMonths}m
                              </p>
                            </td>
                            <td className="py-2 pr-3 text-right font-mono">{formatBdt(a.purchaseCostPoisha)}</td>
                            <td className="py-2 pr-3 text-right font-mono text-amber-700">{formatBdt(a.monthlyDepPoisha)}/m</td>
                            <td className="py-2 pr-3 text-right font-mono text-rose-600">{formatBdt(a.accumulatedDepPoisha)}</td>
                            <td className="py-2 text-right font-mono font-bold text-slate-900">{formatBdt(a.netBookValuePoisha)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
