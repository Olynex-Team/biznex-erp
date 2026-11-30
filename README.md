# Biznex ERP — Unified Multi-Business E-Commerce & Manufacturing ERP

> **From Raw Materials to Real Profit — Across Every Business.**

A multi-tenant, SaaS-ready **Turborepo + pnpm** modular monolith engineered for Bangladeshi multi-brand e-commerce, offline POS/showroom, and manufacturing operations.

## Architecture Overview

| Workspace | Package | Tech Stack | Role |
| :--- | :--- | :--- | :--- |
| `apps/web` | `@biznex/web` | Next.js 16 + React 19 + Tailwind CSS v4 | Responsive Web Dashboard (Mother Dashboard + Dynamic Business Workspaces; no PWA; i18n-ready English UI + Bangla Unicode) |
| `apps/api` | `@biznex/api` | NestJS 11 + OpenAPI/Swagger | Multi-tenant REST API (`/api/v1/*`, Swagger at `/api/docs`), stateless JWT + rotating Refresh Tokens + 2FA ready for Web & future Flutter/RN Android APK |
| `apps/worker` | `@biznex/worker` | NestJS + BullMQ + Redis | Async background jobs (BDCourier fraud checks, Steadfast/Pathao/RedX sync, HMAC webhook delivery, report exports) |
| `packages/database` | `@biznex/database` | Prisma 7 + `@prisma/adapter-pg` + Supabase PostgreSQL | Multi-tenant schema (`Organization` → `Business`), integer-poisha `BIGINT` Double-Entry Ledger, encrypted Credential Vault, Fraud Blacklist, Audit Log |
| `packages/shared` | `@biznex/shared` | TypeScript + Zod | Exact integer-poisha math, 6 Business Templates, 37-account BD Chart of Accounts, 10 RBAC role presets, Profit Calculator, BD phone normalizer |
| `packages/connector-sdk` | `@biznex/connector-sdk` | TypeScript (zero-dep) | Drop-in SDK (`@biznex/connector-sdk`) to connect external websites + HMAC-SHA256 webhook verifier |

## Phase 0 Capabilities Included

- **Fresh Multi-Business Provisioning**: Starts with zero hardcoded businesses. Super Admin creates isolated businesses from the dashboard using 6 Business Templates (`D2C E-Commerce`, `Manufacturing + D2C`, `Perishable Food Mfg`, `Custom MTO + B2B`, `Wholesale & Import`, `Service`). Every new business atomically seeds its default warehouse, 37-account Bangladesh Chart of Accounts, and optional Website Connector API key/HMAC secret.
- **Live Module Feature Toggles**: Toggle `manufacturing`, `fefoExpiry`, `mtoJobs`, `courierCod`, `offlinePos`, `b2bDealers`, `landedCost`, and `autoDeductOnCourierBooking` ON/OFF per business without data loss.
- **Auto Double-Entry Accounting Engine (Day 1)**: Integer poisha (`100 poisha = 1 BDT`) ledger enforcing `SUM(debit) === SUM(credit)` on every journal entry, with live Chart of Accounts balances and real-time Trial Balance.
- **Per-Business + Mother Master Fraud Blacklist**: Normalized BD phone/IP blocking (`01XXXXXXXXX`, supports Bangla numerals) scoped per business and aggregated across the entire organization on the Mother Dashboard.
- **Encrypted Credential Vault**: AES-256-GCM at-rest encryption for Steadfast, Pathao, RedX, BDCourier, SMS, and payment gateway keys per business.
- **Single-Login Multi-Business Staff RBAC**: Centralized User Management assigning per-business roles (`SUPER_ADMIN`, `BUSINESS_MANAGER`, `ACCOUNTANT`, `SALES_MODERATOR`, etc.) + TOTP 2FA + instant session revocation.

## Quick Start (Local Development)

1. **Copy environment template & set Supabase PostgreSQL URLs:**
   ```bash
   cp .env.example .env
   ```
   Fill in `DATABASE_URL` (Supabase Transaction Pooler port `6543`) and `DIRECT_URL` (Supabase Direct port `5432`), plus strong `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and 64-hex-char `CREDENTIAL_ENCRYPTION_KEY`.

2. **Install dependencies:**
   ```bash
   pnpm install
   ```

3. **Start local Redis (for BullMQ worker):**
   ```bash
   pnpm docker:redis
   ```

4. **Push Prisma schema to Supabase PostgreSQL & bootstrap Super Admin:**
   ```bash
   pnpm db:push
   pnpm db:seed
   ```

5. **Run all services (`web` on `:3000`, `api` on `:4000`, `worker`):**
   ```bash
   pnpm dev
   ```
   - Web Dashboard: `http://localhost:3000`
   - REST API Base: `http://localhost:4000/api/v1`
   - Swagger OpenAPI Docs: `http://localhost:4000/api/docs`

## VPS Deployment (Docker)

```bash
pnpm docker:up
```
