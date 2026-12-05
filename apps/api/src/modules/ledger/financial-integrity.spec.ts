import { describe, expect, it } from 'vitest';
import {
  assertBalancedJournalLines,
  BalancedJournalLineInput,
  bdtToPoisha,
  computeCapexRecoverySummary,
  DEFAULT_BD_CHART_OF_ACCOUNTS,
  fromStoredQty,
  toStoredQty,
} from '@biznex/shared';
import { resolveOverviewPeriod } from '../../common/utils/date-period.util';

type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'COGS' | 'EXPENSE';

class InMemoryGeneralLedger {
  private readonly accounts = new Map<
    string,
    { code: string; name: string; type: AccountType; debit: bigint; credit: bigint }
  >();

  constructor() {
    for (const acct of DEFAULT_BD_CHART_OF_ACCOUNTS) {
      this.accounts.set(acct.code, {
        code: acct.code,
        name: acct.name,
        type: acct.type as AccountType,
        debit: 0n,
        credit: 0n,
      });
    }
  }

  post(lines: BalancedJournalLineInput[]) {
    assertBalancedJournalLines(lines);
    for (const line of lines) {
      const acct = this.accounts.get(line.accountCode);
      if (!acct) {
        throw new Error(`Unknown CoA account code: ${line.accountCode}`);
      }
      acct.debit += line.debitPoisha;
      acct.credit += line.creditPoisha;
    }
  }

  balance(code: string): bigint {
    const acct = this.accounts.get(code);
    if (!acct) throw new Error(`Unknown CoA account code: ${code}`);
    const isDebitNormal =
      acct.type === 'ASSET' || acct.type === 'COGS' || acct.type === 'EXPENSE';
    return isDebitNormal ? acct.debit - acct.credit : acct.credit - acct.debit;
  }

  verifyTrialBalanceAndBalanceSheet() {
    let totalDebit = 0n;
    let totalCredit = 0n;
    let totalAssets = 0n;
    let totalLiabilities = 0n;
    let totalEquity = 0n;
    let totalRevenue = 0n;
    let totalCogs = 0n;
    let totalExpense = 0n;

    for (const acct of this.accounts.values()) {
      totalDebit += acct.debit;
      totalCredit += acct.credit;

      switch (acct.type) {
        case 'ASSET':
          totalAssets += acct.debit - acct.credit;
          break;
        case 'LIABILITY':
          totalLiabilities += acct.credit - acct.debit;
          break;
        case 'EQUITY':
          totalEquity += acct.credit - acct.debit;
          break;
        case 'REVENUE':
          totalRevenue += acct.credit - acct.debit;
          break;
        case 'COGS':
          totalCogs += acct.debit - acct.credit;
          break;
        case 'EXPENSE':
          totalExpense += acct.debit - acct.credit;
          break;
      }
    }

    const netProfit = totalRevenue - totalCogs - totalExpense;
    return {
      totalDebit,
      totalCredit,
      trialBalanced: totalDebit === totalCredit,
      totalAssets,
      totalLiabilities,
      totalEquityWithEarnings: totalEquity + netProfit,
      balanceSheetBalanced: totalAssets === totalLiabilities + totalEquity + netProfit,
      netProfit,
    };
  }
}

