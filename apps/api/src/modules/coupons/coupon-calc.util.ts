export interface CouponRuleInput {
  code: string;
  type: 'PERCENTAGE' | 'FLAT' | 'FREE_SHIPPING';
  value: number;
  minOrderPoisha: bigint;
  maxDiscountPoisha?: bigint | null;
  usageLimit: number;
  usedCount: number;
  perCustomerLimit: number;
  validFrom: Date;
  validTo: Date;
  applicableProductIds?: string[];
  applicableCategories?: string[];
  isActive: boolean;
}

export interface CouponEvalContext {
  subtotalPoisha: bigint;
  deliveryChargePoisha: bigint;
  now?: Date;
  customerUsedCount?: number;
  itemProductIds?: string[];
  itemCategories?: string[];
}

export interface CouponEvalResult {
  valid: boolean;
  reason?: string;
  discountPoisha: bigint;
  freeShipping: boolean;
  effectiveShippingDiscountPoisha: bigint;
}

export function evaluateCoupon(
  coupon: CouponRuleInput,
  ctx: CouponEvalContext,
): CouponEvalResult {
  const fail = (reason: string): CouponEvalResult => ({
    valid: false,
    reason,
    discountPoisha: 0n,
    freeShipping: false,
    effectiveShippingDiscountPoisha: 0n,
  });

  if (!coupon.isActive) {
    return fail('This coupon is currently inactive.');
  }

  const now = ctx.now ?? new Date();
  if (now < coupon.validFrom) {
    return fail('This coupon is not active yet.');
  }
  if (now > coupon.validTo) {
    return fail('This coupon has expired.');
  }

  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return fail('Coupon usage limit has been reached.');
  }

  if (
    coupon.perCustomerLimit > 0 &&
    (ctx.customerUsedCount ?? 0) >= coupon.perCustomerLimit
  ) {
    return fail('Per-customer redemption limit reached for this phone number.');
  }

  if (ctx.subtotalPoisha < coupon.minOrderPoisha) {
    return fail('Order subtotal is below the minimum required amount.');
  }

  const reqProds = (coupon.applicableProductIds || []).filter(Boolean);
  if (reqProds.length > 0) {
    const matched = (ctx.itemProductIds || []).some((pid) => reqProds.includes(pid));
    if (!matched) {
      return fail('Coupon does not apply to the selected product(s).');
    }
  }

  const reqCats = (coupon.applicableCategories || [])
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  if (reqCats.length > 0) {
    const matched = (ctx.itemCategories || []).some((cat) =>
      reqCats.includes(cat.trim().toLowerCase()),
    );
    if (!matched) {
      return fail('Coupon does not apply to the selected product categories.');
    }
  }

  if (coupon.type === 'FREE_SHIPPING') {
    return {
      valid: true,
      discountPoisha: 0n,
      freeShipping: true,
      effectiveShippingDiscountPoisha:
        ctx.deliveryChargePoisha > 0n ? ctx.deliveryChargePoisha : 0n,
    };
  }

  if (coupon.type === 'PERCENTAGE') {
    const bps = BigInt(Math.round(Math.max(0, coupon.value) * 100));
    let discountPoisha = (ctx.subtotalPoisha * bps + 5000n) / 10000n;
    if (
      coupon.maxDiscountPoisha &&
      coupon.maxDiscountPoisha > 0n &&
      discountPoisha > coupon.maxDiscountPoisha
    ) {
      discountPoisha = coupon.maxDiscountPoisha;
    }
    if (discountPoisha > ctx.subtotalPoisha) {
      discountPoisha = ctx.subtotalPoisha;
    }
    return {
      valid: true,
      discountPoisha,
      freeShipping: false,
      effectiveShippingDiscountPoisha: 0n,
    };
  }

  // FLAT
  const flatPoisha = BigInt(Math.round(Math.max(0, coupon.value) * 100));
  const discountPoisha =
    flatPoisha > ctx.subtotalPoisha ? ctx.subtotalPoisha : flatPoisha;

  return {
    valid: true,
    discountPoisha,
    freeShipping: false,
    effectiveShippingDiscountPoisha: 0n,
  };
}
