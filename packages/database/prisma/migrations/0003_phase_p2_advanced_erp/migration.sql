-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('APPROVED', 'PENDING_APPROVAL', 'REJECTED', 'VOIDED');

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "attachmentUrl" TEXT,
ADD COLUMN     "rejectedReason" TEXT,
ADD COLUMN     "voidJournalEntryId" TEXT,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "FixedAsset" ADD COLUMN     "attachmentUrl" TEXT;

-- AlterTable
ALTER TABLE "GoodsReceiptNote" ADD COLUMN     "attachmentUrl" TEXT;

-- AlterTable
ALTER TABLE "HqExpense" ADD COLUMN     "attachmentUrl" TEXT,
ADD COLUMN     "journalEntryId" TEXT,
ADD COLUMN     "voidJournalEntryId" TEXT,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" TEXT;

-- AlterTable
ALTER TABLE "MtoJobTicket" ADD COLUMN     "gasConsumedUnits" DOUBLE PRECISION,
ADD COLUMN     "machineMinutes" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "attachmentUrl" TEXT,
ADD COLUMN     "rejectedReason" TEXT,
ADD COLUMN     "returnedPoisha" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PurchaseReturn" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "returnNumber" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "returnDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalCreditPoisha" BIGINT NOT NULL DEFAULT 0,
    "totalInventoryCostPoisha" BIGINT NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "attachmentUrl" TEXT,
    "note" TEXT,
    "journalEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnItem" (
    "id" TEXT NOT NULL,
    "purchaseReturnId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantityReturned" DOUBLE PRECISION NOT NULL,
    "storedQuantity" INTEGER NOT NULL,
    "unitCreditPoisha" BIGINT NOT NULL,
    "lineCreditPoisha" BIGINT NOT NULL,
    "inventoryCostPoisha" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HqAccount" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "subType" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HqAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HqJournalEntry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entryNumber" TEXT NOT NULL,
    "entryDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT,
    "description" TEXT NOT NULL,
    "totalDebitPoisha" BIGINT NOT NULL,
    "totalCreditPoisha" BIGINT NOT NULL,
    "reversedEntryId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HqJournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HqJournalLine" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "hqJournalEntryId" TEXT NOT NULL,
    "hqAccountId" TEXT NOT NULL,
    "debitPoisha" BIGINT NOT NULL DEFAULT 0,
    "creditPoisha" BIGINT NOT NULL DEFAULT 0,
    "description" TEXT,

    CONSTRAINT "HqJournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseReturn_organizationId_businessId_returnDate_idx" ON "PurchaseReturn"("organizationId", "businessId", "returnDate");

-- CreateIndex
CREATE INDEX "PurchaseReturn_purchaseOrderId_idx" ON "PurchaseReturn"("purchaseOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_businessId_returnNumber_key" ON "PurchaseReturn"("businessId", "returnNumber");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_purchaseReturnId_idx" ON "PurchaseReturnItem"("purchaseReturnId");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_variantId_idx" ON "PurchaseReturnItem"("variantId");

-- CreateIndex
CREATE INDEX "HqAccount_organizationId_type_idx" ON "HqAccount"("organizationId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "HqAccount_organizationId_code_key" ON "HqAccount"("organizationId", "code");

-- CreateIndex
CREATE INDEX "HqJournalEntry_organizationId_entryDate_idx" ON "HqJournalEntry"("organizationId", "entryDate");

-- CreateIndex
CREATE INDEX "HqJournalEntry_organizationId_sourceType_idx" ON "HqJournalEntry"("organizationId", "sourceType");

-- CreateIndex
CREATE UNIQUE INDEX "HqJournalEntry_organizationId_entryNumber_key" ON "HqJournalEntry"("organizationId", "entryNumber");

-- CreateIndex
CREATE INDEX "HqJournalLine_organizationId_hqAccountId_idx" ON "HqJournalLine"("organizationId", "hqAccountId");

-- CreateIndex
CREATE INDEX "HqJournalLine_hqJournalEntryId_idx" ON "HqJournalLine"("hqJournalEntryId");

-- CreateIndex
CREATE INDEX "Expense_businessId_approvalStatus_expenseDate_idx" ON "Expense"("businessId", "approvalStatus", "expenseDate");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqExpense" ADD CONSTRAINT "HqExpense_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_purchaseReturnId_fkey" FOREIGN KEY ("purchaseReturnId") REFERENCES "PurchaseReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqAccount" ADD CONSTRAINT "HqAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqJournalEntry" ADD CONSTRAINT "HqJournalEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqJournalEntry" ADD CONSTRAINT "HqJournalEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqJournalLine" ADD CONSTRAINT "HqJournalLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqJournalLine" ADD CONSTRAINT "HqJournalLine_hqJournalEntryId_fkey" FOREIGN KEY ("hqJournalEntryId") REFERENCES "HqJournalEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HqJournalLine" ADD CONSTRAINT "HqJournalLine_hqAccountId_fkey" FOREIGN KEY ("hqAccountId") REFERENCES "HqAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
