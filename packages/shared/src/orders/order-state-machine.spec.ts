import { describe, expect, it } from 'vitest';
import {
  computeCodSettlementMath,
  isValidOrderTransition,
} from './order-state-machine';

describe('order-state-machine and COD settlement variance math', () => {
  it('enforces valid lifecycle transitions and blocks terminal regressions', () => {
    expect(isValidOrderTransition('PENDING', 'CONFIRMED')).toBe(true);
    expect(isValidOrderTransition('DISPATCHED', 'DELIVERED')).toBe(true);
    expect(isValidOrderTransition('DISPATCHED', 'PARTIAL_DELIVERED')).toBe(true);
    expect(isValidOrderTransition('DISPATCHED', 'RETURNED')).toBe(true);
    expect(isValidOrderTransition('DELIVERED', 'RETURNED')).toBe(true);

    // Forbidden regressions
    expect(isValidOrderTransition('DELIVERED', 'CANCELLED')).toBe(false);
    expect(isValidOrderTransition('DELIVERED', 'PENDING')).toBe(false);
    expect(isValidOrderTransition('RETURNED', 'DELIVERED')).toBe(false);
    expect(isValidOrderTransition('CANCELLED', 'DELIVERED')).toBe(false);
    expect(isValidOrderTransition('DISPATCHED', 'CANCELLED')).toBe(false);
  });

  it('prevents double-expensing courier fees during COD payout settlement', () => {
    // 10 parcels x 1100 BDT = 11,000 BDT COD; 1,200 BDT courier fees ALREADY posted on delivery
    const exactMatch = computeCodSettlementMath({
      totalCodCollectedPoisha: 1_100_000n,
      alreadyPostedFeesPoisha: 120_000n,
      netReceivedPoisha: 980_000n,
    });
    expect(exactMatch.expectedReceivablePoisha).toBe(980_000n);
    expect(exactMatch.feeVariancePoisha).toBe(0n); // ZERO duplicate 5100 charge!

    // Courier deducted 50 BDT extra weight charge at payout -> post only 50 BDT variance
    const extraFee = computeCodSettlementMath({
      totalCodCollectedPoisha: 1_100_000n,
      alreadyPostedFeesPoisha: 120_000n,
      netReceivedPoisha: 975_000n,
    });
    expect(extraFee.feeVariancePoisha).toBe(5_000n);

    // Courier charged 20 BDT less than estimated -> negative variance credits 5100
    const lowerFee = computeCodSettlementMath({
      totalCodCollectedPoisha: 1_100_000n,
      alreadyPostedFeesPoisha: 120_000n,
      netReceivedPoisha: 982_000n,
    });
    expect(lowerFee.feeVariancePoisha).toBe(-2_000n);
  });
});
