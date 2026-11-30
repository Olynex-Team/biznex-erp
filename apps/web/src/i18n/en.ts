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
    masterFraud: 'Master Fraud List',
    userManagement: 'Users & Roles',
    profitSimulator: 'Profit Simulator',
    signOut: 'Sign Out',
  },
  workspaceNav: {
    overview: 'Business Overview',
    orders: 'Orders & Fraud (Phase 1)',
    offlinePos: 'Offline Quick POS (Phase 1)',
    couriers: 'Couriers & COD (Phase 1)',
    inventory: 'Stock Ledger (Phase 1)',
    production: 'Production & BOM (Phase 2)',
    mtoJobs: 'Custom MTO Jobs (Phase 2)',
    b2bDealers: 'B2B Dealers (Phase 3)',
    procurement: 'Purchase & Landed Cost (Phase 2)',
    adSpend: 'Ad Spend & ROI (Phase 1)',
    accounting: 'Double-Entry Ledger',
    fraudBlacklist: 'Fraud Blacklist',
    integrations: 'Website & Courier Vault',
    settings: 'Modules & Settings',
  },
} as const;

export type Messages = typeof enMessages;

export function getMessages(_locale: 'en' = 'en'): Messages {
  return enMessages;
}
