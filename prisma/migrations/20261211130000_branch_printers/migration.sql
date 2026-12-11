-- CreateEnum
CREATE TYPE "ReceiptPrinterConnection" AS ENUM ('USB', 'NETWORK');

-- CreateEnum
CREATE TYPE "ReceiptPaperWidth" AS ENUM ('MM_58', 'MM_76', 'MM_80');

-- CreateEnum
CREATE TYPE "BranchPrinterRole" AS ENUM ('RECEIPT', 'KITCHEN', 'LABEL', 'BOTH');

-- CreateTable
CREATE TABLE "branch_printer" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "role" "BranchPrinterRole" NOT NULL DEFAULT 'RECEIPT',
    "connection" "ReceiptPrinterConnection" NOT NULL DEFAULT 'NETWORK',
    "paperWidth" "ReceiptPaperWidth" NOT NULL DEFAULT 'MM_80',
    "host" TEXT,
    "port" INTEGER DEFAULT 9100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefaultReceipt" BOOLEAN NOT NULL DEFAULT false,
    "printCopies" INTEGER NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branch_printer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "branch_printer_branchId_isActive_idx" ON "branch_printer"("branchId", "isActive");

-- AddForeignKey
ALTER TABLE "branch_printer" ADD CONSTRAINT "branch_printer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

