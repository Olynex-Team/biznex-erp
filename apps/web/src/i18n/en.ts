/**
 * Centralized i18n dictionary (English primary, structured for clean future Bangla toggle).
 */
export const enMessages = {
  brand: {
    name: 'Biznex ERP',
    tagline: 'From Raw Materials to Real Profit',
  },
  nav: {
    motherDashboard: 'Mother Dashboard',
    createBusiness: 'Create Business',
    hqExpenses: 'Mother HQ Expenses',
    billing: 'SaaS Plans & Devices',
    masterFraud: 'Master Fraud List',
    userManagement: 'Users & Roles',
    profitSimulator: 'Profit Simulator',
    signOut: 'Sign Out',
  },
  workspaceNav: {
    overview: 'Business Overview',
    orders: 'Orders & Fraud',
    offlinePos: 'Offline Quick POS',
    catalog: 'Catalog & Bundles',
    inventory: 'Stock Ledger',
    couriers: 'Couriers & COD',
    adSpend: 'Ad Spend & ROAS',
    profitability: 'Real Profit Engine',
    expenses: 'Rent & Expenses',
    production: 'Production & BOM',
    mtoJobs: 'Custom MTO Jobs',
    procurement: 'Procurement & GRN',
    workforce: 'Workforce & Payroll',
    b2bDealers: 'B2B Dealers',
    accounting: 'Double-Entry Ledger',
    integrations: 'Vault & Websites',
    settings: 'Modules & Settings',
  },
} as const;

export type Messages = typeof enMessages;

export function getMessages(_locale: 'en' = 'en'): Messages {
  return enMessages;
}
