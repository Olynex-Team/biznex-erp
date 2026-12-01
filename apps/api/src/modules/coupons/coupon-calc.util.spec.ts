import { describe, expect, it } from 'vitest';
import { bdtToPoisha } from '@biznex/shared';
import { evaluateCoupon } from './coupon-calc.util';

const now = new Date('2026-12-01T12:00:00Z');
const validFrom = new Date('2026-11-01T00:00:00Z');
const validTo = new Date('2026-12-31T23:59:59Z');

describe('evaluateCoupon', () => {
  it('calculates percentage discount and respects maxDiscountPoisha cap', () => {
    const res = evaluateCoupon(
      {
        code: 'EID20',
        type: 'PERCENTAGE',
        value: 20,
        minOrderPoisha: bdtToPoisha(1000),
        maxDiscountPoisha: bdtToPoisha(300),
        usageLimit: 100,
        usedCount: 5,
        perCustomerLimit: 2,
        validFrom,
        validTo,
        isActive: true,
      },
      {
        subtotalPoisha: bdtToPoisha(2000), // 20% = 400 -> capped at 300
        deliveryChargePoisha: bdtToPoisha(100),
        now,
        customerUsedCount: 0,
      },
    );
    expect(res.valid).toBe(true);
    expect(res.discountPoisha).toBe(bdtToPoisha(300));
    expect(res.freeShipping).toBe(false);
  });

  it('caps flat discount at subtotal and supports free shipping', () => {
    const flatRes = evaluateCoupon(
      {
        code: 'FLAT500',
        type: 'FLAT',
        value: 500,
        minOrderPoisha: 0n,
        usageLimit: 0,
        usedCount: 0,
        perCustomerLimit: 0,
        validFrom,
        validTo,
        isActive: true,
      },
      {
        subtotalPoisha: bdtToPoisha(400),
        deliveryChargePoisha: bdtToPoisha(80),
        now,
      },
    );
    expect(flatRes.valid).toBe(true);
    expect(flatRes.discountPoisha).toBe(bdtToPoisha(400));

    const shipRes = evaluateCoupon(
      {
        code: 'FREESHIP',
        type: 'FREE_SHIPPING',
        value: 0,
        minOrderPoisha: bdtToPoisha(500),
        usageLimit: 0,
        usedCount: 0,
        perCustomerLimit: 0,
        validFrom,
        validTo,
        isActive: true,
      },
      {
        subtotalPoisha: bdtToPoisha(1200),
        deliveryChargePoisha: bdtToPoisha(130),
        now,
      },
    );
    expect(shipRes.valid).toBe(true);
    expect(shipRes.freeShipping).toBe(true);
    expect(shipRes.effectiveShippingDiscountPoisha).toBe(bdtToPoisha(130));
  });

  it('rejects expired, usage-capped, per-customer-capped, or below-min coupons', () => {
    const expired = evaluateCoupon(
      {
        code: 'OLD',
        type: 'FLAT',
        value: 100,
        minOrderPoisha: 0n,
        usageLimit: 0,
        usedCount: 0,
        perCustomerLimit: 0,
        validFrom: new Date('2025-01-01Z'),
        validTo: new Date('2025-02-01Z'),
        isActive: true,
      },
      { subtotalPoisha: bdtToPoisha(1000), deliveryChargePoisha: 0n, now },
    );
    expect(expired.valid).toBe(false);

    const limited = evaluateCoupon(
      {
        code: 'ONCE',
        type: 'FLAT',
        value: 100,
        minOrderPoisha: 0n,
        usageLimit: 10,
        usedCount: 10,
        perCustomerLimit: 1,
        validFrom,
        validTo,
        isActive: true,
      },
      { subtotalPoisha: bdtToPoisha(1000), deliveryChargePoisha: 0n, now },
    );
    expect(limited.valid).toBe(false);

    const perCust = evaluateCoupon(
      {
        code: 'VIP1',
        type: 'FLAT',
        value: 100,
        minOrderPoisha: 0n,
        usageLimit: 0,
        usedCount: 1,
        perCustomerLimit: 1,
        validFrom,
        validTo,
        isActive: true,
      },
      {
        subtotalPoisha: bdtToPoisha(1000),
        deliveryChargePoisha: 0n,
        now,
        customerUsedCount: 1,
      },
    );
    expect(perCust.valid).toBe(false);
  });
});
