-- AlterTable
ALTER TABLE "branch" ADD COLUMN "autoDiscountEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autoDiscountMode" TEXT NOT NULL DEFAULT 'PERCENT',
ADD COLUMN "autoDiscountValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "autoDiscountName" TEXT NOT NULL DEFAULT 'Discount',
ADD COLUMN "storefrontDiscountEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "storefrontDiscountMode" TEXT NOT NULL DEFAULT 'PERCENT',
ADD COLUMN "storefrontDiscountValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "storefrontDiscountName" TEXT NOT NULL DEFAULT 'Online discount';

-- AlterTable
ALTER TABLE "order" ADD COLUMN "autoDiscountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "autoDiscountLabel" TEXT,
ADD COLUMN "manualDiscountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN "manualDiscountReason" TEXT;

-- Backfill: managers who can already edit orders may apply manual discounts
INSERT INTO "org_role_permission" ("id", "organizationId", "role", "permission", "createdAt")
SELECT gen_random_uuid()::text, p."organizationId", p."role", 'orders:discount', CURRENT_TIMESTAMP
FROM "org_role_permission" p
WHERE p."permission" = 'orders:edit'
  AND p."role" IN ('EXECUTIVE', 'OPERATIONS_MANAGER', 'BRANCH_MANAGER')
ON CONFLICT ("organizationId", "role", "permission") DO NOTHING;
