-- DropForeignKey
ALTER TABLE "print_job" DROP CONSTRAINT "print_job_branchId_fkey";

-- DropForeignKey
ALTER TABLE "print_job" DROP CONSTRAINT "print_job_hubId_fkey";

-- DropForeignKey
ALTER TABLE "print_job" DROP CONSTRAINT "print_job_printerId_fkey";

-- AlterTable
ALTER TABLE "print_hub" DROP COLUMN "lastSeenAt",
DROP COLUMN "lastSeenVersion";

-- DropTable
DROP TABLE "print_job";

-- DropEnum
DROP TYPE "PrintJobKind";

-- DropEnum
DROP TYPE "PrintJobStatus";

