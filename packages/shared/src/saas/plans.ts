export type SaasPlanCode =
  | 'INTERNAL_ENTERPRISE'
  | 'STARTER'
  | 'GROWTH'
  | 'PRO_MFG'
  | 'ENTERPRISE';

export interface SaasPlanDefinition {
  code: SaasPlanCode;
  name: string;
  tagline: string;
  monthlyPriceBdt: number;
  monthlyPricePoisha: bigint;
  maxBusinesses: number; // -1 = unlimited
  maxMonthlyOrders: number; // -1 = unlimited
  maxStaffUsers: number; // -1 = unlimited
  allowManufacturing: boolean;
  allowB2bDealers: boolean;
  allowLandedCost: boolean;
  allowApiConnectors: boolean;
  isPublic: boolean;
}

export const SAAS_PLANS: Record<SaasPlanCode, SaasPlanDefinition> = {
  INTERNAL_ENTERPRISE: {
    code: 'INTERNAL_ENTERPRISE',
    name: 'Internal Enterprise (Owner Group)',
    tagline: 'Unlimited portfolio deployment for internal multi-business operations',
    monthlyPriceBdt: 0,
    monthlyPricePoisha: 0n,
    maxBusinesses: -1,
    maxMonthlyOrders: -1,
    maxStaffUsers: -1,
    allowManufacturing: true,
    allowB2bDealers: true,
    allowLandedCost: true,
    allowApiConnectors: true,
    isPublic: false,
  },
  STARTER: {
    code: 'STARTER',
    name: 'Starter D2C',
    tagline: '1 Business · Up to 1,500 monthly orders · Couriers, Fraud Guard & POS',
    monthlyPriceBdt: 1499,
    monthlyPricePoisha: 149_900n,
    maxBusinesses: 1,
    maxMonthlyOrders: 1500,
    maxStaffUsers: 5,
    allowManufacturing: false,
    allowB2bDealers: false,
    allowLandedCost: false,
    allowApiConnectors: true,
    isPublic: true,
  },
  GROWTH: {
    code: 'GROWTH',
    name: 'Growth Multi-Brand',
    tagline: 'Up to 3 Businesses · 8,000 monthly orders · Mother Dashboard & CFO Statements',
    monthlyPriceBdt: 3999,
    monthlyPricePoisha: 399_900n,
    maxBusinesses: 3,
    maxMonthlyOrders: 8000,
    maxStaffUsers: 20,
    allowManufacturing: false,
    allowB2bDealers: true,
    allowLandedCost: true,
    allowApiConnectors: true,
    isPublic: true,
  },
  PRO_MFG: {
    code: 'PRO_MFG',
    name: 'Pro Manufacturing & ERP',
    tagline: 'Up to 8 Businesses · 25,000 orders/mo · Full BOM, FEFO, MTO & Payroll',
    monthlyPriceBdt: 7999,
    monthlyPricePoisha: 799_900n,
    maxBusinesses: 8,
    maxMonthlyOrders: 25000,
    maxStaffUsers: 60,
    allowManufacturing: true,
    allowB2bDealers: true,
    allowLandedCost: true,
    allowApiConnectors: true,
    isPublic: true,
  },
  ENTERPRISE: {
    code: 'ENTERPRISE',
    name: 'Enterprise Group',
    tagline: 'Unlimited Businesses & Orders · Dedicated Support & Android White-Label Ready',
    monthlyPriceBdt: 14999,
    monthlyPricePoisha: 1_499_900n,
    maxBusinesses: -1,
    maxMonthlyOrders: -1,
    maxStaffUsers: -1,
    allowManufacturing: true,
    allowB2bDealers: true,
    allowLandedCost: true,
    allowApiConnectors: true,
    isPublic: true,
  },
};

export function evaluateQuotaUsage(used: number, limit: number): {
  used: number;
  limit: number;
  isUnlimited: boolean;
  exceeded: boolean;
  utilizationPct: number;
} {
  if (limit < 0) {
    return { used, limit, isUnlimited: true, exceeded: false, utilizationPct: 0 };
  }
  const utilizationPct =
    limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 100;
  return {
    used,
    limit,
    isUnlimited: false,
    exceeded: used >= limit,
    utilizationPct,
  };
}
