import { z } from 'zod';

/**
 * Business Templates pre-configure toggleable modules when creating a fresh business.
 * Every flag can be toggled ON/OFF later without losing historical records.
 */
export const BUSINESS_TEMPLATE_KEYS = [
  'ECOMMERCE_D2C',
  'MANUFACTURING_ECOMMERCE',
  'FOOD_PERISHABLE_MFG',
  'CUSTOM_MTO_B2B',
  'WHOLESALE_IMPORT',
  'SERVICE_AGENCY',
] as const;

export type BusinessTemplateKey = (typeof BUSINESS_TEMPLATE_KEYS)[number];

export const BusinessFeatureFlagsSchema = z.object({
  manufacturing: z.boolean(),
  fefoExpiry: z.boolean(),
  mtoJobs: z.boolean(),
  courierCod: z.boolean(),
  offlinePos: z.boolean(),
  b2bDealers: z.boolean(),
  landedCost: z.boolean(),
  autoDeductOnCourierBooking: z.boolean(),
});

export type BusinessFeatureFlags = z.infer<typeof BusinessFeatureFlagsSchema>;

export interface BusinessTemplateDefinition {
  key: BusinessTemplateKey;
  label: string;
  tagline: string;
  exampleUseCases: string;
  defaultFlags: BusinessFeatureFlags;
}

export const BUSINESS_TEMPLATES: Record<
  BusinessTemplateKey,
  BusinessTemplateDefinition
> = {
  ECOMMERCE_D2C: {
    key: 'ECOMMERCE_D2C',
    label: 'D2C E-Commerce & Retail',
    tagline: 'Multi-variant online + offline store with couriers, fraud checks & ad ROI',
    exampleUseCases: 'Apparel, fashion, sarees, gifts, books, herbal & consumer D2C brands',
    defaultFlags: {
      manufacturing: false,
      fefoExpiry: false,
      mtoJobs: false,
      courierCod: true,
      offlinePos: true,
      b2bDealers: false,
      landedCost: false,
      autoDeductOnCourierBooking: false,
    },
  },
  MANUFACTURING_ECOMMERCE: {
    key: 'MANUFACTURING_ECOMMERCE',
    label: 'Manufacturing + D2C E-Commerce',
    tagline: 'In-house BOM factory production, piece-rate labour, stock & COD sales',
    exampleUseCases: 'Agro machinery, hardware fabrication, own-factory consumer brands',
    defaultFlags: {
      manufacturing: true,
      fefoExpiry: false,
      mtoJobs: false,
      courierCod: true,
      offlinePos: true,
      b2bDealers: true,
      landedCost: false,
      autoDeductOnCourierBooking: false,
    },
  },
  FOOD_PERISHABLE_MFG: {
    key: 'FOOD_PERISHABLE_MFG',
    label: 'Perishable Food Manufacturing & POS',
    tagline: 'Versioned recipes, scrap loss %, FEFO expiry lots, POS & distribution',
    exampleUseCases: 'Snacks, organic food, packaged FMCG, herbal products with expiry dates',
    defaultFlags: {
      manufacturing: true,
      fefoExpiry: true,
      mtoJobs: false,
      courierCod: true,
      offlinePos: true,
      b2bDealers: true,
      landedCost: false,
      autoDeductOnCourierBooking: false,
    },
  },
  CUSTOM_MTO_B2B: {
    key: 'CUSTOM_MTO_B2B',
    label: 'Custom Make-to-Order + B2B Dealers',
    tagline: 'Per-order custom fabrication tickets, artwork specs & dealer credit ledgers',
    exampleUseCases: 'Laser-cut number plates, custom signage, print-on-demand & dealer networks',
    defaultFlags: {
      manufacturing: true,
      fefoExpiry: false,
      mtoJobs: true,
      courierCod: true,
      offlinePos: true,
      b2bDealers: true,
      landedCost: false,
      autoDeductOnCourierBooking: false,
    },
  },
  WHOLESALE_IMPORT: {
    key: 'WHOLESALE_IMPORT',
    label: 'Wholesale & Cross-Border Import',
    tagline: 'Foreign-currency procurement, freight/customs landed costing & B2B sales',
    exampleUseCases: 'China 1688 sourcing, wholesale importers, B2B distributors',
    defaultFlags: {
      manufacturing: false,
      fefoExpiry: false,
      mtoJobs: false,
      courierCod: true,
      offlinePos: true,
      b2bDealers: true,
      landedCost: true,
      autoDeductOnCourierBooking: false,
    },
  },
  SERVICE_AGENCY: {
    key: 'SERVICE_AGENCY',
    label: 'Service & Operations Business',
    tagline: 'Service bookings, expenses, payroll & clean P&L without warehouse clutter',
    exampleUseCases: 'Cleaning services, maintenance teams, agencies & digital services',
    defaultFlags: {
      manufacturing: false,
      fefoExpiry: false,
      mtoJobs: false,
      courierCod: false,
      offlinePos: true,
      b2bDealers: false,
      landedCost: false,
      autoDeductOnCourierBooking: false,
    },
  },
};

