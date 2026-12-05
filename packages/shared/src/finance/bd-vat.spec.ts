import { describe, expect, it } from 'vitest';
import { calculateBdVat, computeMushak63Lines } from './bd-vat';

describe('Bangladesh NBR VAT & Mushak-6.3 Calculator (Exact Poisha)', () => {
  it('computes 15% EXCLUSIVE VAT accurately', () => {
    const res = calculateBdVat({
      amountPoisha: 1_000_000n, // ৳10,000
      vatRatePct: 15,
      mode: 'EXCLUSIVE',
    });

    expect(res.taxableValuePoisha).toBe(1_000_000n);
    expect(res.vatAmountPoisha).toBe(150_000n); // ৳1,500
    expect(res.grossTotalPoisha).toBe(1_150_000n); // ৳11,500
    expect(res.taxableValuePoisha + res.vatAmountPoisha).toBe(res.grossTotalPoisha);
  });

  it('extracts 15% INCLUSIVE VAT from retail MRP while preserving exact poisha sum', () => {
    const clean = calculateBdVat({
      amountPoisha: 115_000n, // ৳1,150
      vatRatePct: 15,
      mode: 'INCLUSIVE',
    });
    expect(clean.taxableValuePoisha).toBe(100_000n);
    expect(clean.vatAmountPoisha).toBe(15_000n);
    expect(clean.grossTotalPoisha).toBe(115_000n);

    // Non-divisible retail MRP (৳1,100 Smart Nirani)
    const nirani = calculateBdVat({
      amountPoisha: 110_000n,
      vatRatePct: 15,
      mode: 'INCLUSIVE',
    });
    expect(nirani.vatAmountPoisha).toBe(14_348n); // ৳143.48
    expect(nirani.taxableValuePoisha).toBe(95_652n); // ৳956.52
    expect(nirani.taxableValuePoisha + nirani.vatAmountPoisha).toBe(110_000n);
  });

  it('returns zero VAT when mode is NONE or rate is 0', () => {
    const res = calculateBdVat({
      amountPoisha: 250_000n,
      vatRatePct: 0,
      mode: 'INCLUSIVE',
    });
    expect(res.mode).toBe('NONE');
    expect(res.vatAmountPoisha).toBe(0n);
    expect(res.taxableValuePoisha).toBe(250_000n);
    expect(res.grossTotalPoisha).toBe(250_000n);
  });

  it('computes multi-line Mushak-6.3 schedule with Supplementary Duty (SD) compounding', () => {
    const res = computeMushak63Lines(
      [
        {
          description: 'MS Sheet 1.2mm Laser Cutting',
          hsCode: '7208.51',
          unit: 'sqft',
          quantity: 10,
          lineAmountPoisha: 1_000_000n, // ৳10,000 excl VAT
          vatRatePct: 15,
          sdRatePct: 10, // ৳1,000 SD -> VAT 15% on ৳11,000 = ৳1,650
        },
        {
          description: 'Custom Powder Coating Service',
          unit: 'job',
          quantity: 1,
          lineAmountPoisha: 200_000n, // ৳2,000 excl VAT -> 7.5% VAT = ৳150
          vatRatePct: 7.5,
        },
      ],
      'EXCLUSIVE',
    );

    expect(res.lines).toHaveLength(2);
    expect(res.taxableValuePoisha).toBe(1_200_000n);
    expect(res.sdAmountPoisha).toBe(100_000n);
    expect(res.vatAmountPoisha).toBe(180_000n); // 165,000 + 15,000
    expect(res.grossTotalPoisha).toBe(1_480_000n);
    expect(res.lines[0]!.unitPriceExclVatPoisha).toBe('100000');
  });
});
