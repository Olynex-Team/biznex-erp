import { describe, expect, it } from 'vitest';
import { computeCustomerCohortLtv } from './cohort.util';

describe('computeCustomerCohortLtv (Customer Cohort Retention & LTV Engine)', () => {
  it('groups delivered customers by Asia/Dhaka acquisition month and computes M0..M5 retention & LTV', () => {
    const report = computeCustomerCohortLtv([
      // Customer A: acquired in 2026-01, repeats in 2026-02 (M+1) and 2026-03 (M+2)
      {
        normalizedPhone: '01711000001',
        createdAt: new Date('2026-01-10T10:00:00.000Z'),
        totalPoisha: 110_000n, // ৳1,100
      },
      {
        normalizedPhone: '01711000001',
        createdAt: new Date('2026-02-12T10:00:00.000Z'),
        totalPoisha: 220_000n, // ৳2,200
      },
      {
        normalizedPhone: '01711000001',
        createdAt: new Date('2026-03-05T10:00:00.000Z'),
        totalPoisha: 110_000n, // ৳1,100
      },
      // Customer B: acquired in 2026-01, one-time buyer
      {
        normalizedPhone: '01711000002',
        createdAt: new Date('2026-01-15T10:00:00.000Z'),
        totalPoisha: 110_000n, // ৳1,100
      },
      // Customer C: UTC 2026-01-31 20:00Z = Dhaka 2026-02-01 02:00 (must land in 2026-02!)
      {
        normalizedPhone: '01711000003',
        createdAt: new Date('2026-01-31T20:00:00.000Z'),
        totalPoisha: 150_000n, // ৳1,500
      },
      // Customer C repeats same month + next month (2026-03 = M+1)
      {
        normalizedPhone: '01711000003',
        createdAt: new Date('2026-03-14T08:00:00.000Z'),
        totalPoisha: 150_000n, // ৳1,500
      },
      // Walk-in placeholder phone MUST be excluded from cohort LTV
      {
        normalizedPhone: '01000000000',
        createdAt: new Date('2026-01-20T10:00:00.000Z'),
        totalPoisha: 500_000n,
      },
    ]);

    // Summary assertions (3 unique customers: A, B, C; 6 delivered orders; ৳8,500 total)
    expect(report.summary.uniqueDeliveredCustomers).toBe(3);
    expect(report.summary.repeatCustomers).toBe(2); // A and C
    expect(report.summary.repeatPurchaseRatePct).toBe(66.7);
    expect(report.summary.totalDeliveredOrders).toBe(6);
    expect(report.summary.totalDeliveredRevenuePoisha).toBe(850_000n);
    // New revenue = first order of A (110k) + B (110k) + C (150k) = 370k
    expect(report.summary.newCustomerRevenuePoisha).toBe(370_000n);
    // Repeat revenue = A(220k + 110k) + C(150k) = 480k
    expect(report.summary.repeatCustomerRevenuePoisha).toBe(480_000n);
    expect(report.summary.repeatRevenueSharePct).toBe(56.4);
    expect(report.summary.averageOrdersPerCustomer).toBe(2);
    expect(report.summary.averageOrderValuePoisha).toBe(141_666n);
    expect(report.summary.averageLtvPoisha).toBe(283_333n);

    // Cohort breakdown assertions
    expect(report.cohorts).toHaveLength(2);
    const janCohort = report.cohorts[0]!;
    const febCohort = report.cohorts[1]!;

    expect(janCohort.cohortMonth).toBe('2026-01');
    expect(janCohort.acquiredCustomers).toBe(2);
    expect(janCohort.cohortRevenuePoisha).toBe(550_000n); // A(440k) + B(110k)
    expect(janCohort.retentionPctByMonth[0]).toEqual({
      monthOffset: 0,
      retainedCustomers: 2,
      pct: 100,
    });
    expect(janCohort.retentionPctByMonth[1]).toEqual({
      monthOffset: 1,
      retainedCustomers: 1,
      pct: 50,
    });
    expect(janCohort.retentionPctByMonth[2]).toEqual({
      monthOffset: 2,
      retainedCustomers: 1,
      pct: 50,
    });
    expect(janCohort.retentionPctByMonth[3]).toEqual({
      monthOffset: 3,
      retainedCustomers: 0,
      pct: 0,
    });

    // Dhaka timezone boundary check: Customer C landed in 2026-02 with 100% M+1 retention
    expect(febCohort.cohortMonth).toBe('2026-02');
    expect(febCohort.acquiredCustomers).toBe(1);
    expect(febCohort.cohortRevenuePoisha).toBe(300_000n);
    expect(febCohort.retentionPctByMonth[0]?.pct).toBe(100);
    expect(febCohort.retentionPctByMonth[1]?.pct).toBe(100);
  });

  it('handles empty and walk-in-only order lists without division-by-zero', () => {
    const empty = computeCustomerCohortLtv([
      {
        normalizedPhone: '01000000000',
        createdAt: new Date('2026-02-01T10:00:00.000Z'),
        totalPoisha: 90_000n,
      },
      {
        normalizedPhone: '',
        createdAt: new Date('2026-02-01T10:00:00.000Z'),
        totalPoisha: 90_000n,
      },
    ]);

    expect(empty.summary.uniqueDeliveredCustomers).toBe(0);
    expect(empty.summary.totalDeliveredOrders).toBe(0);
    expect(empty.summary.averageLtvPoisha).toBe(0n);
    expect(empty.summary.averageOrderValuePoisha).toBe(0n);
    expect(empty.summary.repeatPurchaseRatePct).toBe(0);
    expect(empty.cohorts).toEqual([]);
  });

  it('respects maxCohorts limit by keeping the most recent acquisition months', () => {
    const report = computeCustomerCohortLtv(
      [
        {
          normalizedPhone: '01700000001',
          createdAt: new Date('2025-10-05T10:00:00.000Z'),
          totalPoisha: 100_000n,
        },
        {
          normalizedPhone: '01700000002',
          createdAt: new Date('2025-11-05T10:00:00.000Z'),
          totalPoisha: 100_000n,
        },
        {
          normalizedPhone: '01700000003',
          createdAt: new Date('2025-12-05T10:00:00.000Z'),
          totalPoisha: 100_000n,
        },
      ],
      2,
    );

    expect(report.cohorts.map((c) => c.cohortMonth)).toEqual(['2025-11', '2025-12']);
  });
});