export type AccountCategoryType =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'REVENUE'
  | 'COGS'
  | 'EXPENSE';

export interface ChartOfAccountSeed {
  code: string;
  name: string;
  type: AccountCategoryType;
  subType: string;
  isSystem: boolean;
}

/**
 * Standard Bangladesh SME E-Commerce & Manufacturing Chart of Accounts.
 * Atomically seeded inside every newly created business workspace.
 */
export const DEFAULT_BD_CHART_OF_ACCOUNTS: ReadonlyArray<ChartOfAccountSeed> = [
  // Assets (1xxx)
  { code: '1000', name: 'Cash in Hand', type: 'ASSET', subType: 'CASH', isSystem: true },
  { code: '1010', name: 'Bank Accounts', type: 'ASSET', subType: 'BANK', isSystem: true },
  { code: '1020', name: 'MFS & Payment Gateway Clearing (bKash/Nagad/EPS)', type: 'ASSET', subType: 'MFS_CLEARING', isSystem: true },
  { code: '1030', name: 'CAPEX Sinking Fund / Cash Reserve', type: 'ASSET', subType: 'BANK', isSystem: true },
  { code: '1100', name: 'Courier COD Receivable', type: 'ASSET', subType: 'COURIER_RECEIVABLE', isSystem: true },
  { code: '1110', name: 'Customer & B2B Dealer Receivable', type: 'ASSET', subType: 'ACCOUNTS_RECEIVABLE', isSystem: true },
  { code: '1130', name: 'Employee Salary Advances Receivable', type: 'ASSET', subType: 'EMPLOYEE_ADVANCE', isSystem: true },
  { code: '1200', name: 'Raw Material Inventory', type: 'ASSET', subType: 'INVENTORY_RAW', isSystem: true },
  { code: '1210', name: 'Work-in-Progress (WIP) Inventory', type: 'ASSET', subType: 'INVENTORY_WIP', isSystem: true },
  { code: '1220', name: 'Finished Goods Inventory', type: 'ASSET', subType: 'INVENTORY_FINISHED', isSystem: true },
  { code: '1230', name: 'Packaging Materials Inventory', type: 'ASSET', subType: 'INVENTORY_PACKAGING', isSystem: true },
  { code: '1240', name: 'Goods in Transit (Courier Shipments)', type: 'ASSET', subType: 'INVENTORY_TRANSIT', isSystem: true },
  { code: '1250', name: 'Factory Consumables & Gas Inventory', type: 'ASSET', subType: 'INVENTORY_CONSUMABLE', isSystem: true },
  { code: '1260', name: 'Machine Spare Parts Inventory', type: 'ASSET', subType: 'INVENTORY_SPARE', isSystem: true },
  { code: '1500', name: 'Factory Machinery & Fixed Assets', type: 'ASSET', subType: 'FIXED_ASSET', isSystem: true },
  { code: '1510', name: 'Accumulated Depreciation', type: 'ASSET', subType: 'CONTRA_ASSET', isSystem: true },

  // Liabilities (2xxx)
  { code: '2000', name: 'Supplier Accounts Payable', type: 'LIABILITY', subType: 'ACCOUNTS_PAYABLE', isSystem: true },
  { code: '2100', name: 'Employee Salary & Wage Payable', type: 'LIABILITY', subType: 'SALARY_PAYABLE', isSystem: true },
  { code: '2200', name: 'Customer Advance Deposits', type: 'LIABILITY', subType: 'UNEARNED_REVENUE', isSystem: true },
  { code: '2300', name: 'VAT & Tax Payable', type: 'LIABILITY', subType: 'TAX_PAYABLE', isSystem: true },
  { code: '2400', name: 'Business Loans Payable', type: 'LIABILITY', subType: 'LOAN', isSystem: true },

  // Equity (3xxx)
  { code: '3000', name: 'Owner Capital Investment', type: 'EQUITY', subType: 'CAPITAL', isSystem: true },
  { code: '3100', name: 'Owner Drawings / Withdrawals', type: 'EQUITY', subType: 'DRAWINGS', isSystem: true },
  { code: '3200', name: 'Retained Earnings', type: 'EQUITY', subType: 'RETAINED_EARNINGS', isSystem: true },

  // Revenue (4xxx)
  { code: '4000', name: 'Online E-Commerce Sales Revenue', type: 'REVENUE', subType: 'ONLINE_SALES', isSystem: true },
  { code: '4010', name: 'Offline Showroom & POS Sales Revenue', type: 'REVENUE', subType: 'OFFLINE_SALES', isSystem: true },
  { code: '4015', name: 'Sheet & Raw Material Direct Sales Revenue', type: 'REVENUE', subType: 'MATERIAL_SALES', isSystem: true },
  { code: '4020', name: 'Wholesale & B2B Dealer Sales Revenue', type: 'REVENUE', subType: 'WHOLESALE_SALES', isSystem: true },
  { code: '4030', name: 'Delivery Charge Collected', type: 'REVENUE', subType: 'SHIPPING_INCOME', isSystem: true },
  { code: '4040', name: 'Scrap & Wastage Recovery Revenue', type: 'REVENUE', subType: 'SCRAP_RECOVERY', isSystem: true },
  { code: '4050', name: 'Laser Cutting & Custom Fabrication Service Revenue', type: 'REVENUE', subType: 'SERVICE_REVENUE', isSystem: true },
  { code: '4100', name: 'Sales Discounts & Allowances', type: 'REVENUE', subType: 'CONTRA_REVENUE', isSystem: true },

  // Cost of Goods Sold (5xxx)
  { code: '5000', name: 'Cost of Goods Sold (Historical Batch COGS)', type: 'COGS', subType: 'PRODUCT_COGS', isSystem: true },
  { code: '5010', name: 'Packaging Consumption Cost', type: 'COGS', subType: 'PACKAGING_COST', isSystem: true },
  { code: '5100', name: 'Courier Delivery & COD Charges', type: 'COGS', subType: 'LOGISTICS_FEE', isSystem: true },
  { code: '5110', name: 'Courier Return & RTO Fees', type: 'COGS', subType: 'RETURN_FEE', isSystem: true },
  { code: '5120', name: 'Payment Gateway & MFS Fees', type: 'COGS', subType: 'GATEWAY_FEE', isSystem: true },
  { code: '5200', name: 'Damaged, Expired & Scrap Inventory Write-Off', type: 'COGS', subType: 'DAMAGE_LOSS', isSystem: true },

  // Operating Expenses (6xxx)
  { code: '6000', name: 'Digital Marketing & Ad Spend', type: 'EXPENSE', subType: 'MARKETING', isSystem: true },
  { code: '6100', name: 'Building Rent & Utilities', type: 'EXPENSE', subType: 'RENT_UTILITIES', isSystem: true },
  { code: '6190', name: 'Factory Overhead Absorbed (Contra-Expense)', type: 'EXPENSE', subType: 'OVERHEAD_ABSORBED', isSystem: true },
  { code: '6200', name: 'Staff Salaries, Overtime & Commissions', type: 'EXPENSE', subType: 'PAYROLL', isSystem: true },
  { code: '6290', name: 'Factory Direct Labour Absorbed (Contra-Expense)', type: 'EXPENSE', subType: 'LABOUR_ABSORBED', isSystem: true },
  { code: '6300', name: 'Call Center, SMS & Communication', type: 'EXPENSE', subType: 'COMMUNICATION', isSystem: true },
  { code: '6400', name: 'Software, Hosting & Technology', type: 'EXPENSE', subType: 'TECHNOLOGY', isSystem: true },
  { code: '6500', name: 'Machine Maintenance & Repair', type: 'EXPENSE', subType: 'MAINTENANCE', isSystem: true },
  { code: '6600', name: 'Depreciation Expense', type: 'EXPENSE', subType: 'DEPRECIATION', isSystem: true },
  { code: '6800', name: 'Loan Interest & Finance Cost', type: 'EXPENSE', subType: 'FINANCE_COST', isSystem: true },
  { code: '6900', name: 'Miscellaneous & Other Losses', type: 'EXPENSE', subType: 'OTHER', isSystem: true },
];
