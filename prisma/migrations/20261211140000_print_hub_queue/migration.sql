-- CreateEnum
CREATE TYPE "PrintJobStatus" AS ENUM ('PENDING', 'CLAIMED', 'PRINTED', 'FAILED');

-- CreateEnum
CREATE TYPE "PrintJobKind" AS ENUM ('RECEIPT', 'LABEL', 'TEST');

-- CreateTable
CREATE TABLE "print_hub" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMP(3),
    "lastSeenVersion" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_hub_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_job" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "printerId" TEXT,
    "hubId" TEXT,
    "kind" "PrintJobKind" NOT NULL,
    "status" "PrintJobStatus" NOT NULL DEFAULT 'PENDING',
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "data" BYTEA NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_job_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "print_hub_tokenHash_key" ON "print_hub"("tokenHash");

-- CreateIndex
CREATE INDEX "print_hub_branchId_isActive_idx" ON "print_hub"("branchId", "isActive");

-- CreateIndex
CREATE INDEX "print_job_branchId_status_createdAt_idx" ON "print_job"("branchId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "print_hub" ADD CONSTRAINT "print_hub_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_printerId_fkey" FOREIGN KEY ("printerId") REFERENCES "branch_printer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_job" ADD CONSTRAINT "print_job_hubId_fkey" FOREIGN KEY ("hubId") REFERENCES "print_hub"("id") ON DELETE SET NULL ON UPDATE CASCADE;

