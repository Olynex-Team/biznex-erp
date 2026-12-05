'use client';

import React, { useEffect, useState } from 'react';
import {
  Ban,
  BookOpen,
  Building,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Trash2,
  Unlock,
  Wallet,
  Wrench,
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
  Modal,
  PageHeader,
  SlideOver,
  Switch,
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
    isDisposed?: boolean;
  }>;
}

interface AssetMaintenanceRow {
  id: string;
  maintenanceDate: string;
  description: string;
  costPoisha: string;
  vendorName?: string | null;
  paymentAccountCode: string;
}

interface FiscalPeriodRow {
  id: string;
  periodMonth: string;
  status: 'OPEN' | 'CLOSED';
  closedAt?: string | null;
  note?: string | null;
  closedBy?: { id: string; fullName: string } | null;
}

interface MushakLineRow {
  sl: number;
  description: string;
  hsCode: string;
  unit: string;
  quantity: number;
  unitPriceExclVatPoisha: string;
  taxableValuePoisha: string;
  sdRatePct: number;
  sdAmountPoisha: string;
  vatRatePct: number;
  vatAmountPoisha: string;
  totalInclVatPoisha: string;
}

interface VatChallanRow {
  id: string;
  challanNumber: string;
  periodMonth: string;
  issuedAt: string;
  sellerName: string;
  sellerBin: string;
  sellerAddress: string;
  buyerName: string;
  buyerPhone?: string | null;
  buyerBin?: string | null;
  buyerAddress?: string | null;
  vehicleNumber?: string | null;
  vatMode: string;
  vatRatePct: number;
  taxableValuePoisha: string;
  sdAmountPoisha: string;
  vatAmountPoisha: string;
  grossTotalPoisha: string;
  itemsJson: MushakLineRow[];
  status: string;
  note?: string | null;
}

interface VatTreasuryRow {
  id: string;
  periodMonth: string;
  challanCode: string;
  paymentDate: string;
  amountPoisha: string;
  paymentAccountCode: string;
  note?: string | null;
}

interface VatSummaryData {
  periodMonth: string;
  taxProfile: {
    businessName: string;
    address: string;
    vatEnabled: boolean;
    binNumber: string;
    tinNumber: string;
    defaultVatRatePct: number;
    vatPricingMode: string;
    mushakSeriesPrefix: string;
  };
  summary: {
    issuedChallansCount: number;
    voidedChallansCount: number;
    totalTaxableValuePoisha: string;
    totalSdPoisha: string;
    totalOutputVatPoisha: string;
    totalGrossPoisha: string;
    totalTreasuryPaidPoisha: string;
    netPeriodVatPayablePoisha: string;
    glVatPayableBalancePoisha: string;
  };
  challans: VatChallanRow[];
  treasuryPayments: VatTreasuryRow[];
}

interface OrderQuickRow {
  id: string;
  orderNumber: string;
  customerName: string;
  totalPoisha: string;
  status: string;
  mushakNumber?: string | null;
}

