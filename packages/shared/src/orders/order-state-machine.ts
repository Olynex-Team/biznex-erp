export type OrderLifecycleStatus =
  | 'PENDING'
  | 'FOLLOW_UP'
  | 'CONFIRMED'
  | 'PACKING'
  | 'DISPATCHED'
  | 'DELIVERED'
  | 'PARTIAL_DELIVERED'
  | 'RETURNED'
  | 'CANCELLED';

const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderLifecycleStatus,
  readonly OrderLifecycleStatus[]
> = {
  PENDING: ['PENDING', 'FOLLOW_UP', 'CONFIRMED', 'PACKING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'],
  FOLLOW_UP: ['FOLLOW_UP', 'PENDING', 'CONFIRMED', 'PACKING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'],
  CONFIRMED: ['CONFIRMED', 'FOLLOW_UP', 'PACKING', 'DISPATCHED', 'DELIVERED', 'PARTIAL_DELIVERED', 'CANCELLED'],
  PACKING: ['PACKING', 'CONFIRMED', 'DISPATCHED', 'DELIVERED', 'PARTIAL_DELIVERED', 'CANCELLED'],
  DISPATCHED: ['DISPATCHED', 'DELIVERED', 'PARTIAL_DELIVERED', 'RETURNED'],
  DELIVERED: ['DELIVERED', 'RETURNED'],
  PARTIAL_DELIVERED: ['PARTIAL_DELIVERED', 'DELIVERED', 'RETURNED'],
  RETURNED: ['RETURNED'],
  CANCELLED: ['CANCELLED'],
};

export function isValidOrderTransition(
  current: string,
  target: string,
): boolean {
  const from = current.toUpperCase() as OrderLifecycleStatus;
  const to = target.toUpperCase() as OrderLifecycleStatus;
  const allowed = ALLOWED_ORDER_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

export interface CodSettlementMathResult {
  totalCodCollectedPoisha: bigint;
  alreadyPostedFeesPoisha: bigint;
  expectedReceivablePoisha: bigint;
  netReceivedPoisha: bigint;
  /** Positive = courier deducted MORE than already posted (Dr 5100); Negative = courier charged LESS (Cr 5100) */
  feeVariancePoisha: bigint;
}

export function computeCodSettlementMath(params: {
  totalCodCollectedPoisha: bigint;
  alreadyPostedFeesPoisha: bigint;
  netReceivedPoisha: bigint;
}): CodSettlementMathResult {
  const expectedReceivablePoisha =
    params.totalCodCollectedPoisha > params.alreadyPostedFeesPoisha
      ? params.totalCodCollectedPoisha - params.alreadyPostedFeesPoisha
      : 0n;
  const feeVariancePoisha = expectedReceivablePoisha - params.netReceivedPoisha;
  return {
    totalCodCollectedPoisha: params.totalCodCollectedPoisha,
    alreadyPostedFeesPoisha: params.alreadyPostedFeesPoisha,
    expectedReceivablePoisha,
    netReceivedPoisha: params.netReceivedPoisha,
    feeVariancePoisha,
  };
}
