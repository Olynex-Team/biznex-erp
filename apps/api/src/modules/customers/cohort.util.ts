export interface CohortOrderInput {
  normalizedPhone: string;
  createdAt: Date;
  totalPoisha: bigint;
}

export interface CohortRow {
  cohortMonth: string; // YYYY-MM (Asia/Dhaka)
  acquiredCustomers: number;
  cohortRevenuePoisha: bigint;
  retentionPctByMonth: Array<{ monthOffset: number; retainedCustomers: number; pct: number }>;
}

export interface CustomerCohortLtvReport {
  summary: {
    uniqueDeliveredCustomers: number;
    repeatCustomers: number;
    repeatPurchaseRatePct: number;
    totalDeliveredOrders: number;
    totalDeliveredRevenuePoisha: bigint;
    newCustomerRevenuePoisha: bigint;
    repeatCustomerRevenuePoisha: bigint;
    repeatRevenueSharePct: number;
    averageOrderValuePoisha: bigint;
    averageOrdersPerCustomer: number;
    averageLtvPoisha: bigint;
  };
  cohorts: CohortRow[];
}

function toDhakaMonthKey(date: Date): string {
  const d = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 7);
}

function monthDiff(fromYm: string, toYm: string): number {
  const [fy = 0, fm = 0] = fromYm.split('-').map(Number);
  const [ty = 0, tm = 0] = toYm.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/**
 * Pure Customer Cohort Retention & LTV Analytics Engine:
 * Groups delivered customers by their first acquisition month (Asia/Dhaka),
 * calculates M0..M5 repeat retention %, New vs Repeat revenue, AOV & LTV.
 */
export function computeCustomerCohortLtv(
  deliveredOrders: CohortOrderInput[],
  maxCohorts = 6,
): CustomerCohortLtvReport {
  const sorted = [...deliveredOrders]
    .filter((o) => o.normalizedPhone && o.normalizedPhone !== '01000000000')
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const firstMonthByPhone = new Map<string, string>();
  const orderCountByPhone = new Map<string, number>();
  const spendByPhone = new Map<string, bigint>();
  const activeMonthsByPhone = new Map<string, Set<string>>();

  let totalRevenue = 0n;
  let newCustomerRevenue = 0n;
  let repeatCustomerRevenue = 0n;

  for (const ord of sorted) {
    const ym = toDhakaMonthKey(ord.createdAt);
    const prevCount = orderCountByPhone.get(ord.normalizedPhone) ?? 0;

    if (prevCount === 0) {
      firstMonthByPhone.set(ord.normalizedPhone, ym);
      newCustomerRevenue += ord.totalPoisha;
    } else {
      repeatCustomerRevenue += ord.totalPoisha;
    }

    orderCountByPhone.set(ord.normalizedPhone, prevCount + 1);
    spendByPhone.set(
      ord.normalizedPhone,
      (spendByPhone.get(ord.normalizedPhone) ?? 0n) + ord.totalPoisha,
    );
    totalRevenue += ord.totalPoisha;

    const months = activeMonthsByPhone.get(ord.normalizedPhone) ?? new Set<string>();
    months.add(ym);
    activeMonthsByPhone.set(ord.normalizedPhone, months);
  }

  const uniqueCustomers = firstMonthByPhone.size;
  const repeatCustomers = [...orderCountByPhone.values()].filter((c) => c >= 2).length;
  const totalOrders = sorted.length;

  const repeatPurchaseRatePct =
    uniqueCustomers > 0
      ? Math.round((repeatCustomers / uniqueCustomers) * 1000) / 10
      : 0;
  const repeatRevenueSharePct =
    totalRevenue > 0n
      ? Number((repeatCustomerRevenue * 1000n) / totalRevenue) / 10
      : 0;
  const averageOrderValuePoisha =
    totalOrders > 0 ? totalRevenue / BigInt(totalOrders) : 0n;
  const averageOrdersPerCustomer =
    uniqueCustomers > 0
      ? Math.round((totalOrders / uniqueCustomers) * 100) / 100
      : 0;
  const averageLtvPoisha =
    uniqueCustomers > 0 ? totalRevenue / BigInt(uniqueCustomers) : 0n;

  // Build cohort retention matrix
  const phonesByCohort = new Map<string, string[]>();
  for (const [phone, cohortYm] of firstMonthByPhone.entries()) {
    const arr = phonesByCohort.get(cohortYm) ?? [];
    arr.push(phone);
    phonesByCohort.set(cohortYm, arr);
  }

  const allCohortMonths = [...phonesByCohort.keys()].sort().slice(-Math.max(1, maxCohorts));
  const cohorts: CohortRow[] = allCohortMonths.map((cohortMonth) => {
    const members = phonesByCohort.get(cohortMonth) ?? [];
    const acquired = members.length;
    let cohortRevenuePoisha = 0n;
    for (const phone of members) {
      cohortRevenuePoisha += spendByPhone.get(phone) ?? 0n;
    }

    const retentionPctByMonth: CohortRow['retentionPctByMonth'] = [];
    for (let offset = 0; offset <= 5; offset++) {
      let retained = 0;
      for (const phone of members) {
        const activeMonths = activeMonthsByPhone.get(phone);
        if (!activeMonths) continue;
        const hit = [...activeMonths].some(
          (ym) => monthDiff(cohortMonth, ym) === offset,
        );
        if (hit) retained++;
      }
      retentionPctByMonth.push({
        monthOffset: offset,
        retainedCustomers: retained,
        pct: acquired > 0 ? Math.round((retained / acquired) * 1000) / 10 : 0,
      });
    }

    return {
      cohortMonth,
      acquiredCustomers: acquired,
      cohortRevenuePoisha,
      retentionPctByMonth,
    };
  });

  return {
    summary: {
      uniqueDeliveredCustomers: uniqueCustomers,
      repeatCustomers,
      repeatPurchaseRatePct,
      totalDeliveredOrders: totalOrders,
      totalDeliveredRevenuePoisha: totalRevenue,
      newCustomerRevenuePoisha: newCustomerRevenue,
      repeatCustomerRevenuePoisha: repeatCustomerRevenue,
      repeatRevenueSharePct,
      averageOrderValuePoisha,
      averageOrdersPerCustomer,
      averageLtvPoisha,
    },
    cohorts,
  };
}
