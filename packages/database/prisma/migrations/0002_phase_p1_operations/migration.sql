-- CreateEnum
CREATE TYPE "SheetRemnantStatus" AS ENUM ('AVAILABLE', 'CONSUMED', 'SCRAPPED');

-- CreateEnum
CREATE TYPE "CustomerMaterialStatus" AS ENUM ('IN_CUSTODY', 'PARTIAL_USED', 'CONSUMED', 'RETURNED');

-- CreateEnum
CREATE TYPE "CustomerMaterialMoveType" AS ENUM ('IN_RECEIPT', 'OUT_CUT', 'OUT_RETURN', 'SCRAP');

-- AlterTable
ALTER TABLE "CapexRecoveryAllocation" ADD COLUMN     "transferJournalEntryId" TEXT;

-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN     "disposalJournalEntryId" TEXT,
ADD COLUMN     "disposalProceedsPoisha" BIGINT,
ADD COLUMN     "disposedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MtoJobTicket" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "paidPoisha" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "parentOrderId" TEXT;

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "normalizedPhone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "district" TEXT,
    "upazila" TEXT,
    "creditLimitPoisha" BIGINT NOT NULL DEFAULT 0,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderRefund" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "refundDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountPoisha" BIGINT NOT NULL,
    "paymentAccountCode" TEXT NOT NULL DEFAULT '1020',
    "reason" TEXT NOT NULL,
    "referenceNo" TEXT,
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetRemnant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "sourceVariantId" TEXT,
    "remnantCode" TEXT NOT NULL,
    "materialLabel" TEXT NOT NULL,
    "thicknessMm" DOUBLE PRECISION,
    "widthInch" DOUBLE PRECISION NOT NULL,
    "heightInch" DOUBLE PRECISION NOT NULL,
    "areaSqFt" DOUBLE PRECISION NOT NULL,
    "estimatedCostPoisha" BIGINT NOT NULL DEFAULT 0,
    "status" "SheetRemnantStatus" NOT NULL DEFAULT 'AVAILABLE',
    "consumedByJobId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SheetRemnant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerMaterialLot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "lotCode" TEXT NOT NULL,
    "materialDescription" TEXT NOT NULL,
    "thicknessMm" DOUBLE PRECISION,
    "sheetCount" INTEGER NOT NULL DEFAULT 1,
    "totalAreaSqFt" DOUBLE PRECISION NOT NULL,
    "remainingAreaSqFt" DOUBLE PRECISION NOT NULL,
    "status" "CustomerMaterialStatus" NOT NULL DEFAULT 'IN_CUSTODY',
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerMaterialLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerMaterialMovement" (
    "id" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "type" "CustomerMaterialMoveType" NOT NULL,
    "areaSqFt" DOUBLE PRECISION NOT NULL,
    "mtoJobTicketId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerMaterialMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MtoJobPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "mtoJobTicketId" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "amountPoisha" BIGINT NOT NULL,
    "paymentAccountCode" TEXT NOT NULL DEFAULT '1000',
    "referenceNo" TEXT,
    "note" TEXT,
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MtoJobPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetMaintenanceLog" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "fixedAssetId" TEXT NOT NULL,
    "maintenanceDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT NOT NULL,
    "costPoisha" BIGINT NOT NULL DEFAULT 0,
    "vendorName" TEXT,
    "paymentAccountCode" TEXT NOT NULL DEFAULT '1000',
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetMaintenanceLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalSkuMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "connectorId" TEXT,
    "externalSku" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExternalSkuMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Customer_organizationId_businessId_isActive_idx" ON "Customer"("organizationId", "businessId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_businessId_normalizedPhone_key" ON "Customer"("businessId", "normalizedPhone");

-- CreateIndex
CREATE INDEX "OrderRefund_organizationId_businessId_refundDate_idx" ON "OrderRefund"("organizationId", "businessId", "refundDate");

-- CreateIndex
CREATE INDEX "OrderRefund_orderId_idx" ON "OrderRefund"("orderId");

