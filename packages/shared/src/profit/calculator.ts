import { applyBasisPoints } from '../money/poisha';

export interface ProfitProjectionInput {
  sellingPricePoisha: bigint;
  productCostPoisha: bigint;
  rawOrders: number;
  confirmationRatePct: number; // e.g., 85
  deliverySuccessRatePct: number; // e.g., 80
  adCpaPerRawOrderPoisha: bigint;
  deliveryChargePerShippedPoisha: bigint;
  extraReturnChargePerReturnPoisha: bigint;
  packagingPerShippedPoisha: bigint;
  codChargeBps: number; // e.g., 100 = 1.00%
  operationalOverheadPerRawOrderPoisha: bigint;
  callSmsPerRawOrderPoisha: bigint;
  batchDamageLossPoisha: bigint;
}

export interface ProfitProjectionResult {
  shippedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
  deliveredRevenuePoisha: bigint;
  productCostTotalPoisha: bigint;
  advertisingTotalPoisha: bigint;
  courierDeliveryTotalPoisha: bigint;
  returnChargeTotalPoisha: bigint;
  packagingTotalPoisha: bigint;
  codChargeTotalPoisha: bigint;
  operationalTotalPoisha: bigint;
  callSmsTotalPoisha: bigint;
  damageLossPoisha: bigint;
  totalExpensesPoisha: bigint;
  netProfitPoisha: bigint;
  netProfitMarginPct: number;
  profitPerDeliveredOrderPoisha: bigint;
  breakEvenRawOrderCpaPoisha: bigint;
}

/**
 * Pure integer-poisha real & what-if E-Commerce Profit Engine.
 * Matches the Biznex ERP Master Plan formula using exact integer arithmetic.
 */
export function calculateProfitProjection(
  input: ProfitProjectionInput,
): ProfitProjectionResult {
  const raw = Math.max(0, Math.floor(input.rawOrders));
  const shipped = Math.round((raw * input.confirmationRatePct) / 100);
  const delivered = Math.round((shipped * input.deliverySuccessRatePct) / 100);
  const returned = Math.max(0, shipped - delivered);

  const rawBig = BigInt(raw);
  const shippedBig = BigInt(shipped);
  const deliveredBig = BigInt(delivered);
  const returnedBig = BigInt(returned);

  const deliveredRevenuePoisha = input.sellingPricePoisha * deliveredBig;
  const productCostTotalPoisha = input.productCostPoisha * deliveredBig;
  const advertisingTotalPoisha = input.adCpaPerRawOrderPoisha * rawBig;
  const courierDeliveryTotalPoisha =
    input.deliveryChargePerShippedPoisha * shippedBig;
  const returnChargeTotalPoisha =
    input.extraReturnChargePerReturnPoisha * returnedBig;
  const packagingTotalPoisha = input.packagingPerShippedPoisha * shippedBig;
  const codChargeTotalPoisha = applyBasisPoints(
    deliveredRevenuePoisha,
    input.codChargeBps,
  );
  const operationalTotalPoisha =
    input.operationalOverheadPerRawOrderPoisha * rawBig;
  const callSmsTotalPoisha = input.callSmsPerRawOrderPoisha * rawBig;
  const damageLossPoisha = input.batchDamageLossPoisha;

  const totalExpensesPoisha =
    productCostTotalPoisha +
    advertisingTotalPoisha +
    courierDeliveryTotalPoisha +
    returnChargeTotalPoisha +
    packagingTotalPoisha +
    codChargeTotalPoisha +
    operationalTotalPoisha +
    callSmsTotalPoisha +
    damageLossPoisha;

  const netProfitPoisha = deliveredRevenuePoisha - totalExpensesPoisha;

  const netProfitMarginPct =
    deliveredRevenuePoisha > 0n
      ? Number((netProfitPoisha * 10000n) / deliveredRevenuePoisha) / 100
      : 0;

  const profitPerDeliveredOrderPoisha =
    deliveredBig > 0n ? netProfitPoisha / deliveredBig : 0n;

  const nonAdExpensesPoisha = totalExpensesPoisha - advertisingTotalPoisha;
  const breakEvenAdBudgetPoisha = deliveredRevenuePoisha - nonAdExpensesPoisha;
  const breakEvenRawOrderCpaPoisha =
    rawBig > 0n && breakEvenAdBudgetPoisha > 0n
      ? breakEvenAdBudgetPoisha / rawBig
      : 0n;

  return {
    shippedOrders: shipped,
    deliveredOrders: delivered,
    returnedOrders: returned,
    deliveredRevenuePoisha,
    productCostTotalPoisha,
    advertisingTotalPoisha,
    courierDeliveryTotalPoisha,
    returnChargeTotalPoisha,
    packagingTotalPoisha,
    codChargeTotalPoisha,
    operationalTotalPoisha,
    callSmsTotalPoisha,
    damageLossPoisha,
    totalExpensesPoisha,
    netProfitPoisha,
    netProfitMarginPct,
    profitPerDeliveredOrderPoisha,
    breakEvenRawOrderCpaPoisha,
  };
}