describe('Enterprise ERP Double-Entry Financial Integrity Suite', () => {
  it('includes all required P0/P1 Chart of Accounts codes in DEFAULT_BD_CHART_OF_ACCOUNTS', () => {
    const codes = new Set(DEFAULT_BD_CHART_OF_ACCOUNTS.map((a) => a.code));
    const required = [
      '1000',
      '1010',
      '1020',
      '1030',
      '1100',
      '1110',
      '1130',
      '1200',
      '1210',
      '1220',
      '1240',
      '1500',
      '1510',
      '2000',
      '2100',
      '2200',
      '3000',
      '4000',
      '4010',
      '4015',
      '4040',
      '4050',
      '4100',
      '5000',
      '5100',
      '5200',
      '6100',
      '6190',
      '6290',
      '6500',
      '6600',
      '6900',
    ];
    for (const code of required) {
      expect(codes.has(code), `Missing CoA account ${code}`).toBe(true);
    }
  });

  it('Khamari Agro cycle: GRN -> BOM Production (6190/6290 absorption) -> Dispatch (1240) -> Partial Delivery & Return QC -> COD Settlement Variance', () => {
    const gl = new InMemoryGeneralLedger();

    // 1. Owner capital injection: ৳200,000
    gl.post([
      { accountCode: '1010', debitPoisha: bdtToPoisha(200000), creditPoisha: 0n },
      { accountCode: '3000', debitPoisha: 0n, creditPoisha: bdtToPoisha(200000) },
    ]);

    // 2. Purchase raw materials (Metal Sheet + SS Pipe + Rod): ৳150,000 on credit
    gl.post([
      { accountCode: '1200', debitPoisha: bdtToPoisha(150000), creditPoisha: 0n },
      { accountCode: '2000', debitPoisha: 0n, creditPoisha: bdtToPoisha(150000) },
    ]);

    // 3. BOM issue raw materials for 100 Smart Niranis: ৳40,000 -> Dr 1210 WIP / Cr 1200 Raw
    gl.post([
      { accountCode: '1210', debitPoisha: bdtToPoisha(40000), creditPoisha: 0n },
      { accountCode: '1200', debitPoisha: 0n, creditPoisha: bdtToPoisha(40000) },
    ]);

    // 4. BOM completion: 100 units finished (৳40,000 material + ৳8,000 absorbed labour + ৳2,000 absorbed overhead = ৳500/unit)
    gl.post([
      { accountCode: '1220', debitPoisha: bdtToPoisha(50000), creditPoisha: 0n },
      { accountCode: '1210', debitPoisha: 0n, creditPoisha: bdtToPoisha(40000) },
      { accountCode: '6190', debitPoisha: 0n, creditPoisha: bdtToPoisha(8000) },
      { accountCode: '6290', debitPoisha: 0n, creditPoisha: bdtToPoisha(2000) },
    ]);
    expect(gl.balance('1210')).toBe(0n); // WIP fully cleared
    expect(gl.balance('1220')).toBe(bdtToPoisha(50000));

    // 5. Actual factory payroll (৳8,000) and factory electricity (৳2,000) paid:
    // Because 6190 & 6290 carry -৳10,000 credit absorption, net OpEx impact is ৳0 (capitalized into inventory, zero double-count!)
    gl.post([
      { accountCode: '6100', debitPoisha: bdtToPoisha(8000), creditPoisha: 0n },
      { accountCode: '6200', debitPoisha: bdtToPoisha(2000), creditPoisha: 0n },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(10000) },
    ]);

    // 6. Dispatch 2 Smart Niranis (COGS ৳500 x 2 = ৳1,000) via Steadfast -> Dr 1240 Goods in Transit / Cr 1220 Finished Goods
    gl.post([
      { accountCode: '1240', debitPoisha: bdtToPoisha(1000), creditPoisha: 0n },
      { accountCode: '1220', debitPoisha: 0n, creditPoisha: bdtToPoisha(1000) },
    ]);

    // 7. Partial Delivery (1 delivered @ ৳1,100 COD, 1 returned in good condition to Return QC)
    // Delivered unit: Dr 1100 COD Receivable ৳1,100 / Cr 4000 Revenue ৳1,100; Dr 5000 COGS ৳500 / Cr 1240 ৳500
    gl.post([
      { accountCode: '1100', debitPoisha: bdtToPoisha(1100), creditPoisha: 0n },
      { accountCode: '4000', debitPoisha: 0n, creditPoisha: bdtToPoisha(1100) },
      { accountCode: '5000', debitPoisha: bdtToPoisha(500), creditPoisha: 0n },
      { accountCode: '1240', debitPoisha: 0n, creditPoisha: bdtToPoisha(500) },
    ]);
    // Return Inspection passes restock for the 1 returned unit: Dr 1220 ৳500 / Cr 1240 ৳500
    gl.post([
      { accountCode: '1220', debitPoisha: bdtToPoisha(500), creditPoisha: 0n },
      { accountCode: '1240', debitPoisha: 0n, creditPoisha: bdtToPoisha(500) },
    ]);
    expect(gl.balance('1240')).toBe(0n); // Goods in Transit fully cleared!

    // 8. Steadfast COD payout settled: ৳1,100 collected - ৳130 courier fee = ৳970 received in Bank
    gl.post([
      { accountCode: '1010', debitPoisha: bdtToPoisha(970), creditPoisha: 0n },
      { accountCode: '5100', debitPoisha: bdtToPoisha(130), creditPoisha: 0n },
      { accountCode: '1100', debitPoisha: 0n, creditPoisha: bdtToPoisha(1100) },
    ]);
    expect(gl.balance('1100')).toBe(0n); // Courier COD receivable fully cleared!

    const check = gl.verifyTrialBalanceAndBalanceSheet();
    expect(check.trialBalanced).toBe(true);
    expect(check.balanceSheetBalanced).toBe(true);
    // Exact true profit for 1 Smart Nirani sold at ৳1,100: ৳1,100 rev - ৳500 COGS - ৳130 delivery = ৳470!
    // (Notice factory labour/overhead was NOT double-counted!)
    expect(check.netProfit).toBe(bdtToPoisha(470));
  });

  it('Cutnex fabrication cycle: Decimal sq.ft scaling, Queued Advance (2200), Delivery split (4015/4050) & Due Collection (1110)', () => {
    const gl = new InMemoryGeneralLedger();

    // Fractional sq.ft precision check: 4.50 sq.ft stored with quantityScale=100
    const stored = toStoredQty(4.5, 100);
    expect(stored).toBe(450);
    expect(fromStoredQty(stored, 100)).toBe(4.5);

    // 1. Sheet purchase: 1 full 4x8 (32 sq.ft) MS sheet @ ৳3,200 (৳100/sq.ft)
    gl.post([
      { accountCode: '1200', debitPoisha: bdtToPoisha(3200), creditPoisha: 0n },
      { accountCode: '1000', debitPoisha: 0n, creditPoisha: bdtToPoisha(3200) },
    ]);

    // 2. Job queued with ৳500 advance deposit (unearned revenue -> Cr 2200)
    gl.post([
      { accountCode: '1000', debitPoisha: bdtToPoisha(500), creditPoisha: 0n },
      { accountCode: '2200', debitPoisha: 0n, creditPoisha: bdtToPoisha(500) },
    ]);
    expect(gl.balance('2200')).toBe(bdtToPoisha(500));

    // 3. Issue 4.50 sq.ft MS sheet into WIP (৳450)
    gl.post([
      { accountCode: '1210', debitPoisha: bdtToPoisha(450), creditPoisha: 0n },
      { accountCode: '1200', debitPoisha: 0n, creditPoisha: bdtToPoisha(450) },
    ]);

    // 4. Job delivered: Sheet charge ৳720 (4015) + Cutting charge ৳480 (4050) = ৳1,200 total
    // Clears ৳500 from 2200 Advance + books ৳700 due in 1110 Receivable; clears ৳450 WIP -> 5000 COGS
    gl.post([
      { accountCode: '2200', debitPoisha: bdtToPoisha(500), creditPoisha: 0n },
      { accountCode: '1110', debitPoisha: bdtToPoisha(700), creditPoisha: 0n },
      { accountCode: '4015', debitPoisha: 0n, creditPoisha: bdtToPoisha(720) },
      { accountCode: '4050', debitPoisha: 0n, creditPoisha: bdtToPoisha(480) },
      { accountCode: '5000', debitPoisha: bdtToPoisha(450), creditPoisha: 0n },
      { accountCode: '1210', debitPoisha: 0n, creditPoisha: bdtToPoisha(450) },
    ]);
    expect(gl.balance('2200')).toBe(0n);
    expect(gl.balance('1210')).toBe(0n);
    expect(gl.balance('1110')).toBe(bdtToPoisha(700));

    // 5. Collect remaining ৳700 due via bKash (1020)
    gl.post([
      { accountCode: '1020', debitPoisha: bdtToPoisha(700), creditPoisha: 0n },
      { accountCode: '1110', debitPoisha: 0n, creditPoisha: bdtToPoisha(700) },
    ]);
    expect(gl.balance('1110')).toBe(0n);

    const check = gl.verifyTrialBalanceAndBalanceSheet();
    expect(check.trialBalanced).toBe(true);
    expect(check.balanceSheetBalanced).toBe(true);
    expect(check.netProfit).toBe(bdtToPoisha(750)); // ৳1,200 rev - ৳450 sheet COGS
  });

  it('Payroll FIFO Advance (1130), Fixed Asset Depreciation, Maintenance (6500), Disposal (4040/6900) & 1030 Sinking Fund', () => {
    const gl = new InMemoryGeneralLedger();

    // Owner capital ৳4,000,000
    gl.post([
      { accountCode: '1010', debitPoisha: bdtToPoisha(4000000), creditPoisha: 0n },
      { accountCode: '3000', debitPoisha: 0n, creditPoisha: bdtToPoisha(4000000) },
    ]);

    // Employee salary advance ৳5,000 -> Dr 1130 / Cr 1010
    gl.post([
      { accountCode: '1130', debitPoisha: bdtToPoisha(5000), creditPoisha: 0n },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(5000) },
    ]);
    // Monthly payroll accrued ৳20,000 -> Dr 6100 / Cr 2100
    gl.post([
      { accountCode: '6100', debitPoisha: bdtToPoisha(20000), creditPoisha: 0n },
      { accountCode: '2100', debitPoisha: 0n, creditPoisha: bdtToPoisha(20000) },
    ]);
    // Payroll disbursed: ৳5,000 deducted from 1130 advance + ৳15,000 net bank transfer
    gl.post([
      { accountCode: '2100', debitPoisha: bdtToPoisha(20000), creditPoisha: 0n },
      { accountCode: '1130', debitPoisha: 0n, creditPoisha: bdtToPoisha(5000) },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(15000) },
    ]);
    expect(gl.balance('1130')).toBe(0n);
    expect(gl.balance('2100')).toBe(0n);

    // Capitalize Cutnex Laser Machine ৳3,300,000 -> Dr 1500 / Cr 1010
    gl.post([
      { accountCode: '1500', debitPoisha: bdtToPoisha(3300000), creditPoisha: 0n },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(3300000) },
    ]);
    // 1 month depreciation ৳50,000 -> Dr 6600 / Cr 1510
    gl.post([
      { accountCode: '6600', debitPoisha: bdtToPoisha(50000), creditPoisha: 0n },
      { accountCode: '1510', debitPoisha: 0n, creditPoisha: bdtToPoisha(50000) },
    ]);
    // Machine lens maintenance ৳12,000 -> Dr 6500 / Cr 1010
    gl.post([
      { accountCode: '6500', debitPoisha: bdtToPoisha(12000), creditPoisha: 0n },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(12000) },
    ]);
    // Transfer ৳25,000 to 1030 CAPEX Sinking Fund reserve -> Dr 1030 / Cr 1010
    gl.post([
      { accountCode: '1030', debitPoisha: bdtToPoisha(25000), creditPoisha: 0n },
      { accountCode: '1010', debitPoisha: 0n, creditPoisha: bdtToPoisha(25000) },
    ]);
    expect(gl.balance('1030')).toBe(bdtToPoisha(25000));

    // Dispose Laser Machine (NBV = ৳3,250,000) for ৳3,350,000 -> Gain ৳100,000 (Cr 4040)
    gl.post([
      { accountCode: '1010', debitPoisha: bdtToPoisha(3350000), creditPoisha: 0n },
      { accountCode: '1510', debitPoisha: bdtToPoisha(50000), creditPoisha: 0n },
      { accountCode: '1500', debitPoisha: 0n, creditPoisha: bdtToPoisha(3300000) },
      { accountCode: '4040', debitPoisha: 0n, creditPoisha: bdtToPoisha(100000) },
    ]);
    expect(gl.balance('1500')).toBe(0n);
    expect(gl.balance('1510')).toBe(0n);

    // Order refund tests: pre-delivery advance refund (Dr 2200) & post-delivery refund (Dr 4100)
    gl.post([
      { accountCode: '1020', debitPoisha: bdtToPoisha(300), creditPoisha: 0n },
      { accountCode: '2200', debitPoisha: 0n, creditPoisha: bdtToPoisha(300) },
    ]);
    gl.post([
      { accountCode: '2200', debitPoisha: bdtToPoisha(300), creditPoisha: 0n },
      { accountCode: '1020', debitPoisha: 0n, creditPoisha: bdtToPoisha(300) },
    ]);
    expect(gl.balance('2200')).toBe(0n);

    const capex = computeCapexRecoverySummary({
      totalInvestedPoisha: bdtToPoisha(3300000),
      totalRecoveredPoisha: bdtToPoisha(330000),
      periodRevenuePoisha: bdtToPoisha(500000),
      periodOperatingProfitPoisha: bdtToPoisha(200000),
      monthlyDepreciationPoisha: bdtToPoisha(50000),
      mode: 'REVENUE_PCT',
      ratePct: 10,
    });
    expect(capex.paybackPct).toBe(10);
    expect(capex.suggestedReservePoisha).toBe(bdtToPoisha(50000));

    const check = gl.verifyTrialBalanceAndBalanceSheet();
    expect(check.trialBalanced).toBe(true);
    expect(check.balanceSheetBalanced).toBe(true);
  });

  it('resolves Asia/Dhaka overview date period presets and custom date ranges accurately', () => {
    const all = resolveOverviewPeriod('ALL');
    expect(all.periodKey).toBe('ALL');
    expect(all.startDate).toBeNull();
    expect(all.endDate).toBeNull();

    const today = resolveOverviewPeriod('TODAY');
    expect(today.periodKey).toBe('TODAY');
    expect(today.endDate!.getTime() - today.startDate!.getTime()).toBe(
      24 * 60 * 60 * 1000,
    );

    const thisMonth = resolveOverviewPeriod('THIS_MONTH');
    expect(thisMonth.periodKey).toBe('THIS_MONTH');
    expect(thisMonth.startDate).not.toBeNull();
    expect(thisMonth.endDate!.getTime()).toBeGreaterThan(thisMonth.startDate!.getTime());

    const custom = resolveOverviewPeriod('CUSTOM', '2026-11-01', '2026-11-30');
    expect(custom.periodKey).toBe('CUSTOM');
    expect(custom.startDate!.toISOString()).toBe('2026-10-31T18:00:00.000Z');
    expect(custom.endDate!.toISOString()).toBe('2026-11-30T18:00:00.000Z');
  });

  it('P2 Purchase Return Debit Note (Dr 2000 AP / Cr 1200 RM + 5000 Variance) & Soft-Void Expense Reversal invariants', () => {
    const gl = new InMemoryGeneralLedger();

    // 1. Receive 10 sheets @ ৳3,000 = ৳30,000 on Supplier AP
    gl.post([
      { accountCode: '1200', debitPoisha: bdtToPoisha(30000), creditPoisha: 0n },
      { accountCode: '2000', debitPoisha: 0n, creditPoisha: bdtToPoisha(30000) },
    ]);

    // 2. Return 2 defective sheets (FIFO inventory cost ৳6,000, negotiated supplier credit ৳5,800 -> ৳200 variance to 5000)
    gl.post([
      { accountCode: '2000', debitPoisha: bdtToPoisha(5800), creditPoisha: 0n },
      { accountCode: '5000', debitPoisha: bdtToPoisha(200), creditPoisha: 0n },
      { accountCode: '1200', debitPoisha: 0n, creditPoisha: bdtToPoisha(6000) },
    ]);
    expect(gl.balance('1200')).toBe(bdtToPoisha(24000));
    expect(gl.balance('2000')).toBe(bdtToPoisha(24200));

    // 3. Record expense ৳15,000 then Soft-Void it (reversal restores both 6100 and 1000 cleanly to 0)
    gl.post([
      { accountCode: '6100', debitPoisha: bdtToPoisha(15000), creditPoisha: 0n },
      { accountCode: '1000', debitPoisha: 0n, creditPoisha: bdtToPoisha(15000) },
    ]);
    gl.post([
      { accountCode: '1000', debitPoisha: bdtToPoisha(15000), creditPoisha: 0n },
      { accountCode: '6100', debitPoisha: 0n, creditPoisha: bdtToPoisha(15000) },
    ]);
    expect(gl.balance('6100')).toBe(0n);
    expect(gl.balance('1000')).toBe(0n);

    const check = gl.verifyTrialBalanceAndBalanceSheet();
    expect(check.trialBalanced).toBe(true);
    expect(check.balanceSheetBalanced).toBe(true);
  });
});
