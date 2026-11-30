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
import {
  AppSelect,
  Badge,
  Button,
  Input,
  Label,
  PageHeader,
  SlideOver,
  Tabs,
  TabsList,
  TabsTrigger,
  exportToCsv,
} from '@/components/ui';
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
  const [voucherDrawerOpen, setVoucherDrawerOpen] = useState(false);
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);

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
      setVoucherDrawerOpen(false);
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
      setAssetDrawerOpen(false);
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
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 w-36"
                  title="From Date"
                />
                <span className="text-muted-foreground">to</span>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 w-36"
                  title="To / As-Of Date"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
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
                >
                  <Download className="h-4 w-4" />
                  <span>CSV</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleExportExcel}
                  className="bg-emerald-700 text-white hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Export Excel (.xlsx)</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer className="h-4 w-4" />
                  <span>Print / PDF</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setTab('ASSETS');
                    setAssetDrawerOpen(true);
                  }}
                >
                  <Building className="h-4 w-4" />
                  <span>Register Asset</span>
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => {
                    setTab('VOUCHERS');
                    setVoucherDrawerOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  <span>New Journal</span>
                </Button>
              </div>
            }
          />
        </div>

        {/* Navigation Tabs */}
        <Tabs
          value={tab}
          onValueChange={(v) =>
            setTab(v as 'PNL' | 'BS' | 'CF' | 'BOOKS' | 'VOUCHERS' | 'ASSETS')
          }
          className="print:hidden"
        >
          <TabsList>
            <TabsTrigger value="PNL">Profit &amp; Loss</TabsTrigger>
            <TabsTrigger value="BS">Balance Sheet</TabsTrigger>
            <TabsTrigger value="CF">Cash Flow &amp; Bridge</TabsTrigger>
            <TabsTrigger value="BOOKS">Cash/Bank/MFS Books</TabsTrigger>
            <TabsTrigger value="VOUCHERS">Vouchers &amp; CoA</TabsTrigger>
            <TabsTrigger value="ASSETS">Fixed Assets &amp; Dep.</TabsTrigger>
          </TabsList>
        </Tabs>

        {/* TAB 1: PROFIT & LOSS */}
        {tab === 'PNL' && pnl && (
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-foreground">
                  Profit &amp; Loss Statement (Income Statement)
                </h3>
                <p className="text-sm text-muted-foreground">
                  {fromDate || toDate ? `Period: ${fromDate || 'Start'} → ${toDate || 'Today'}` : 'All Time · Integer Poisha Double-Entry Ledger'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-muted-foreground">Net Profit</p>
                <p className={`font-mono text-xl font-extrabold ${BigInt(pnl.netProfitPoisha) >= 0n ? 'text-teal-700 dark:text-teal-400' : 'text-rose-700 dark:text-rose-400'}`}>
                  {formatBdt(pnl.netProfitPoisha)} ({pnl.netMarginPct.toFixed(1)}%)
                </p>
              </div>
            </div>

            <div className="space-y-5 text-sm">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Revenue</p>
                {pnl.revenueLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-border/60 py-2">
                    <span><strong className="font-mono text-muted-foreground">{l.code}</strong> {l.name}</span>
                    <span className="font-mono font-semibold">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between bg-muted/60 px-3 py-2.5 font-bold text-foreground">
                  <span>Total Net Revenue</span>
                  <span className="font-mono">{formatBdt(pnl.totalRevenuePoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Cost of Goods Sold (COGS &amp; Logistics)</p>
                {pnl.cogsLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-border/60 py-2">
                    <span><strong className="font-mono text-muted-foreground">{l.code}</strong> {l.name}</span>
                    <span className="font-mono">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between bg-teal-50 px-3 py-2.5 font-bold text-teal-900 dark:bg-teal-950/40 dark:text-teal-200">
                  <span>Gross Profit ({pnl.grossMarginPct.toFixed(2)}% Margin)</span>
                  <span className="font-mono">{formatBdt(pnl.grossProfitPoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Operating Expenses</p>
                {pnl.expenseLines.map((l) => (
                  <div key={l.code} className="flex justify-between border-b border-border/60 py-2">
                    <span><strong className="font-mono text-muted-foreground">{l.code}</strong> {l.name}</span>
                    <span className="font-mono">{formatBdt(l.amountPoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="flex justify-between rounded-lg bg-slate-900 px-3.5 py-3 text-base font-extrabold text-white">
                  <span>Net Profit ({pnl.netMarginPct.toFixed(2)}%)</span>
                  <span className="font-mono">{formatBdt(pnl.netProfitPoisha, { showDecimals: true })}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: BALANCE SHEET */}
        {tab === 'BS' && bs && (
          <div className="rounded-xl border border-border bg-card p-6 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-foreground">Balance Sheet</h3>
                <p className="text-sm text-muted-foreground">As of {new Date(bs.asOf).toLocaleDateString()}</p>
              </div>
              <Badge variant={bs.isBalanced ? 'success' : 'destructive'} className="gap-1.5 px-3 py-1">
                <Scale className="h-3.5 w-3.5" />
                {bs.isBalanced ? 'ASSETS = LIABILITIES + EQUITY (EXACT MATCH)' : 'OUT OF BALANCE'}
              </Badge>
            </div>

            <div className="grid gap-6 text-sm lg:grid-cols-2">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Assets</p>
                {bs.assets.map((a) => (
                  <div key={a.code} className="flex justify-between border-b border-border/60 py-2">
                    <span><strong className="font-mono text-muted-foreground">{a.code}</strong> {a.name}</span>
                    <span className="font-mono font-semibold">{formatBdt(a.balancePoisha, { showDecimals: true })}</span>
                  </div>
                ))}
                <div className="mt-2 flex justify-between rounded-lg bg-slate-900 px-3.5 py-2.5 font-bold text-white">
                  <span>Total Assets</span>
                  <span className="font-mono">{formatBdt(bs.totalAssetsPoisha, { showDecimals: true })}</span>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Liabilities</p>
                  {bs.liabilities.map((l) => (
                    <div key={l.code} className="flex justify-between border-b border-border/60 py-2">
                      <span><strong className="font-mono text-muted-foreground">{l.code}</strong> {l.name}</span>
                      <span className="font-mono font-semibold">{formatBdt(l.balancePoisha, { showDecimals: true })}</span>
                    </div>
                  ))}
                  <div className="flex justify-between bg-muted/60 px-3 py-2 font-bold text-foreground">
                    <span>Total Liabilities</span>
                    <span className="font-mono">{formatBdt(bs.totalLiabilitiesPoisha, { showDecimals: true })}</span>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Owner Equity &amp; Retained Earnings</p>
                  {bs.equity.map((q) => (
                    <div key={q.code} className="flex justify-between border-b border-border/60 py-2">
                      <span><strong className="font-mono text-muted-foreground">{q.code}</strong> {q.name}</span>
                      <span className="font-mono font-semibold">{formatBdt(q.balancePoisha, { showDecimals: true })}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-b border-border/60 py-2 text-teal-800 dark:text-teal-300">
                    <span><strong className="font-mono">CUR</strong> Current Period Net Profit (Unclosed Earnings)</span>
                    <span className="font-mono font-bold">{formatBdt(bs.currentEarningsPoisha, { showDecimals: true })}</span>
                  </div>
                  <div className="mt-2 flex justify-between rounded-lg bg-slate-900 px-3.5 py-2.5 font-bold text-white">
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
            <div className="rounded-xl border border-border bg-card p-6 text-sm shadow-xs lg:col-span-7">
              <h3 className="mb-4 text-base font-extrabold text-foreground">
                Direct Cash Flow Statement (Cash + Bank + MFS)
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between rounded-lg bg-muted/50 px-3.5 py-2.5 font-bold">
                  <span>Opening Cash, Bank &amp; MFS</span>
                  <span className="font-mono">{formatBdt(cf.openingCashPoisha)}</span>
                </div>
                <div className="space-y-1.5 rounded-lg border border-border p-3.5">
                  <p className="font-bold text-foreground">1. Operating Activities</p>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Cash Inflows (POS, COD Settlements, B2B Collections)</span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">+{formatBdt(cf.operating.inflowPoisha)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Cash Outflows (Suppliers, Ads, Rent, Payroll, Expenses)</span>
                    <span className="font-mono text-rose-600 dark:text-rose-400">−{formatBdt(cf.operating.outflowPoisha)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1.5 font-bold">
                    <span>Net Operating Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.operating.netPoisha)}</span>
                  </div>
                </div>
                <div className="space-y-1.5 rounded-lg border border-border p-3.5">
                  <p className="font-bold text-foreground">2. Investing Activities (Fixed Assets &amp; Machinery)</p>
                  <div className="flex justify-between font-bold">
                    <span>Net Investing Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.investing.netPoisha)}</span>
                  </div>
                </div>
                <div className="space-y-1.5 rounded-lg border border-border p-3.5">
                  <p className="font-bold text-foreground">3. Financing Activities (Owner Capital, Drawings, Loans)</p>
                  <div className="flex justify-between font-bold">
                    <span>Net Financing Cash Flow</span>
                    <span className="font-mono">{formatBdt(cf.financing.netPoisha)}</span>
                  </div>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-900 px-3.5 py-3 text-base font-extrabold text-white">
                  <span>Closing Cash, Bank &amp; MFS Balance</span>
                  <span className="font-mono">{formatBdt(cf.closingCashPoisha)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-6 text-sm shadow-xs dark:border-teal-800 dark:bg-teal-950/30 lg:col-span-5">
              <h3 className="mb-1 text-base font-extrabold text-teal-950 dark:text-teal-200">
                &ldquo;Where Is My Profit?&rdquo; — Profit vs. Cash Bridge
              </h3>
              <p className="mb-4 text-sm text-teal-800 dark:text-teal-300">
                Reconciles accounting profit with actual working capital tied up in couriers, dealers &amp; stock.
              </p>
              <div className="space-y-2.5">
                <div className="flex justify-between rounded-lg bg-card p-3 font-bold">
                  <span>Accrual Net Profit</span>
                  <span className="font-mono text-teal-800 dark:text-teal-300">{formatBdt(cf.profitVsCashBridge.netProfitPoisha)}</span>
                </div>
                <div className="flex justify-between rounded-lg bg-card/90 p-3">
                  <span>Tied in Pending Courier COD (1100)</span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400">{formatBdt(cf.profitVsCashBridge.courierCodReceivablePoisha)}</span>
                </div>
                <div className="flex justify-between rounded-lg bg-card/90 p-3">
                  <span>Tied in B2B Dealer Receivables (1110)</span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400">{formatBdt(cf.profitVsCashBridge.b2bDealerReceivablePoisha)}</span>
                </div>
                <div className="flex justify-between rounded-lg bg-card/90 p-3">
                  <span>Capital Held in Inventory (12xx)</span>
                  <span className="font-mono font-bold text-foreground">{formatBdt(cf.profitVsCashBridge.inventoryTiedUpPoisha)}</span>
                </div>
                <div className="flex justify-between rounded-lg bg-card/90 p-3">
                  <span>Unpaid Supplier &amp; Salary Payables (2000/2100)</span>
                  <span className="font-mono font-bold text-rose-700 dark:text-rose-400">{formatBdt(cf.profitVsCashBridge.unpaidPayablesPoisha)}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CASH / BANK / MFS BOOKS & RECONCILIATION */}
        {tab === 'BOOKS' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-5 w-5 text-teal-600" />
                    <AppSelect
                      value={bookCode}
                      onValueChange={setBookCode}
                      options={accounts.map((a) => ({
                        value: a.code,
                        label: `${a.code} — ${a.name} (${formatBdt(a.netBalancePoisha)})`,
                      }))}
                      triggerClassName="w-72 font-bold"
                    />
                  </div>
                  {book && (
                    <Badge className="px-3 py-1 font-mono text-sm font-bold">
                      Closing: {formatBdt(book.closingBalancePoisha, { showDecimals: true })}
                    </Badge>
                  )}
                </div>

                {book && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2.5 pr-3">Date / Entry #</th>
                          <th className="py-2.5 pr-3">Description</th>
                          <th className="py-2.5 pr-3 text-right">Debit</th>
                          <th className="py-2.5 pr-3 text-right">Credit</th>
                          <th className="py-2.5 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {book.rows.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-muted-foreground">
                              No transactions in this account yet.
                            </td>
                          </tr>
                        ) : (
                          book.rows.map((r) => (
                            <tr key={r.lineId}>
                              <td className="py-2.5 pr-3 font-mono text-sm text-muted-foreground">
                                <div>{new Date(r.entryDate).toLocaleDateString()}</div>
                                <div className="text-xs">{r.entryNumber}</div>
                              </td>
                              <td className="py-2.5 pr-3 text-foreground">{r.description}</td>
                              <td className="py-2.5 pr-3 text-right font-mono text-emerald-700 dark:text-emerald-400">
                                {BigInt(r.debitPoisha) > 0n ? formatBdt(r.debitPoisha) : '—'}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono text-rose-600 dark:text-rose-400">
                                {BigInt(r.creditPoisha) > 0n ? formatBdt(r.creditPoisha) : '—'}
                              </td>
                              <td className="py-2.5 text-right font-mono font-bold text-foreground">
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
                  className="space-y-3.5 rounded-xl border border-border bg-card p-5 text-sm shadow-xs"
                >
                  <h3 className="text-base font-bold text-foreground">
                    Reconcile Statement ({bookCode})
                  </h3>
                  <div>
                    <Label className="mb-1.5 block">Statement Date</Label>
                    <Input
                      type="date"
                      required
                      value={recDate}
                      onChange={(e) => setRecDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5 block">Actual Bank/bKash Ending Balance (৳)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      required
                      value={recBalBdt}
                      onChange={(e) => setRecBalBdt(e.target.value)}
                      placeholder="e.g., 452000.00"
                    />
                  </div>
                  <Input
                    value={recNote}
                    onChange={(e) => setRecNote(e.target.value)}
                    placeholder="Reconciliation note..."
                  />
                  <Button type="submit" variant="brand" disabled={submitting} className="w-full">
                    Compare &amp; Save Reconciliation
                  </Button>
                </form>

                <div className="rounded-xl border border-border bg-card p-4 text-sm shadow-xs">
                  <h4 className="mb-2.5 font-bold text-foreground">Recent Reconciliations</h4>
                  <div className="space-y-2">
                    {recons.slice(0, 6).map((r) => (
                      <div key={r.id} className="rounded-lg border border-border bg-muted/40 p-3">
                        <div className="flex justify-between font-bold">
                          <span>{r.accountCode} · {new Date(r.statementDate).toLocaleDateString()}</span>
                          <span className={r.isMatched ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {r.isMatched ? 'MATCHED' : `Diff ${formatBdt(r.differencePoisha)}`}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-xs">
              <div>
                <p className="font-bold text-foreground">Double-Entry Manual Vouchers &amp; Chart of Accounts</p>
                <p className="text-sm text-muted-foreground">
                  Post Owner Capital, Drawings, Bank Transfers or Reversals cleanly without cluttering the ledger register.
                </p>
              </div>
              <Button
                type="button"
                variant="brand"
                onClick={() => setVoucherDrawerOpen(true)}
              >
                <Plus className="h-4 w-4" /> Post Manual Voucher
              </Button>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleCreateAccount}
                className="h-fit space-y-3.5 rounded-xl border border-border bg-card p-5 text-sm shadow-xs lg:col-span-4"
              >
                <h3 className="text-base font-bold text-foreground">Add Custom CoA Account</h3>
                <Input
                  required
                  value={newAcctCode}
                  onChange={(e) => setNewAcctCode(e.target.value)}
                  placeholder="Account Code (e.g. 1011, 1021, 6150)"
                  className="font-mono"
                />
                <Input
                  required
                  value={newAcctName}
                  onChange={(e) => setNewAcctName(e.target.value)}
                  placeholder="Account Name (e.g. City Bank A/C)"
                />
                <div className="grid grid-cols-2 gap-3">
                  <AppSelect
                    value={newAcctType}
                    onValueChange={setNewAcctType}
                    options={[
                      { value: 'ASSET', label: 'ASSET' },
                      { value: 'LIABILITY', label: 'LIABILITY' },
                      { value: 'EQUITY', label: 'EQUITY' },
                      { value: 'REVENUE', label: 'REVENUE' },
                      { value: 'COGS', label: 'COGS' },
                      { value: 'EXPENSE', label: 'EXPENSE' },
                    ]}
                  />
                  <Input
                    value={newAcctSub}
                    onChange={(e) => setNewAcctSub(e.target.value)}
                    placeholder="SubType (BANK/CASH/CUSTOM)"
                    className="font-mono"
                  />
                </div>
                <Button type="submit" variant="brand" disabled={submitting} className="w-full">
                  Add to Chart of Accounts
                </Button>
              </form>

              {/* Journal Register with Immutable Reversal */}
              <div className="rounded-xl border border-border bg-card p-5 shadow-xs lg:col-span-8">
                <h3 className="mb-3 text-base font-bold text-foreground">
                  Immutable Journal Register (Click Reverse for Mirror Reversal Entry)
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Entry # / Date</th>
                        <th className="py-2.5 pr-3">Source</th>
                        <th className="py-2.5 pr-3">Description &amp; Lines</th>
                        <th className="py-2.5 pr-3 text-right">Amount</th>
                        <th className="py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {journals.map((j) => (
                        <tr key={j.id}>
                          <td className="py-3 pr-3 font-mono text-sm">
                            <div className="font-bold text-foreground">{j.entryNumber}</div>
                            <div className="text-xs text-muted-foreground">{new Date(j.entryDate).toLocaleDateString()}</div>
                          </td>
                          <td className="py-3 pr-3">
                            <Badge variant="secondary" className="font-mono">{j.sourceType}</Badge>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-foreground">{j.description}</p>
                            <p className="text-xs text-muted-foreground">
                              {j.lines
                                .map((l) =>
                                  BigInt(l.debitPoisha) > 0n
                                    ? `Dr ${l.account.code} ${formatBdt(l.debitPoisha)}`
                                    : `Cr ${l.account.code} ${formatBdt(l.creditPoisha)}`,
                                )
                                .join(' · ')}
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono font-bold">
                            {formatBdt(j.totalDebitPoisha)}
                          </td>
                          <td className="py-3 text-right">
                            {j.sourceType !== 'REVERSAL' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => handleReverseVoucher(j.id)}
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reverse
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: FIXED ASSETS & MONTHLY DEPRECIATION */}
        {tab === 'ASSETS' && (
          <div className="space-y-4">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-xs">
                <div>
                  <p className="font-bold text-foreground">Run Monthly Straight-Line Depreciation</p>
                  <p className="text-sm text-muted-foreground">
                    Auto-posts Dr 6600 Depreciation Expense / Cr 1510 Accumulated Depreciation (idempotent per month).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setAssetDrawerOpen(true)}>
                    <Building className="h-4 w-4" /> Capitalize Asset
                  </Button>
                  <Input
                    type="month"
                    value={depMonth}
                    onChange={(e) => setDepMonth(e.target.value)}
                    className="h-9 w-40 font-mono"
                  />
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    disabled={submitting}
                    onClick={handleRunDepreciation}
                  >
                    <CheckCircle2 className="h-4 w-4" /> Run Depreciation
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                {assets && (
                  <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
                    <span className="font-bold text-foreground">
                      Fixed Asset Register ({assets.summary.assetCount} active)
                    </span>
                    <span className="font-mono font-bold text-teal-800 dark:text-teal-300">
                      Net Book Value: {formatBdt(assets.summary.totalNetBookValuePoisha)}
                    </span>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="py-2.5 pr-3">Asset</th>
                        <th className="py-2.5 pr-3 text-right">Cost</th>
                        <th className="py-2.5 pr-3 text-right">Monthly Dep.</th>
                        <th className="py-2.5 pr-3 text-right">Accum. Dep.</th>
                        <th className="py-2.5 text-right">Net Book Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {assets?.items.map((a) => (
                        <tr key={a.id}>
                          <td className="py-3 pr-3">
                            <p className="font-bold text-foreground">{a.name}</p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {a.assetCode} · {a.category} · {a.usefulLifeMonths}m
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-right font-mono">{formatBdt(a.purchaseCostPoisha)}</td>
                          <td className="py-3 pr-3 text-right font-mono text-amber-700 dark:text-amber-400">{formatBdt(a.monthlyDepPoisha)}/m</td>
                          <td className="py-3 pr-3 text-right font-mono text-rose-600 dark:text-rose-400">{formatBdt(a.accumulatedDepPoisha)}</td>
                          <td className="py-3 text-right font-mono font-bold text-foreground">{formatBdt(a.netBookValuePoisha)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SlideOver 1: Post Manual Double-Entry Voucher */}
      <SlideOver
        open={voucherDrawerOpen}
        onClose={() => setVoucherDrawerOpen(false)}
        title="Post Manual Journal Voucher"
        subtitle="Owner Capital, Drawings, Bank Transfers & Balanced Ledger Adjustments."
        width="xl"
      >
        <form onSubmit={handlePostVoucher} className="space-y-4 text-sm">
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3.5 py-2.5">
            <span className="font-semibold text-muted-foreground">Balance Check</span>
            <Badge
              variant={
                totalDraftDebit > 0 && Math.abs(totalDraftDebit - totalDraftCredit) < 0.001
                  ? 'success'
                  : 'warning'
              }
              className="font-mono font-bold"
            >
              Dr ৳{totalDraftDebit.toFixed(2)} vs Cr ৳{totalDraftCredit.toFixed(2)}
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              required
              value={vDesc}
              onChange={(e) => setVDesc(e.target.value)}
              placeholder="Voucher description (e.g. Owner capital injected) *"
              className="sm:col-span-2"
            />
            <AppSelect
              value={vSource}
              onValueChange={setVSource}
              options={[
                { value: 'MANUAL', label: 'MANUAL' },
                { value: 'OWNER_CAPITAL', label: 'OWNER_CAPITAL' },
                { value: 'EXPENSE', label: 'EXPENSE' },
              ]}
            />
          </div>

          {vLines.map((line, idx) => (
            <div key={idx} className="grid items-center gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <AppSelect
                  value={line.accountCode}
                  onValueChange={(val) =>
                    setVLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, accountCode: val } : l)),
                    )
                  }
                  options={accounts.map((a) => ({
                    value: a.code,
                    label: `${a.code} — ${a.name}`,
                  }))}
                />
              </div>
              <Input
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
                className="sm:col-span-2"
              />
              <Input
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
                className="sm:col-span-2"
              />
              <Input
                value={line.memo}
                onChange={(e) =>
                  setVLines((prev) =>
                    prev.map((l, i) => (i === idx ? { ...l, memo: e.target.value } : l)),
                  )
                }
                placeholder="Memo"
                className="sm:col-span-2"
              />
              <div className="flex items-center justify-end sm:col-span-1">
                {vLines.length > 2 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setVLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setVLines((prev) => [
                  ...prev,
                  { accountCode: '1000', debitBdt: '', creditBdt: '', memo: '' },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add Line
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setVoucherDrawerOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={submitting}>
                Post Balanced Voucher
              </Button>
            </div>
          </div>
        </form>
      </SlideOver>

      {/* SlideOver 2: Capitalize Fixed Asset */}
      <SlideOver
        open={assetDrawerOpen}
        onClose={() => setAssetDrawerOpen(false)}
        title="Capitalize New Fixed Asset"
        subtitle="Posts Dr 1500 Fixed Assets / Cr Funding Account and schedules straight-line depreciation."
        width="md"
      >
        <form onSubmit={handleCreateAsset} className="space-y-4 text-sm">
          <Input
            required
            value={assetName}
            onChange={(e) => setAssetName(e.target.value)}
            placeholder="Asset Name (e.g. CO2 Laser Machine, Delivery Van) *"
          />
          <div className="grid grid-cols-2 gap-3">
            <AppSelect
              value={assetCat}
              onValueChange={setAssetCat}
              options={[
                { value: 'MACHINERY', label: 'MACHINERY' },
                { value: 'EQUIPMENT', label: 'EQUIPMENT' },
                { value: 'FURNITURE', label: 'FURNITURE' },
                { value: 'VEHICLE', label: 'VEHICLE' },
                { value: 'IT_HARDWARE', label: 'IT_HARDWARE' },
                { value: 'LEASEHOLD', label: 'LEASEHOLD' },
              ]}
            />
            <Input
              type="date"
              required
              value={assetDate}
              onChange={(e) => setAssetDate(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Cost (৳)</Label>
              <Input
                type="number"
                min={1}
                value={assetCost}
                onChange={(e) => setAssetCost(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Salvage (৳)</Label>
              <Input
                type="number"
                min={0}
                value={assetSalvage}
                onChange={(e) => setAssetSalvage(Number(e.target.value))}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Life (Mos)</Label>
              <Input
                type="number"
                min={1}
                value={assetLife}
                onChange={(e) => setAssetLife(Number(e.target.value))}
              />
            </div>
          </div>
          <AppSelect
            value={assetPayAcct}
            onValueChange={setAssetPayAcct}
            options={[
              { value: '1010', label: 'Funded via 1010 Bank' },
              { value: '1000', label: 'Funded via 1000 Cash' },
              { value: '2000', label: 'Funded via 2000 Supplier Payable' },
              { value: '3000', label: 'Funded via 3000 Owner Capital' },
            ]}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssetDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Register Fixed Asset (Dr 1500)
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
