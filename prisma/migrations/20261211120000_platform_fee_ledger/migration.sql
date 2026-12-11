-- CreateEnum
CREATE TYPE "PlatformFeeBase" AS ENUM ('AFTER_TAX', 'BEFORE_TAX');

-- CreateEnum
CREATE TYPE "PlatformFeeMode" AS ENUM ('PERCENT', 'FLAT');

-- CreateEnum
CREATE TYPE "PlatformFeeEntryStatus" AS ENUM ('OPEN', 'PAID', 'EXCLUDED');

-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "platformFeeBase" "PlatformFeeBase" NOT NULL DEFAULT 'AFTER_TAX',
ADD COLUMN     "platformFeeEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "platformFeeEnabledAt" TIMESTAMP(3),
ADD COLUMN     "platformFeeFlatAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "platformFeeMode" "PlatformFeeMode" NOT NULL DEFAULT 'PERCENT',
ADD COLUMN     "platformFeePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "platform_fee_entry" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "basisAmount" DECIMAL(12,2) NOT NULL,
    "feeMode" "PlatformFeeMode" NOT NULL DEFAULT 'PERCENT',
    "feeBase" "PlatformFeeBase" NOT NULL,
    "feePercent" DECIMAL(5,2) NOT NULL,
    "feeFlatAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "feeAmount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "status" "PlatformFeeEntryStatus" NOT NULL DEFAULT 'OPEN',
    "source" "OrderSource" NOT NULL,
    "settlementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "platform_fee_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_fee_settlement" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'GHS',
    "entryCount" INTEGER NOT NULL,
    "paymentReference" TEXT,
    "note" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_fee_settlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_fee_entry_orderId_key" ON "platform_fee_entry"("orderId");

-- CreateIndex
CREATE INDEX "platform_fee_entry_organizationId_status_createdAt_idx" ON "platform_fee_entry"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "platform_fee_entry_organizationId_createdAt_idx" ON "platform_fee_entry"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_fee_entry_settlementId_idx" ON "platform_fee_entry"("settlementId");

-- CreateIndex
CREATE INDEX "platform_fee_settlement_organizationId_createdAt_idx" ON "platform_fee_settlement"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "platform_fee_entry" ADD CONSTRAINT "platform_fee_entry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_fee_entry" ADD CONSTRAINT "platform_fee_entry_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_fee_entry" ADD CONSTRAINT "platform_fee_entry_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "platform_fee_settlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_fee_settlement" ADD CONSTRAINT "platform_fee_settlement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_fee_settlement" ADD CONSTRAINT "platform_fee_settlement_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

