import { Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { poishaToBdt } from '@biznex/shared';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthenticatedUser } from '../../common/auth/auth.decorators';
import { LedgerService } from '../ledger/ledger.service';
import { MotherService } from '../mother/mother.service';

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly mother: MotherService,
  ) {}

  private styleHeader(sheet: ExcelJS.Worksheet) {
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    headerRow.alignment = { vertical: 'middle' };
    headerRow.height = 22;
  }

  /**
   * Generates a multi-sheet CFO Financial Statements Excel (.xlsx) workbook for a single Business:
   * 1. Profit & Loss
   * 2. Balance Sheet
   * 3. Cash Flow & Profit Bridge
   * 4. Trial Balance
   * 5. Recent Journals
   */
  async buildBusinessFinancialsWorkbook(
    organizationId: string,
    businessId: string,
    from?: string,
    to?: string,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const business = await this.prisma.client.business.findFirst({
      where: { id: businessId, organizationId },
      select: { name: true, slug: true, invoicePrefix: true },
    });
    if (!business) throw new NotFoundException('Business not found.');

    const [pnl, bs, cf, tb, journals] = await Promise.all([
      this.ledger.getProfitAndLossStatement(organizationId, businessId, from, to),
      this.ledger.getBalanceSheetStatement(organizationId, businessId, to),
      this.ledger.getCashFlowStatement(organizationId, businessId, from, to),
      this.ledger.getTrialBalance(organizationId, businessId),
      this.ledger.listEntries(organizationId, businessId, 1, 100),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Biznex ERP';
    wb.created = new Date();

    // 1. Profit & Loss Sheet
    const pnlSheet = wb.addWorksheet('Profit & Loss');
    pnlSheet.columns = [
      { header: 'Section', key: 'section', width: 18 },
      { header: 'Code', key: 'code', width: 10 },
      { header: 'Account Name', key: 'name', width: 42 },
      { header: 'Amount (BDT)', key: 'amount', width: 18 },
    ];
    this.styleHeader(pnlSheet);

    for (const r of pnl.revenueLines) {
      pnlSheet.addRow({ section: 'REVENUE', code: r.code, name: r.name, amount: poishaToBdt(r.amountPoisha) });
    }
    pnlSheet.addRow({ section: 'TOTAL', code: '', name: 'Total Net Revenue', amount: poishaToBdt(pnl.totalRevenuePoisha) }).font = { bold: true };
    for (const c of pnl.cogsLines) {
      pnlSheet.addRow({ section: 'COGS', code: c.code, name: c.name, amount: poishaToBdt(c.amountPoisha) });
    }
    pnlSheet.addRow({ section: 'SUBTOTAL', code: '', name: `Gross Profit (${pnl.grossMarginPct.toFixed(2)}%)`, amount: poishaToBdt(pnl.grossProfitPoisha) }).font = { bold: true };
    for (const e of pnl.expenseLines) {
      pnlSheet.addRow({ section: 'EXPENSE', code: e.code, name: e.name, amount: poishaToBdt(e.amountPoisha) });
    }
    pnlSheet.addRow({ section: 'NET PROFIT', code: '', name: `Net Profit (${pnl.netMarginPct.toFixed(2)}%)`, amount: poishaToBdt(pnl.netProfitPoisha) }).font = { bold: true };
    pnlSheet.getColumn('amount').numFmt = '#,##0.00';

    // 2. Balance Sheet
    const bsSheet = wb.addWorksheet('Balance Sheet');
    bsSheet.columns = [
      { header: 'Group', key: 'group', width: 16 },
      { header: 'Code', key: 'code', width: 10 },
      { header: 'Account Name', key: 'name', width: 42 },
      { header: 'Balance (BDT)', key: 'balance', width: 18 },
    ];
    this.styleHeader(bsSheet);

    for (const a of bs.assets) {
      bsSheet.addRow({ group: 'ASSET', code: a.code, name: a.name, balance: poishaToBdt(a.balancePoisha) });
    }
    bsSheet.addRow({ group: 'TOTAL ASSETS', code: '', name: 'Total Assets', balance: poishaToBdt(bs.totalAssetsPoisha) }).font = { bold: true };
    for (const l of bs.liabilities) {
      bsSheet.addRow({ group: 'LIABILITY', code: l.code, name: l.name, balance: poishaToBdt(l.balancePoisha) });
    }
    bsSheet.addRow({ group: 'TOTAL LIAB', code: '', name: 'Total Liabilities', balance: poishaToBdt(bs.totalLiabilitiesPoisha) }).font = { bold: true };
    for (const q of bs.equity) {
      bsSheet.addRow({ group: 'EQUITY', code: q.code, name: q.name, balance: poishaToBdt(q.balancePoisha) });
    }
    bsSheet.addRow({ group: 'EQUITY', code: 'CUR', name: 'Current Period Retained Earnings (Net Profit)', balance: poishaToBdt(bs.currentEarningsPoisha) });
    bsSheet.addRow({ group: 'CHECK', code: '', name: `Total Liabilities + Equity (${bs.isBalanced ? 'BALANCED' : 'UNBALANCED'})`, balance: poishaToBdt(bs.totalLiabilitiesAndEquityPoisha) }).font = { bold: true };
    bsSheet.getColumn('balance').numFmt = '#,##0.00';

    // 3. Cash Flow & Profit Bridge
    const cfSheet = wb.addWorksheet('Cash Flow & Bridge');
    cfSheet.columns = [
      { header: 'Line Item', key: 'label', width: 44 },
      { header: 'Amount (BDT)', key: 'amount', width: 20 },
    ];
    this.styleHeader(cfSheet);
    cfSheet.addRow({ label: 'Opening Cash, Bank & MFS', amount: poishaToBdt(cf.openingCashPoisha) });
    cfSheet.addRow({ label: 'Operating Cash Flow (Net)', amount: poishaToBdt(cf.operating.netPoisha) });
    cfSheet.addRow({ label: 'Investing Cash Flow (Fixed Assets)', amount: poishaToBdt(cf.investing.netPoisha) });
    cfSheet.addRow({ label: 'Financing Cash Flow (Capital / Loans / Drawings)', amount: poishaToBdt(cf.financing.netPoisha) });
    cfSheet.addRow({ label: 'Net Cash Change', amount: poishaToBdt(cf.netCashChangePoisha) }).font = { bold: true };
    cfSheet.addRow({ label: 'Closing Cash, Bank & MFS', amount: poishaToBdt(cf.closingCashPoisha) }).font = { bold: true };
    cfSheet.addRow({ label: '--- Profit vs. Cash Bridge ---', amount: 0 });
    cfSheet.addRow({ label: 'Accrual Net Profit', amount: poishaToBdt(cf.profitVsCashBridge.netProfitPoisha) });
    cfSheet.addRow({ label: 'Pending Courier COD Receivable (1100)', amount: poishaToBdt(cf.profitVsCashBridge.courierCodReceivablePoisha) });
    cfSheet.addRow({ label: 'Pending B2B Dealer Receivable (1110)', amount: poishaToBdt(cf.profitVsCashBridge.b2bDealerReceivablePoisha) });
    cfSheet.addRow({ label: 'Capital Tied in Inventory (12xx)', amount: poishaToBdt(cf.profitVsCashBridge.inventoryTiedUpPoisha) });
    cfSheet.addRow({ label: 'Unpaid Supplier & Salary Payables (2000/2100)', amount: poishaToBdt(cf.profitVsCashBridge.unpaidPayablesPoisha) });
    cfSheet.getColumn('amount').numFmt = '#,##0.00';

    // 4. Trial Balance
    const tbSheet = wb.addWorksheet('Trial Balance');
    tbSheet.columns = [
      { header: 'Code', key: 'code', width: 10 },
      { header: 'Account Name', key: 'name', width: 42 },
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Total Debit (BDT)', key: 'debit', width: 18 },
      { header: 'Total Credit (BDT)', key: 'credit', width: 18 },
      { header: 'Net Balance (BDT)', key: 'net', width: 18 },
    ];
    this.styleHeader(tbSheet);
    for (const a of tb.accounts) {
      tbSheet.addRow({
        code: a.code,
        name: a.name,
        type: a.type,
        debit: poishaToBdt(a.totalDebitPoisha),
        credit: poishaToBdt(a.totalCreditPoisha),
        net: poishaToBdt(a.netBalancePoisha),
      });
    }
    tbSheet.addRow({
      code: 'TOTAL',
      name: tb.isBalanced ? 'TRIAL BALANCE MATCHED' : 'UNBALANCED',
      type: '',
      debit: poishaToBdt(tb.totalDebitPoisha),
      credit: poishaToBdt(tb.totalCreditPoisha),
      net: 0,
    }).font = { bold: true };
    tbSheet.getColumn('debit').numFmt = '#,##0.00';
    tbSheet.getColumn('credit').numFmt = '#,##0.00';
    tbSheet.getColumn('net').numFmt = '#,##0.00';

    // 5. Recent Journals
    const jSheet = wb.addWorksheet('Journal Register');
    jSheet.columns = [
      { header: 'Entry #', key: 'num', width: 24 },
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Source', key: 'source', width: 18 },
      { header: 'Description', key: 'desc', width: 46 },
      { header: 'Amount (BDT)', key: 'amt', width: 16 },
    ];
    this.styleHeader(jSheet);
    for (const j of journals.items) {
      jSheet.addRow({
        num: j.entryNumber,
        date: j.entryDate.toISOString().slice(0, 10),
        source: j.sourceType,
        desc: j.description,
        amt: poishaToBdt(j.totalDebitPoisha),
      });
    }
    jSheet.getColumn('amt').numFmt = '#,##0.00';

    const raw = await wb.xlsx.writeBuffer();
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      filename: `${business.slug}-financials-${stamp}.xlsx`,
      buffer: Buffer.from(raw),
    };
  }

  /**
   * Generates a consolidated Mother Dashboard Executive Portfolio (.xlsx) workbook.
   */
  async buildMotherPortfolioWorkbook(
    user: AuthenticatedUser,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const [overview, hq] = await Promise.all([
      this.mother.getOverview(user),
      this.mother.listHqExpenses(user.organizationId),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Biznex ERP Mother Command';
    wb.created = new Date();

    // Sheet 1: Portfolio Summary
    const sumSheet = wb.addWorksheet('Portfolio Executive Summary');
    sumSheet.columns = [
      { header: 'KPI Metric', key: 'metric', width: 42 },
      { header: 'Value (BDT)', key: 'value', width: 22 },
    ];
    this.styleHeader(sumSheet);
    const c = overview.consolidated;
    sumSheet.addRow({ metric: 'Consolidated Revenue (All Businesses)', value: poishaToBdt(c.totalRevenuePoisha) });
    sumSheet.addRow({ metric: 'Consolidated COGS', value: poishaToBdt(c.totalCogsPoisha) });
    sumSheet.addRow({ metric: 'Consolidated Operating Expenses', value: poishaToBdt(c.totalExpensePoisha) });
    sumSheet.addRow({ metric: 'Combined Business Net Profit', value: poishaToBdt(c.totalNetProfitPoisha) }).font = { bold: true };
    sumSheet.addRow({ metric: 'Less: Mother HQ Group Expenses', value: -poishaToBdt(c.totalHqExpensePoisha) });
    sumSheet.addRow({ metric: 'True Group Net Profit After HQ', value: poishaToBdt(c.groupNetProfitAfterHqPoisha) }).font = { bold: true };
    sumSheet.addRow({ metric: 'Cash, Bank & MFS Across Group', value: poishaToBdt(c.totalCashBankMfsPoisha) });
    sumSheet.addRow({ metric: 'Pending Courier COD Receivable', value: poishaToBdt(c.totalCourierReceivablePoisha) });
    sumSheet.addRow({ metric: 'Pending B2B Dealer Receivable', value: poishaToBdt(c.totalB2bReceivablePoisha) });
    sumSheet.addRow({ metric: 'Total Inventory Asset Value', value: poishaToBdt(c.totalInventoryAssetPoisha) });
    sumSheet.addRow({ metric: 'Total Payables (Suppliers + Payroll)', value: poishaToBdt(c.totalPayablePoisha) });
    sumSheet.addRow({ metric: 'Net Liquid Position (Cash + Recv - Payables)', value: poishaToBdt(c.netLiquidPositionPoisha) }).font = { bold: true };
    sumSheet.getColumn('value').numFmt = '#,##0.00';

    // Sheet 2: Business Comparison
    const compSheet = wb.addWorksheet('Business Comparison');
    compSheet.columns = [
      { header: 'Business', key: 'name', width: 28 },
      { header: 'Prefix', key: 'prefix', width: 10 },
      { header: 'Template', key: 'template', width: 24 },
      { header: 'Revenue (BDT)', key: 'rev', width: 16 },
      { header: 'COGS (BDT)', key: 'cogs', width: 16 },
      { header: 'Expenses (BDT)', key: 'exp', width: 16 },
      { header: 'Net Profit (BDT)', key: 'net', width: 16 },
      { header: 'Margin %', key: 'margin', width: 12 },
      { header: 'Cash/Bank/MFS', key: 'cash', width: 16 },
      { header: 'COD Receivable', key: 'cod', width: 16 },
      { header: 'Inventory Value', key: 'inv', width: 16 },
    ];
    this.styleHeader(compSheet);
    for (const b of overview.businesses) {
      compSheet.addRow({
        name: b.name,
        prefix: b.invoicePrefix,
        template: b.templateKey,
        rev: poishaToBdt(b.financials.revenuePoisha),
        cogs: poishaToBdt(b.financials.cogsPoisha),
        exp: poishaToBdt(b.financials.expensePoisha),
        net: poishaToBdt(b.financials.netProfitPoisha),
        margin: b.financials.profitMarginPct,
        cash: poishaToBdt(b.financials.cashBankMfsPoisha),
        cod: poishaToBdt(b.financials.courierReceivablePoisha),
        inv: poishaToBdt(b.financials.inventoryAssetPoisha),
      });
    }
    for (const key of ['rev', 'cogs', 'exp', 'net', 'cash', 'cod', 'inv']) {
      compSheet.getColumn(key).numFmt = '#,##0.00';
    }

    // Sheet 3: Mother HQ Expenses
    const hqSheet = wb.addWorksheet('Mother HQ Expenses');
    hqSheet.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Category', key: 'cat', width: 18 },
      { header: 'Title', key: 'title', width: 38 },
      { header: 'Vendor', key: 'vendor', width: 22 },
      { header: 'Method', key: 'method', width: 12 },
      { header: 'Amount (BDT)', key: 'amt', width: 16 },
    ];
    this.styleHeader(hqSheet);
    for (const e of hq.items) {
      hqSheet.addRow({
        date: e.expenseDate.toISOString().slice(0, 10),
        cat: e.category,
        title: e.title,
        vendor: e.vendorName || '',
        method: e.paymentMethod,
        amt: poishaToBdt(e.amountPoisha),
      });
    }
    hqSheet.getColumn('amt').numFmt = '#,##0.00';

    const raw = await wb.xlsx.writeBuffer();
    const stamp = new Date().toISOString().slice(0, 10);
    return {
      filename: `biznex-mother-portfolio-${stamp}.xlsx`,
      buffer: Buffer.from(raw),
    };
  }
}
