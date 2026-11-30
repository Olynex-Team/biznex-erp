import { describe, expect, it } from 'vitest';
import { parseCodPayoutCsv } from './cod-csv.util';

describe('parseCodPayoutCsv', () => {
  it('parses Steadfast payout export CSV accurately into integer poisha', () => {
    const csv = [
      'Consignment ID,Invoice,COD Amount,Delivery Charge,Net Payable,Status',
      'SF-90124,KHM-2026-00001,1500,110,1390,Delivered',
      'SF-90125,KHM-2026-00002,"2,250.50",130,"2,120.50",Delivered',
    ].join('\n');

    const res = parseCodPayoutCsv(csv);
    expect(res.skippedRows).toHaveLength(0);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toEqual({
      rowNumber: 2,
      identifier: 'SF-90124',
      codAmountPoisha: 150000n,
      feePoisha: 11000n,
      netPayablePoisha: 139000n,
      statusRaw: 'Delivered',
    });
    expect(res.rows[1]!.netPayablePoisha).toBe(212050n);
  });

  it('derives netPayable when only COD amount and fee columns exist (Pathao/RedX format)', () => {
    const csv = [
      'tracking_id,collected_amount,delivery_fee',
      'PT-77881,1200,90',
    ].join('\r\n');

    const res = parseCodPayoutCsv(csv);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.identifier).toBe('PT-77881');
    expect(res.rows[0]!.netPayablePoisha).toBe(111000n);
  });

  it('skips malformed or empty identifier rows safely', () => {
    const csv = [
      'consignment_id,net_payable',
      ',500',
      'SF-100,0',
      'SF-200,850',
    ].join('\n');

    const res = parseCodPayoutCsv(csv);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.identifier).toBe('SF-200');
    expect(res.skippedRows).toHaveLength(2);
  });
});
