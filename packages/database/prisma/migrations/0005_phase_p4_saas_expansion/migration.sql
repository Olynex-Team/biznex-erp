-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "mushakIssuedAt" TIMESTAMP(3),
ADD COLUMN     "mushakNumber" TEXT,
ADD COLUMN     "taxableValuePoisha" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "vatAmountPoisha" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "vatMode" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "vatRatePct" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "VatChallan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT,
    "challanNumber" TEXT NOT NULL,
    "periodMonth" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sellerName" TEXT NOT NULL,
    "sellerBin" TEXT NOT NULL DEFAULT '',
    "sellerAddress" TEXT NOT NULL DEFAULT '',
    "buyerName" TEXT NOT NULL,
    "buyerPhone" TEXT,
    "buyerBin" TEXT,
    "buyerAddress" TEXT,
    "vehicleNumber" TEXT,
    "vatMode" TEXT NOT NULL DEFAULT 'INCLUSIVE',
    "vatRatePct" DOUBLE PRECISION NOT NULL DEFAULT 15,
    "taxableValuePoisha" BIGINT NOT NULL,
    "sdAmountPoisha" BIGINT NOT NULL DEFAULT 0,
    "vatAmountPoisha" BIGINT NOT NULL,
    "grossTotalPoisha" BIGINT NOT NULL,
    "itemsJson" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "journalEntryId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VatChallan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VatTreasuryPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "periodMonth" TEXT NOT NULL,
    "challanCode" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountPoisha" BIGINT NOT NULL,
    "paymentAccountCode" TEXT NOT NULL DEFAULT '1010',
    "note" TEXT,
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VatTreasuryPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingWebhookEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "provider" "BillingProvider" NOT NULL,
    "externalEventId" TEXT NOT NULL,
    "invoiceNumber" TEXT,
    "gatewayTrxId" TEXT,
    "eventType" TEXT NOT NULL,
    "signatureValid" BOOLEAN NOT NULL DEFAULT false,
    "processingStatus" TEXT NOT NULL DEFAULT 'RECEIVED',
    "summaryMessage" TEXT,
    "payloadJson" JSONB NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VatChallan_orderId_key" ON "VatChallan"("orderId");

-- CreateIndex
CREATE INDEX "VatChallan_organizationId_businessId_periodMonth_idx" ON "VatChallan"("organizationId", "businessId", "periodMonth");

-- CreateIndex
CREATE INDEX "VatChallan_businessId_issuedAt_idx" ON "VatChallan"("businessId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VatChallan_businessId_challanNumber_key" ON "VatChallan"("businessId", "challanNumber");

-- CreateIndex
CREATE INDEX "VatTreasuryPayment_organizationId_businessId_periodMonth_idx" ON "VatTreasuryPayment"("organizationId", "businessId", "periodMonth");

-- CreateIndex
CREATE UNIQUE INDEX "BillingWebhookEvent_externalEventId_key" ON "BillingWebhookEvent"("externalEventId");

-- CreateIndex
CREATE INDEX "BillingWebhookEvent_organizationId_createdAt_idx" ON "BillingWebhookEvent"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "BillingWebhookEvent_provider_invoiceNumber_idx" ON "BillingWebhookEvent"("provider", "invoiceNumber");

-- AddForeignKey
ALTER TABLE "VatChallan" ADD CONSTRAINT "VatChallan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatChallan" ADD CONSTRAINT "VatChallan_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatChallan" ADD CONSTRAINT "VatChallan_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatChallan" ADD CONSTRAINT "VatChallan_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatTreasuryPayment" ADD CONSTRAINT "VatTreasuryPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatTreasuryPayment" ADD CONSTRAINT "VatTreasuryPayment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VatTreasuryPayment" ADD CONSTRAINT "VatTreasuryPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingWebhookEvent" ADD CONSTRAINT "BillingWebhookEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- P4 POSTGRESQL ROW-LEVEL SECURITY (RLS) BY organizationId
-- Transaction-local PgBouncer-safe tenant isolation (`app.current_organization_id`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.biznex_current_org_id()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_organization_id', true), '');
$$;

DO $$
DECLARE
  tbl record;
BEGIN
  FOR tbl IN
    SELECT DISTINCT c.table_name
    FROM information_schema.columns c
    JOIN pg_tables t
      ON t.schemaname = c.table_schema
     AND t.tablename = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'organizationId'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.table_name);
    EXECUTE format('DROP POLICY IF EXISTS biznex_tenant_isolation ON public.%I;', tbl.table_name);
    EXECUTE format(
      'CREATE POLICY biznex_tenant_isolation ON public.%I
         USING (
           public.biznex_current_org_id() IS NULL
           OR "organizationId" = public.biznex_current_org_id()
         )
         WITH CHECK (
           public.biznex_current_org_id() IS NULL
           OR "organizationId" = public.biznex_current_org_id()
         );',
      tbl.table_name
    );
  END LOOP;
END
$$;