function getCurrentMonth(): string {
  return new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export function AccountingClient({ businessId }: { businessId: string }) {
  const [tab, setTab] = useState<'PNL' | 'BS' | 'CF' | 'BOOKS' | 'VOUCHERS' | 'ASSETS' | 'VAT'>('PNL');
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
  const [periods, setPeriods] = useState<FiscalPeriodRow[]>([]);
  const [periodMonthInput, setPeriodMonthInput] = useState(getCurrentMonth());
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

  // P1 Fixed Asset Maintenance, Disposal & 1030 CAPEX Sinking Fund Transfer
  const [maintAsset, setMaintAsset] = useState<FixedAssetsData['items'][number] | null>(null);
  const [maintLogs, setMaintLogs] = useState<AssetMaintenanceRow[]>([]);
  const [maintDesc, setMaintDesc] = useState('');
  const [maintCostBdt, setMaintCostBdt] = useState('');
  const [maintVendor, setMaintVendor] = useState('');
  const [maintPayAcct, setMaintPayAcct] = useState('1000');

  const [disposeAsset, setDisposeAsset] = useState<FixedAssetsData['items'][number] | null>(null);
  const [disposeProceedsBdt, setDisposeProceedsBdt] = useState('0');
  const [disposeAcct, setDisposeAcct] = useState('1010');
  const [disposeNote, setDisposeNote] = useState('');

  const [capexMonth, setCapexMonth] = useState(getCurrentMonth());
  const [transferTo1030, setTransferTo1030] = useState(true);
  const [capexSourceAcct, setCapexSourceAcct] = useState('1010');

  // P4 Bangladesh VAT & NBR Mushak-6.3 state
  const [vatMonth, setVatMonth] = useState(getCurrentMonth());
  const [vatData, setVatData] = useState<VatSummaryData | null>(null);
  const [recentOrders, setRecentOrders] = useState<OrderQuickRow[]>([]);
  const [mushakModalOpen, setMushakModalOpen] = useState(false);
  const [mushakMode, setMushakMode] = useState<'ORDER' | 'MANUAL'>('ORDER');
  const [mushakOrderId, setMushakOrderId] = useState('');
  const [mushakBuyerName, setMushakBuyerName] = useState('');
  const [mushakBuyerBin, setMushakBuyerBin] = useState('');
  const [mushakBuyerAddr, setMushakBuyerAddr] = useState('');
  const [mushakVehicle, setMushakVehicle] = useState('');
  const [mushakVatMode, setMushakVatMode] = useState<'INCLUSIVE' | 'EXCLUSIVE'>('EXCLUSIVE');
  const [mushakItemDesc, setMushakItemDesc] = useState('');
  const [mushakItemQty, setMushakItemQty] = useState('1');
  const [mushakItemAmtBdt, setMushakItemAmtBdt] = useState('');
  const [mushakVatRate, setMushakVatRate] = useState('15');
  const [mushakSettleAcct, setMushakSettleAcct] = useState('1110');
  const [mushakRevAcct, setMushakRevAcct] = useState('4020');
  const [printChallan, setPrintChallan] = useState<VatChallanRow | null>(null);

  const [treasuryModalOpen, setTreasuryModalOpen] = useState(false);
  const [treasuryChallanCode, setTreasuryChallanCode] = useState('');
  const [treasuryAmountBdt, setTreasuryAmountBdt] = useState('');
  const [treasuryPayAcct, setTreasuryPayAcct] = useState('1010');
  const [treasuryNote, setTreasuryNote] = useState('');

  async function loadVat(targetMonth = vatMonth) {
    try {
      const [summaryRes, ordersRes] = await Promise.all([
        apiRequest<VatSummaryData>(
          `/businesses/${businessId}/tax/summary?periodMonth=${targetMonth}`,
        ),
        apiRequest<{ items?: OrderQuickRow[] }>(
          `/businesses/${businessId}/orders?limit=30`,
        ).catch(() => ({ items: [] })),
      ]);
      setVatData(summaryRes);
      setRecentOrders(ordersRes.items || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load VAT & Mushak-6.3 data');
    }
  }

  useEffect(() => {
    if (tab === 'VAT') {
      void loadVat(vatMonth);
    }
  }, [businessId, tab, vatMonth]);

  async function handleIssueMushak(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      let created: VatChallanRow;
      if (mushakMode === 'ORDER') {
        if (!mushakOrderId) {
          toast.error('Select an order first');
          setSubmitting(false);
          return;
        }
        created = await apiRequest<VatChallanRow>(
          `/businesses/${businessId}/tax/mushak-6-3/from-order/${mushakOrderId}`,
          {
            method: 'POST',
            body: {
              buyerBin: mushakBuyerBin || undefined,
              buyerAddress: mushakBuyerAddr || undefined,
              vehicleNumber: mushakVehicle || undefined,
              vatRatePct: Number(mushakVatRate || 15),
              vatMode: mushakVatMode,
            },
          },
        );
      } else {
        created = await apiRequest<VatChallanRow>(
          `/businesses/${businessId}/tax/mushak-6-3/manual`,
          {
            method: 'POST',
            body: {
              buyerName: mushakBuyerName,
              buyerBin: mushakBuyerBin || undefined,
              buyerAddress: mushakBuyerAddr || undefined,
              vehicleNumber: mushakVehicle || undefined,
              vatMode: mushakVatMode,
              settlementAccountCode: mushakSettleAcct,
              revenueAccountCode: mushakRevAcct,
              items: [
                {
                  description: mushakItemDesc,
                  quantity: Number(mushakItemQty || 1),
                  lineAmountBdt: Number(mushakItemAmtBdt || 0),
                  vatRatePct: Number(mushakVatRate || 15),
                },
              ],
            },
          },
        );
      }
      toast.success(`Issued NBR Mushak-6.3 Tax Invoice ${created.challanNumber}`);
      setMushakModalOpen(false);
      setMushakBuyerName('');
      setMushakBuyerBin('');
      setMushakBuyerAddr('');
      setMushakVehicle('');
      setMushakItemDesc('');
      setMushakItemAmtBdt('');
      setPrintChallan(created);
      await Promise.all([loadVat(vatMonth), loadAll()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to issue Mushak-6.3');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidChallan(challan: VatChallanRow) {
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/tax/mushak-6-3/${challan.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided from Accounting VAT Register' },
      });
      toast.success(`Voided ${challan.challanNumber} & reversed linked GL entry`);
      await Promise.all([loadVat(vatMonth), loadAll()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Void failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordTreasury(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest(`/businesses/${businessId}/tax/treasury-payment`, {
        method: 'POST',
        body: {
          periodMonth: vatMonth,
          challanCode: treasuryChallanCode,
          amountBdt: Number(treasuryAmountBdt),
          paymentAccountCode: treasuryPayAcct,
          note: treasuryNote || undefined,
        },
      });
      toast.success('NBR Treasury VAT deposit recorded (Dr 2300 / Cr Bank)');
      setTreasuryModalOpen(false);
      setTreasuryChallanCode('');
      setTreasuryAmountBdt('');
      setTreasuryNote('');
      await Promise.all([loadVat(vatMonth), loadAll()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Treasury deposit failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function loadAll() {
    const qs = new URLSearchParams();
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    const q = qs.toString() ? `?${qs.toString()}` : '';
    const asOfQ = toDate ? `?asOf=${toDate}` : '';

    try {
      const [p, b, c, accts, rcs, jrn, ast, per] = await Promise.all([
        apiRequest<PnlData>(`/businesses/${businessId}/ledger/statements/pnl${q}`),
        apiRequest<BalanceSheetData>(`/businesses/${businessId}/ledger/statements/balance-sheet${asOfQ}`),
        apiRequest<CashFlowData>(`/businesses/${businessId}/ledger/statements/cash-flow${q}`),
        apiRequest<AccountRow[]>(`/businesses/${businessId}/ledger/accounts`),
        apiRequest<ReconciliationRow[]>(`/businesses/${businessId}/ledger/reconciliations`),
        apiRequest<{ items: JournalRow[] }>(`/businesses/${businessId}/ledger/entries?limit=40`),
        apiRequest<FixedAssetsData>(`/businesses/${businessId}/assets`),
        apiRequest<FiscalPeriodRow[]>(`/businesses/${businessId}/ledger/periods`).catch(
          () => [] as FiscalPeriodRow[],
        ),
      ]);
      setPnl(p);
      setBs(b);
      setCf(c);
      setAccounts(accts);
      setRecons(rcs);
      setJournals(jrn.items);
      setAssets(ast);
      setPeriods(per);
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

  async function handleToggleFiscalPeriod(
    periodMonth: string,
    action: 'close' | 'reopen',
  ) {
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/ledger/periods/${encodeURIComponent(periodMonth)}/${action}`,
        { method: 'POST', body: {} },
      );
      toast.success(
        action === 'close'
          ? `Fiscal period ${periodMonth} locked — backdated postings are now blocked.`
          : `Fiscal period ${periodMonth} reopened for accounting adjustments.`,
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Period update failed');
    } finally {
      setSubmitting(false);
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

  async function openMaintenanceModal(asset: FixedAssetsData['items'][number]) {
    setMaintAsset(asset);
    try {
      const logs = await apiRequest<AssetMaintenanceRow[]>(
        `/businesses/${businessId}/assets/${asset.id}/maintenance`,
      );
      setMaintLogs(logs);
    } catch {
      setMaintLogs([]);
    }
  }

  async function handleLogMaintenance(e: React.FormEvent) {
    e.preventDefault();
    if (!maintAsset) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/assets/${maintAsset.id}/maintenance`,
        {
          method: 'POST',
          body: {
            description: maintDesc,
            costBdt: Number(maintCostBdt),
            vendorName: maintVendor || undefined,
            paymentAccountCode: maintPayAcct,
          },
        },
      );
      toast.success('Maintenance logged & posted to GL (Dr 6500 Repairs)');
      setMaintDesc('');
      setMaintCostBdt('');
      setMaintVendor('');
      await openMaintenanceModal(maintAsset);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Maintenance log failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDisposeAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!disposeAsset) return;
    setSubmitting(true);
    try {
      await apiRequest(
        `/businesses/${businessId}/assets/${disposeAsset.id}/dispose`,
        {
          method: 'POST',
          body: {
            proceedsBdt: Number(disposeProceedsBdt || 0),
            paymentAccountCode: disposeAcct,
            note: disposeNote || undefined,
          },
        },
      );
      toast.success('Fixed asset disposed & gain/loss posted to GL (4040 / 6900)');
      setDisposeAsset(null);
      setDisposeProceedsBdt('0');
      setDisposeNote('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Asset disposal failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAllocateCapexReserve() {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ allocatedPoisha: string }>(
        `/businesses/${businessId}/assets/recovery/allocate`,
        {
          method: 'POST',
          body: {
            periodMonth: capexMonth,
            transferCashToReserve: transferTo1030,
            sourceAccountCode: capexSourceAcct,
          },
        },
      );
      toast.success(
        `Allocated ${formatBdt(res.allocatedPoisha)} CAPEX payback for ${capexMonth}${
          transferTo1030 ? ' & transferred cash to 1030 Sinking Fund' : ''
        }`,
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CAPEX reserve allocation failed');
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
            setTab(v as 'PNL' | 'BS' | 'CF' | 'BOOKS' | 'VOUCHERS' | 'ASSETS' | 'VAT')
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
            <TabsTrigger value="VAT">VAT &amp; Mushak-6.3</TabsTrigger>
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

            {/* Fiscal Period Lock (Month-End Close) */}
            <div className="rounded-xl border border-border bg-card p-4 text-sm shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-foreground">
                    Fiscal Period Lock (Month-End Books Close)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Closing a month prevents any backdated invoices, expenses, payroll, or journal entries into that period.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    type="month"
                    value={periodMonthInput}
                    onChange={(e) => setPeriodMonthInput(e.target.value)}
                    className="h-9 w-40 font-mono"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submitting || !periodMonthInput}
                    onClick={() => handleToggleFiscalPeriod(periodMonthInput, 'close')}
                  >
                    <Lock className="h-3.5 w-3.5" /> Close Period
                  </Button>
                </div>
              </div>
              {periods.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {periods.map((fp) => (
                    <div
                      key={fp.id}
                      className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-1.5"
                    >
                      <span className="font-mono font-bold text-foreground">
                        {fp.periodMonth}
                      </span>
                      <Badge variant={fp.status === 'CLOSED' ? 'warning' : 'success'}>
                        {fp.status}
                      </Badge>
                      {fp.status === 'CLOSED' ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={submitting}
                          onClick={() => handleToggleFiscalPeriod(fp.periodMonth, 'reopen')}
                        >
                          <Unlock className="h-3.5 w-3.5" /> Reopen
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={submitting}
                          onClick={() => handleToggleFiscalPeriod(fp.periodMonth, 'close')}
                        >
                          <Lock className="h-3.5 w-3.5" /> Close
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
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

              {/* CAPEX Recovery Reserve & Optional 1030 Sinking Fund Transfer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-card p-4 text-sm shadow-xs dark:border-teal-900">
                <div>
                  <p className="font-bold text-foreground">
                    Monthly CAPEX Recovery &amp; 1030 Sinking Fund Transfer
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Lock monthly payback percentage and optionally ring-fence cash via Dr 1030 CAPEX Sinking Fund / Cr Operating Account.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Input
                    type="month"
                    value={capexMonth}
                    onChange={(e) => setCapexMonth(e.target.value)}
                    className="h-9 w-36 font-mono"
                  />
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={transferTo1030}
                      onCheckedChange={setTransferTo1030}
                    />
                    <span className="text-xs font-semibold text-foreground">
                      Transfer to 1030 Cash Reserve
                    </span>
                  </div>
                  {transferTo1030 && (
                    <AppSelect
                      value={capexSourceAcct}
                      onValueChange={setCapexSourceAcct}
                      triggerClassName="w-36"
                      options={[
                        { value: '1010', label: 'From 1010 Bank' },
                        { value: '1000', label: 'From 1000 Cash' },
                        { value: '1020', label: 'From 1020 MFS' },
                      ]}
                    />
                  )}
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    disabled={submitting}
                    onClick={() => void handleAllocateCapexReserve()}
                  >
                    <Wallet className="h-4 w-4" /> Lock CAPEX Reserve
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
                        <th className="py-2.5 pr-3 text-right">Net Book Value</th>
                        <th className="py-2.5 text-right">Actions</th>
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
                          <td className="py-3 pr-3 text-right font-mono font-bold text-foreground">{formatBdt(a.netBookValuePoisha)}</td>
                          <td className="py-3 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => void openMaintenanceModal(a)}
                              >
                                <Wrench className="h-3.5 w-3.5" /> Maint.
                              </Button>
                              {!a.isDisposed && (
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="xs"
                                  onClick={() => {
                                    setDisposeAsset(a);
                                    setDisposeProceedsBdt('0');
                                    setDisposeNote('');
                                  }}
                                >
                                  <Ban className="h-3.5 w-3.5" /> Dispose
                                </Button>
                              )}
                            </div>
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

        {/* TAB 7: BANGLADESH VAT & NBR MUSHAK-6.3 */}
        {tab === 'VAT' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <p className="text-base font-bold text-foreground">
                    NBR Bangladesh VAT &amp; Mushak-6.3 Register
                  </p>
                  <p className="text-xs text-muted-foreground">
                    BIN: <span className="font-mono font-semibold text-foreground">{vatData?.taxProfile.binNumber || 'Not set (configure in Business Settings)'}</span>{' '}
                    · Auto-VAT:{' '}
                    <Badge variant={vatData?.taxProfile.vatEnabled ? 'success' : 'secondary'}>
                      {vatData?.taxProfile.vatEnabled ? `ON (${vatData.taxProfile.defaultVatRatePct}%)` : 'OPT-IN / MANUAL'}
                    </Badge>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="month"
                  value={vatMonth}
                  onChange={(e) => setVatMonth(e.target.value)}
                  className="h-9 w-40 font-mono"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTreasuryModalOpen(true)}
                >
                  <Wallet className="h-4 w-4" />
                  <span>Record Treasury Deposit</span>
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => setMushakModalOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                  <span>Issue Mushak-6.3</span>
                </Button>
              </div>
            </div>

            {vatData && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Output VAT ({vatData.periodMonth})
                    </p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-amber-700 dark:text-amber-400">
                      {formatBdt(vatData.summary.totalOutputVatPoisha)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {vatData.summary.issuedChallansCount} Mushak-6.3 · Taxable {formatBdt(vatData.summary.totalTaxableValuePoisha)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Treasury Remitted ({vatData.periodMonth})
                    </p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-teal-700 dark:text-teal-400">
                      {formatBdt(vatData.summary.totalTreasuryPaidPoisha)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {vatData.treasuryPayments.length} NBR e-Challan deposit(s)
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Net Period VAT Liability
                    </p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-foreground">
                      {formatBdt(vatData.summary.netPeriodVatPayablePoisha)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Mushak-9.1 closing payable for {vatData.periodMonth}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
                    <p className="text-xs font-semibold uppercase text-muted-foreground">
                      Live GL 2300 VAT Payable
                    </p>
                    <p className="mt-1 font-mono text-xl font-extrabold text-indigo-700 dark:text-indigo-400">
                      {formatBdt(vatData.summary.glVatPayableBalancePoisha)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Cumulative Balance Sheet liability (Account 2300)
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                  <h3 className="mb-3 text-base font-bold text-foreground">
                    Issued NBR Mushak-6.3 Tax Invoices ({vatData.challans.length})
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                        <tr>
                          <th className="py-2 pr-3">Mushak-6.3 No</th>
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Buyer / BIN</th>
                          <th className="py-2 pr-3 text-right">Taxable Value</th>
                          <th className="py-2 pr-3 text-right">VAT</th>
                          <th className="py-2 pr-3 text-right">Gross Total</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {vatData.challans.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="py-6 text-center text-muted-foreground">
                              No Mushak-6.3 tax invoices issued for {vatData.periodMonth}.
                            </td>
                          </tr>
                        ) : (
                          vatData.challans.map((c) => (
                            <tr key={c.id} className="hover:bg-muted/40">
                              <td className="py-2.5 pr-3 font-mono font-bold text-foreground">
                                {c.challanNumber}
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-xs text-muted-foreground">
                                {new Date(c.issuedAt).toLocaleDateString()}
                              </td>
                              <td className="py-2.5 pr-3">
                                <p className="font-semibold text-foreground">{c.buyerName}</p>
                                {c.buyerBin && (
                                  <p className="font-mono text-xs text-muted-foreground">
                                    BIN: {c.buyerBin}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono">
                                {formatBdt(c.taxableValuePoisha)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono font-semibold text-amber-700 dark:text-amber-400">
                                {formatBdt(c.vatAmountPoisha)} ({c.vatRatePct}%)
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono font-bold">
                                {formatBdt(c.grossTotalPoisha)}
                              </td>
                              <td className="py-2.5 pr-3">
                                <Badge variant={c.status === 'ISSUED' ? 'success' : 'destructive'}>
                                  {c.status}
                                </Badge>
                              </td>
                              <td className="py-2.5 text-right">
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    onClick={() => setPrintChallan(c)}
                                  >
                                    <Printer className="h-3.5 w-3.5" /> মূসক-৬.৩
                                  </Button>
                                  {c.status === 'ISSUED' && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="xs"
                                      disabled={submitting}
                                      onClick={() => handleVoidChallan(c)}
                                      className="text-rose-600 hover:bg-rose-50"
                                    >
                                      Void
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {vatData.treasuryPayments.length > 0 && (
                  <div className="rounded-xl border border-border bg-card p-5 shadow-xs">
                    <h3 className="mb-3 text-base font-bold text-foreground">
                      NBR Treasury VAT Deposits ({vatData.treasuryPayments.length})
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                          <tr>
                            <th className="py-2 pr-3">Date</th>
                            <th className="py-2 pr-3">e-Challan / Treasury Ref</th>
                            <th className="py-2 pr-3">Paid From</th>
                            <th className="py-2 pr-3 text-right">Amount</th>
                            <th className="py-2">Note</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                          {vatData.treasuryPayments.map((tp) => (
                            <tr key={tp.id}>
                              <td className="py-2 pr-3 font-mono text-xs">
                                {new Date(tp.paymentDate).toLocaleDateString()}
                              </td>
                              <td className="py-2 pr-3 font-mono font-bold">{tp.challanCode}</td>
                              <td className="py-2 pr-3 font-mono">{tp.paymentAccountCode}</td>
                              <td className="py-2 pr-3 text-right font-mono font-bold text-teal-700 dark:text-teal-400">
                                {formatBdt(tp.amountPoisha)}
                              </td>
                              <td className="py-2 text-muted-foreground">{tp.note || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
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

      {/* Modal 1: Fixed Asset Maintenance Log */}
      <Modal
        open={Boolean(maintAsset)}
        onClose={() => setMaintAsset(null)}
        title={maintAsset ? `Machine Maintenance — ${maintAsset.name}` : ''}
        subtitle="Logs service/spare-parts history and posts Dr 6500 Repairs & Maintenance / Cr Cash/Bank."
        size="md"
      >
        <div className="space-y-4 text-sm">
          <form onSubmit={handleLogMaintenance} className="space-y-3 rounded-lg border border-border bg-muted/40 p-3.5">
            <Input
              required
              placeholder="Maintenance description (e.g. Laser lens & nozzle replacement) *"
              value={maintDesc}
              onChange={(e) => setMaintDesc(e.target.value)}
            />
            <div className="grid grid-cols-3 gap-2">
              <Input
                type="number"
                step="0.01"
                min={0}
                required
                placeholder="Cost (৳)"
                value={maintCostBdt}
                onChange={(e) => setMaintCostBdt(e.target.value)}
                className="font-mono"
              />
              <Input
                placeholder="Technician / Vendor"
                value={maintVendor}
                onChange={(e) => setMaintVendor(e.target.value)}
              />
              <AppSelect
                value={maintPayAcct}
                onValueChange={setMaintPayAcct}
                options={[
                  { value: '1000', label: '1000 Cash' },
                  { value: '1010', label: '1010 Bank' },
                  { value: '1020', label: '1020 MFS' },
                ]}
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" variant="brand" size="sm" disabled={submitting}>
                Record Maintenance (Dr 6500)
              </Button>
            </div>
          </form>

          <div className="space-y-2">
            <p className="font-bold text-foreground">Maintenance History ({maintLogs.length})</p>
            {maintLogs.length === 0 ? (
              <p className="text-xs text-muted-foreground">No maintenance records logged yet.</p>
            ) : (
              maintLogs.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                  <div>
                    <p className="font-semibold text-foreground">{m.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(m.maintenanceDate).toLocaleDateString()}
                      {m.vendorName ? ` · ${m.vendorName}` : ''} · Paid via {m.paymentAccountCode}
                    </p>
                  </div>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    {formatBdt(m.costPoisha)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Modal 2: Fixed Asset Disposal / Retirement */}
      <Modal
        open={Boolean(disposeAsset)}
        onClose={() => setDisposeAsset(null)}
        title={disposeAsset ? `Dispose / Retire Asset — ${disposeAsset.name}` : ''}
        subtitle={
          disposeAsset
            ? `Net Book Value: ${formatBdt(disposeAsset.netBookValuePoisha)} · Auto-posts Gain (4040) or Loss (6900) and clears 1500/1510.`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleDisposeAsset} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">Sale / Salvage Proceeds (৳, 0 for write-off)</Label>
            <Input
              type="number"
              step="0.01"
              min={0}
              required
              value={disposeProceedsBdt}
              onChange={(e) => setDisposeProceedsBdt(e.target.value)}
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1 block">Proceeds Deposit Account</Label>
            <AppSelect
              value={disposeAcct}
              onValueChange={setDisposeAcct}
              options={[
                { value: '1010', label: '1010 — Bank Account' },
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1020', label: '1020 — MFS Clearing' },
              ]}
            />
          </div>
          <Input
            placeholder="Disposal / write-off note..."
            value={disposeNote}
            onChange={(e) => setDisposeNote(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDisposeAsset(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={submitting}>
              Confirm Disposal
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 3: Issue NBR Mushak-6.3 Tax Invoice */}
      <Modal
        open={mushakModalOpen}
        onClose={() => setMushakModalOpen(false)}
        title="Issue NBR Mushak-6.3 Tax Invoice (মূসক-৬.৩)"
        subtitle="Sequential Bangladesh VAT Tax Challan with automatic GL 2300 VAT Payable posting."
        size="lg"
      >
        <form onSubmit={handleIssueMushak} className="space-y-4 text-sm">
          <Tabs
            value={mushakMode}
            onValueChange={(v) => setMushakMode(v as 'ORDER' | 'MANUAL')}
          >
            <TabsList>
              <TabsTrigger value="ORDER">From Existing Order</TabsTrigger>
              <TabsTrigger value="MANUAL">Manual B2B / Laser Client</TabsTrigger>
            </TabsList>
          </Tabs>

          {mushakMode === 'ORDER' ? (
            <div className="space-y-3">
              <div>
                <Label className="mb-1 block">Select Order *</Label>
                <AppSelect
                  value={mushakOrderId}
                  onValueChange={setMushakOrderId}
                  placeholder="Choose an order..."
                  options={recentOrders.map((o) => ({
                    value: o.id,
                    label: `${o.orderNumber} — ${o.customerName} (${formatBdt(o.totalPoisha)})${o.mushakNumber ? ` [${o.mushakNumber}]` : ''}`,
                  }))}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="mb-1 block">Buyer / Company Name *</Label>
                  <Input
                    required
                    value={mushakBuyerName}
                    onChange={(e) => setMushakBuyerName(e.target.value)}
                    placeholder="e.g. Bengal Steel Ltd."
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Line Item Description *</Label>
                  <Input
                    required
                    value={mushakItemDesc}
                    onChange={(e) => setMushakItemDesc(e.target.value)}
                    placeholder="e.g. MS Sheet 1.2mm Laser Cutting Job"
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <Label className="mb-1 block">Qty *</Label>
                  <Input
                    type="number"
                    min={1}
                    required
                    value={mushakItemQty}
                    onChange={(e) => setMushakItemQty(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Line Total (৳) *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min={0.01}
                    required
                    value={mushakItemAmtBdt}
                    onChange={(e) => setMushakItemAmtBdt(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Settlement Account</Label>
                  <AppSelect
                    value={mushakSettleAcct}
                    onValueChange={setMushakSettleAcct}
                    options={[
                      { value: '1110', label: '1110 Receivable' },
                      { value: '1010', label: '1010 Bank' },
                      { value: '1000', label: '1000 Cash' },
                      { value: '1020', label: '1020 MFS' },
                    ]}
                  />
                </div>
                <div>
                  <Label className="mb-1 block">Revenue Account</Label>
                  <AppSelect
                    value={mushakRevAcct}
                    onValueChange={setMushakRevAcct}
                    options={[
                      { value: '4020', label: '4020 B2B Sales' },
                      { value: '4050', label: '4050 Laser Cutting' },
                      { value: '4015', label: '4015 Sheet Sales' },
                      { value: '4010', label: '4010 Showroom' },
                    ]}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label className="mb-1 block">VAT Rate (%)</Label>
              <Input
                type="number"
                step="0.5"
                min={0}
                max={100}
                value={mushakVatRate}
                onChange={(e) => setMushakVatRate(e.target.value)}
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1 block">VAT Mode</Label>
              <AppSelect
                value={mushakVatMode}
                onValueChange={(v) => setMushakVatMode(v as 'INCLUSIVE' | 'EXCLUSIVE')}
                options={[
                  { value: 'EXCLUSIVE', label: 'Exclusive (+VAT)' },
                  { value: 'INCLUSIVE', label: 'Inclusive (MRP)' },
                ]}
              />
            </div>
            <div>
              <Label className="mb-1 block">Buyer BIN (Optional)</Label>
              <Input
                value={mushakBuyerBin}
                onChange={(e) => setMushakBuyerBin(e.target.value)}
                placeholder="002345678-0201"
                className="font-mono"
              />
            </div>
            <div>
              <Label className="mb-1 block">Vehicle / Transport No</Label>
              <Input
                value={mushakVehicle}
                onChange={(e) => setMushakVehicle(e.target.value)}
                placeholder="Dhaka Metro Ta-11-..."
              />
            </div>
          </div>

          <div>
            <Label className="mb-1 block">Buyer Delivery Address</Label>
            <Input
              value={mushakBuyerAddr}
              onChange={(e) => setMushakBuyerAddr(e.target.value)}
              placeholder="Factory / office address"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMushakModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Issuing...' : 'Issue Mushak-6.3 & Post GL'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 4: Record NBR Treasury VAT Deposit */}
      <Modal
        open={treasuryModalOpen}
        onClose={() => setTreasuryModalOpen(false)}
        title="Record NBR Treasury VAT Deposit"
        subtitle={`Posts Dr 2300 VAT & Tax Payable / Cr Bank or Cash for ${vatMonth}.`}
        size="sm"
      >
        <form onSubmit={handleRecordTreasury} className="space-y-3 text-sm">
          <div>
            <Label className="mb-1 block">NBR e-Challan / Sonali Bank Ref *</Label>
            <Input
              required
              value={treasuryChallanCode}
              onChange={(e) => setTreasuryChallanCode(e.target.value)}
              placeholder="e.g. ECH-2026-8849201"
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1 block">Deposit Amount (৳) *</Label>
            <Input
              type="number"
              step="0.01"
              min={0.01}
              required
              value={treasuryAmountBdt}
              onChange={(e) => setTreasuryAmountBdt(e.target.value)}
              className="font-mono"
            />
          </div>
          <div>
            <Label className="mb-1 block">Paid From Account</Label>
            <AppSelect
              value={treasuryPayAcct}
              onValueChange={setTreasuryPayAcct}
              options={[
                { value: '1010', label: '1010 — Bank Account' },
                { value: '1000', label: '1000 — Cash in Hand' },
                { value: '1020', label: '1020 — MFS Clearing' },
              ]}
            />
          </div>
          <div>
            <Label className="mb-1 block">Note</Label>
            <Input
              value={treasuryNote}
              onChange={(e) => setTreasuryNote(e.target.value)}
              placeholder="Monthly Mushak-9.1 treasury remittance"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setTreasuryModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              Post Treasury Deposit
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 5: Printable Official NBR Form Mushak-6.3 (মূসক-৬.৩) */}
      <Modal
        open={Boolean(printChallan)}
        onClose={() => setPrintChallan(null)}
        title={printChallan ? `Tax Invoice — NBR Form Mushak-6.3 (${printChallan.challanNumber})` : ''}
        subtitle="Government of the People's Republic of Bangladesh · National Board of Revenue"
        size="xl"
      >
        {printChallan && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-border p-4">
              <div className="flex items-start justify-between border-b border-border pb-3">
                <div>
                  <p className="text-sm font-extrabold text-foreground">
                    কর চালানপত্র / TAX INVOICE (মূসক-৬.৩ / MUSHAK-6.3)
                  </p>
                  <p className="text-muted-foreground">
                    [বিধি ৪০ এর উপ-বিধি (১) এর দফা (গ) ও দফা (চ) দ্রষ্টব্য]
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-foreground">Challan No: {printChallan.challanNumber}</p>
                  <p className="text-muted-foreground">
                    Issued: {new Date(printChallan.issuedAt).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-md bg-muted/40 p-2.5">
                  <p className="font-bold text-foreground">নিবন্ধিত ব্যক্তির তথ্য (Seller)</p>
                  <p className="font-semibold">{printChallan.sellerName}</p>
                  <p className="font-mono">BIN: {printChallan.sellerBin || '—'}</p>
                  <p className="text-muted-foreground">{printChallan.sellerAddress || '—'}</p>
                </div>
                <div className="rounded-md bg-muted/40 p-2.5">
                  <p className="font-bold text-foreground">ক্রেতার তথ্য (Buyer)</p>
                  <p className="font-semibold">{printChallan.buyerName}</p>
                  <p className="font-mono">BIN: {printChallan.buyerBin || '—'}</p>
                  <p className="text-muted-foreground">
                    {printChallan.buyerAddress || '—'}
                    {printChallan.vehicleNumber ? ` · Vehicle: ${printChallan.vehicleNumber}` : ''}
                  </p>
                </div>
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full border-collapse border border-border text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="border border-border p-1.5">SL</th>
                      <th className="border border-border p-1.5">Description of Goods / Service</th>
                      <th className="border border-border p-1.5">Unit</th>
                      <th className="border border-border p-1.5 text-right">Qty</th>
                      <th className="border border-border p-1.5 text-right">Unit Price (Excl. VAT)</th>
                      <th className="border border-border p-1.5 text-right">Taxable Value</th>
                      <th className="border border-border p-1.5 text-right">VAT %</th>
                      <th className="border border-border p-1.5 text-right">VAT Amount</th>
                      <th className="border border-border p-1.5 text-right">Total Incl. VAT</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {(Array.isArray(printChallan.itemsJson) ? printChallan.itemsJson : []).map((row) => (
                      <tr key={row.sl}>
                        <td className="border border-border p-1.5">{row.sl}</td>
                        <td className="border border-border p-1.5 font-sans font-medium">
                          {row.description}
                          {row.hsCode ? ` [HS: ${row.hsCode}]` : ''}
                        </td>
                        <td className="border border-border p-1.5">{row.unit}</td>
                        <td className="border border-border p-1.5 text-right">{row.quantity}</td>
                        <td className="border border-border p-1.5 text-right">
                          {formatBdt(row.unitPriceExclVatPoisha, { showDecimals: true })}
                        </td>
                        <td className="border border-border p-1.5 text-right">
                          {formatBdt(row.taxableValuePoisha, { showDecimals: true })}
                        </td>
                        <td className="border border-border p-1.5 text-right">{row.vatRatePct}%</td>
                        <td className="border border-border p-1.5 text-right">
                          {formatBdt(row.vatAmountPoisha, { showDecimals: true })}
                        </td>
                        <td className="border border-border p-1.5 text-right font-bold">
                          {formatBdt(row.totalInclVatPoisha, { showDecimals: true })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-muted/40 font-mono font-bold">
                    <tr>
                      <td colSpan={5} className="border border-border p-1.5 text-right font-sans">
                        Total (সর্বমোট):
                      </td>
                      <td className="border border-border p-1.5 text-right">
                        {formatBdt(printChallan.taxableValuePoisha, { showDecimals: true })}
                      </td>
                      <td className="border border-border p-1.5 text-right">—</td>
                      <td className="border border-border p-1.5 text-right">
                        {formatBdt(printChallan.vatAmountPoisha, { showDecimals: true })}
                      </td>
                      <td className="border border-border p-1.5 text-right">
                        {formatBdt(printChallan.grossTotalPoisha, { showDecimals: true })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <Button type="button" variant="outline" onClick={() => setPrintChallan(null)}>
                Close
              </Button>
              <Button type="button" variant="brand" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Mushak-6.3
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
