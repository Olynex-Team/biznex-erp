export interface Messages {
  brand: {
    name: string;
    tagline: string;
  };
  common: {
    searchPlaceholder: string;
    quickSearchShortcut: string;
    exportCsv: string;
    exportExcel: string;
    save: string;
    cancel: string;
    close: string;
    delete: string;
    edit: string;
    create: string;
    filter: string;
    all: string;
    loading: string;
    noData: string;
    actions: string;
    status: string;
    total: string;
    confirm: string;
  };
  nav: {
    motherDashboard: string;
    unifiedOrders: string;
    motherCustomers: string;
    createBusiness: string;
    hqExpenses: string;
    billing: string;
    masterFraud: string;
    userManagement: string;
    profitSimulator: string;
    signOut: string;
  };
  workspaceGroups: {
    commerce: string;
    supplyChain: string;
    factoryWorkforce: string;
    financeAnalytics: string;
  };
  workspaceNav: {
    overview: string;
    dailyOperations: string;
    orders: string;
    customers: string;
    offlinePos: string;
    catalog: string;
    inventory: string;
    couriers: string;
    coupons: string;
    smsAutomation: string;
    adSpend: string;
    profitability: string;
    expenses: string;
    production: string;
    mtoJobs: string;
    procurement: string;
    workforce: string;
    b2bDealers: string;
    accounting: string;
    integrations: string;
    settings: string;
  };
  mother: {
    title: string;
    subtitle: string;
    consolidatedRevenue: string;
    groupNetProfit: string;
    cashBridge: string;
    activeFootprint: string;
    revenueVsExpensesChart: string;
    businessComparison: string;
    orderFunnel: string;
    workspacesHeading: string;
    auditTrail: string;
  };
  orders: {
    title: string;
    subtitle: string;
    manualOrder: string;
    abandonedRecovery: string;
    bulkConfirm: string;
    bulkDispatch: string;
    bulkPrintStickers: string;
    warehousePicklist: string;
    customer360: string;
    editOrder: string;
    syncAllCouriers: string;
    batchFraudCheck: string;
    confirmAndBook: string;
    cancelReasonTitle: string;
    opsInsights: string;
  };
  pos: {
    title: string;
    scanPlaceholder: string;
    holdCart: string;
    heldCarts: string;
    completeSale: string;
    cashReceived: string;
    changeDue: string;
  };
  notifications: {
    title: string;
    allClear: string;
  };
}

export const enMessages: Messages = {
  brand: {
    name: 'Biznex ERP',
    tagline: 'From Raw Materials to Real Profit',
  },
  common: {
    searchPlaceholder: 'Search orders, SKUs, phones, modules...',
    quickSearchShortcut: 'Search',
    exportCsv: 'Export CSV',
    exportExcel: 'Export Excel',
    save: 'Save Changes',
    cancel: 'Cancel',
    close: 'Close',
    delete: 'Delete',
    edit: 'Edit',
    create: 'Create',
    filter: 'Filter',
    all: 'All',
    loading: 'Loading...',
    noData: 'No records found',
    actions: 'Actions',
    status: 'Status',
    total: 'Total',
    confirm: 'Confirm',
  },
  nav: {
    motherDashboard: 'Mother Dashboard',
    unifiedOrders: 'All-Businesses Orders',
    motherCustomers: 'All Customers CRM',
    createBusiness: 'Create Business',
    hqExpenses: 'Mother HQ Expenses',
    billing: 'SaaS Plans & Devices',
    masterFraud: 'Master Fraud List',
    userManagement: 'Users & Roles',
    profitSimulator: 'Profit Simulator',
    signOut: 'Sign Out',
  },
  workspaceGroups: {
    commerce: 'Commerce & Dispatch',
    supplyChain: 'Catalog & Supply Chain',
    factoryWorkforce: 'Factory, MTO & Workforce',
    financeAnalytics: 'Finance, BI & Settings',
  },
  workspaceNav: {
    overview: 'Business Overview',
    dailyOperations: 'Daily Operations Hub',
    orders: 'Orders & Fraud',
    customers: 'Customers CRM',
    offlinePos: 'Offline Quick POS',
    catalog: 'Catalog & Bundles',
    inventory: 'Stock & Warehouses',
    couriers: 'Couriers & COD',
    coupons: 'Coupons & Promos',
    smsAutomation: 'SMS Automation',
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
  mother: {
    title: 'Mother Command Center',
    subtitle: 'Consolidated Multi-Business Holding BI & Portfolio Control',
    consolidatedRevenue: 'Consolidated Revenue',
    groupNetProfit: 'Group Net Profit (After HQ)',
    cashBridge: 'Cash Bridge & Receivables',
    activeFootprint: 'Active Footprint',
    revenueVsExpensesChart: 'Revenue vs. Costs & Net Profit Trend',
    businessComparison: 'Business Revenue & Net Profit Comparison',
    orderFunnel: 'Consolidated Omnichannel Order Funnel',
    workspacesHeading: 'Business Workspaces & Leaderboard',
    auditTrail: 'Security & System Audit Log',
  },
  orders: {
    title: 'Omnichannel Order Desk & Fraud Guard',
    subtitle: 'High-velocity moderator verification, BDCourier risk scoring & batch dispatch',
    manualOrder: 'New Manual Order',
    abandonedRecovery: 'Abandoned Recovery',
    bulkConfirm: 'Bulk Confirm',
    bulkDispatch: 'Bulk Dispatch',
    bulkPrintStickers: '4×6 Stickers',
    warehousePicklist: 'Picklist',
    customer360: 'Customer 360 & Fraud',
    editOrder: 'Edit & Upsell',
    syncAllCouriers: 'Sync All Couriers',
    batchFraudCheck: 'Batch Fraud Check',
    confirmAndBook: 'Confirm & Book',
    cancelReasonTitle: 'Select Cancellation Reason',
    opsInsights: 'Ops & Cancel Insights',
  },
  pos: {
    title: 'Offline Quick POS Counter',
    scanPlaceholder: 'Scan barcode or search SKU / product (F2)...',
    holdCart: 'Hold Cart (F4)',
    heldCarts: 'Held Carts',
    completeSale: 'Complete Sale & Print (F9)',
    cashReceived: 'Cash Received (৳)',
    changeDue: 'Change Due',
  },
  notifications: {
    title: 'Action Alerts',
    allClear: 'All operations clear — no urgent bottlenecks',
  },
};

export function getMessages(_locale: 'en' = 'en'): Messages {
  return enMessages;
}