-- CreateIndex
CREATE INDEX "SheetRemnant_organizationId_businessId_status_idx" ON "SheetRemnant"("organizationId", "businessId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SheetRemnant_businessId_remnantCode_key" ON "SheetRemnant"("businessId", "remnantCode");

-- CreateIndex
CREATE INDEX "CustomerMaterialLot_organizationId_businessId_status_idx" ON "CustomerMaterialLot"("organizationId", "businessId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerMaterialLot_businessId_lotCode_key" ON "CustomerMaterialLot"("businessId", "lotCode");

-- CreateIndex
CREATE INDEX "CustomerMaterialMovement_lotId_createdAt_idx" ON "CustomerMaterialMovement"("lotId", "createdAt");

-- CreateIndex
CREATE INDEX "MtoJobPayment_organizationId_businessId_paymentDate_idx" ON "MtoJobPayment"("organizationId", "businessId", "paymentDate");

-- CreateIndex
CREATE INDEX "MtoJobPayment_mtoJobTicketId_idx" ON "MtoJobPayment"("mtoJobTicketId");

-- CreateIndex
CREATE INDEX "AssetMaintenanceLog_organizationId_businessId_maintenanceDa_idx" ON "AssetMaintenanceLog"("organizationId", "businessId", "maintenanceDate");

-- CreateIndex
CREATE INDEX "AssetMaintenanceLog_fixedAssetId_idx" ON "AssetMaintenanceLog"("fixedAssetId");

-- CreateIndex
CREATE INDEX "ExternalSkuMapping_organizationId_businessId_idx" ON "ExternalSkuMapping"("organizationId", "businessId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalSkuMapping_businessId_externalSku_key" ON "ExternalSkuMapping"("businessId", "externalSku");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_parentOrderId_fkey" FOREIGN KEY ("parentOrderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MtoJobTicket" ADD CONSTRAINT "MtoJobTicket_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderRefund" ADD CONSTRAINT "OrderRefund_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderRefund" ADD CONSTRAINT "OrderRefund_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderRefund" ADD CONSTRAINT "OrderRefund_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderRefund" ADD CONSTRAINT "OrderRefund_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetRemnant" ADD CONSTRAINT "SheetRemnant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetRemnant" ADD CONSTRAINT "SheetRemnant_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetRemnant" ADD CONSTRAINT "SheetRemnant_sourceVariantId_fkey" FOREIGN KEY ("sourceVariantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetRemnant" ADD CONSTRAINT "SheetRemnant_consumedByJobId_fkey" FOREIGN KEY ("consumedByJobId") REFERENCES "MtoJobTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialLot" ADD CONSTRAINT "CustomerMaterialLot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialLot" ADD CONSTRAINT "CustomerMaterialLot_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialLot" ADD CONSTRAINT "CustomerMaterialLot_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialMovement" ADD CONSTRAINT "CustomerMaterialMovement_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "CustomerMaterialLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialMovement" ADD CONSTRAINT "CustomerMaterialMovement_mtoJobTicketId_fkey" FOREIGN KEY ("mtoJobTicketId") REFERENCES "MtoJobTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerMaterialMovement" ADD CONSTRAINT "CustomerMaterialMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MtoJobPayment" ADD CONSTRAINT "MtoJobPayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MtoJobPayment" ADD CONSTRAINT "MtoJobPayment_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MtoJobPayment" ADD CONSTRAINT "MtoJobPayment_mtoJobTicketId_fkey" FOREIGN KEY ("mtoJobTicketId") REFERENCES "MtoJobTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MtoJobPayment" ADD CONSTRAINT "MtoJobPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetMaintenanceLog" ADD CONSTRAINT "AssetMaintenanceLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetMaintenanceLog" ADD CONSTRAINT "AssetMaintenanceLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetMaintenanceLog" ADD CONSTRAINT "AssetMaintenanceLog_fixedAssetId_fkey" FOREIGN KEY ("fixedAssetId") REFERENCES "FixedAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetMaintenanceLog" ADD CONSTRAINT "AssetMaintenanceLog_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSkuMapping" ADD CONSTRAINT "ExternalSkuMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSkuMapping" ADD CONSTRAINT "ExternalSkuMapping_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSkuMapping" ADD CONSTRAINT "ExternalSkuMapping_connectorId_fkey" FOREIGN KEY ("connectorId") REFERENCES "WebsiteConnector"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalSkuMapping" ADD CONSTRAINT "ExternalSkuMapping_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
