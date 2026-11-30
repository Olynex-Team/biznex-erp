# Biznex ERP — System Architecture & Accounting Invariants

## 1. 3-Tier Multi-Tenant Isolation

Every operational table carries `organizationId` and `businessId` (where `businessId` is nullable only for Mother HQ group expenses or Global Master Fraud Blacklist records):

- **Tier 1 (`Organization`)**: Mother Company today; isolated SaaS tenant tomorrow.
- **Tier 2 (`Business`)**: Fresh, completely isolated workspace provisioned dynamically from the Mother Dashboard with its own default warehouse, 37-account Bangladesh Chart of Accounts, encrypted courier/gateway credentials, Website Connector keys, and live module feature flags (`manufacturing`, `fefoExpiry`, `mtoJobs`, `courierCod`, `offlinePos`, `b2bDealers`, `landedCost`, `autoDeductOnCourierBooking`).
- **Tier 3 (Domain Ledgers)**: Isolated operational, inventory, and double-entry financial records scoped to `businessId`.

## 2. Core Non-Negotiable Engineering Invariants

1. **Integer Poisha (`BIGINT`)**: All monetary amounts are stored as integer poisha (`100 poisha = 1 BDT`). Zero floating-point math.
2. **Balanced Double-Entry Ledger**: Every `JournalEntry` validates `SUM(debitPoisha) === SUM(creditPoisha) > 0` inside a PostgreSQL transaction via `assertBalancedJournalLines()`.
3. **Append-Only Ledgers**: Neither `JournalEntry` nor future `StockMovement` rows are mutated or deleted; corrections post explicit reversal entries.
4. **Encrypted Credential Vault**: Per-business Steadfast, Pathao, RedX, BDCourier, SMS, and payment gateway credentials are encrypted at rest with **AES-256-GCM** using `CREDENTIAL_ENCRYPTION_KEY`.
5. **API-First Web + Future Android APK**: All API endpoints live under `/api/v1/*` with Swagger OpenAPI docs at `/api/docs` and stateless JWT Access (15m) + Rotating Refresh Token sessions supporting `WEB`, `ANDROID`, and `IOS` device types.
6. **Per-Business + Mother Master Fraud Blacklist**: Normalized 11-digit BD phone numbers (`01XXXXXXXXX`, Bangla numeral normalization built in) are checked against both the business blacklist and the organization-wide Mother Master Fraud list.

## 3. Double-Entry Auto-Posting Matrix (Reference for Phase 1–3)

| Business Event | Debit Account | Credit Account |
| :--- | :--- | :--- |
| Online Order Delivered (COD) | `1100` Courier COD Receivable (+ `1020` MFS if advance) | `4000` Online Sales Revenue (+ `4030` Delivery Charge) |
| Online Order Delivered (COGS) | `5000` Historical Batch COGS | `1220` Finished Goods Inventory |
| Courier Delivery & COD Fees | `5100` Courier Delivery & COD Charges | `1100` Courier COD Receivable |
| Courier Payout Settled | `1010` Bank Accounts (or `1000` Cash) | `1100` Courier COD Receivable |
| Offline Quick POS Sale | `1000` Cash / `1020` MFS / `1010` Bank / `1110` AR | `4010` Offline POS Sales Revenue |
| Courier Return Fee | `5110` Courier Return & RTO Fees | `1100` Courier COD Receivable |
| Return Inspection (Restockable) | `1220` Finished Goods Inventory | `5000` Historical Batch COGS |
| Return Inspection (Damaged/Wastage) | `5200` Damaged/Expired Write-Off | `5000` Historical Batch COGS |
| Per-Business Building Rent / Expense | `6100` Building Rent & Utilities (or Expense `6xxx`) | `1000` Cash / `1010` Bank / `1020` MFS |
| Manual Ad Spend (BDT or USD × Rate) | `6000` Digital Marketing & Ad Spend | `1010` Bank / `1020` MFS / `1000` Cash |
