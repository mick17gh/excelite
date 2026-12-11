-- Multi-tenant isolation: scope shared tables per organization.
-- Run scripts/check-tenant-duplicates.ts first; it reports rows that would
-- violate the new per-organization unique constraints.

-- 1. New nullable columns
ALTER TABLE "session" ADD COLUMN "activeOrganizationId" TEXT;
ALTER TABLE "organization" ADD COLUMN "customDomain" TEXT,
ADD COLUMN "customDomainVerifiedAt" TIMESTAMP(3),
ADD COLUMN "suspendedAt" TIMESTAMP(3),
ADD COLUMN "suspendedReason" TEXT;
ALTER TABLE "menu_item" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "category" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "supplier" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "customer" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "chat_session" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "audit_log" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "api_key" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "alert" ADD COLUMN "organizationId" TEXT;

-- 2. Backfill from related branch/user data, falling back to the oldest organization.
UPDATE "menu_item" mi SET "organizationId" = sub.org
FROM (
  SELECT DISTINCT ON (mib."menuItemId") mib."menuItemId" AS id, b."organizationId" AS org
  FROM "menu_item_branch" mib
  JOIN "branch" b ON b."id" = mib."branchId"
  WHERE b."organizationId" IS NOT NULL
  ORDER BY mib."menuItemId"
) sub
WHERE mi."id" = sub.id;

UPDATE "category" c SET "organizationId" = sub.org
FROM (
  SELECT DISTINCT ON (mi."categoryId") mi."categoryId" AS id, mi."organizationId" AS org
  FROM "menu_item" mi
  WHERE mi."categoryId" IS NOT NULL AND mi."organizationId" IS NOT NULL
  ORDER BY mi."categoryId"
) sub
WHERE c."id" = sub.id;

UPDATE "supplier" s SET "organizationId" = sub.org
FROM (
  SELECT DISTINCT ON (ib."supplierId") ib."supplierId" AS id, b."organizationId" AS org
  FROM "inbound_stock" ib
  JOIN "branch" b ON b."id" = ib."branchId"
  WHERE ib."supplierId" IS NOT NULL AND b."organizationId" IS NOT NULL
  ORDER BY ib."supplierId"
) sub
WHERE s."id" = sub.id;

UPDATE "customer" cu SET "organizationId" = sub.org
FROM (
  SELECT DISTINCT ON (o."customerId") o."customerId" AS id, b."organizationId" AS org
  FROM "order" o
  JOIN "branch" b ON b."id" = o."branchId"
  WHERE o."customerId" IS NOT NULL AND b."organizationId" IS NOT NULL
  ORDER BY o."customerId", o."createdAt" DESC
) sub
WHERE cu."id" = sub.id;

UPDATE "chat_session" cs SET "organizationId" = u."organizationId"
FROM "user" u WHERE u."id" = cs."userId";

UPDATE "audit_log" al SET "organizationId" = u."organizationId"
FROM "user" u WHERE u."id" = al."userId";

UPDATE "alert" a SET "organizationId" = b."organizationId"
FROM "branch" b WHERE b."id" = a."branchId";

UPDATE "alert" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;

UPDATE "api_key" ak SET "organizationId" = b."organizationId"
FROM "branch" b WHERE b."id" = ak."branchId" AND b."organizationId" IS NOT NULL;

UPDATE "api_key" ak SET "organizationId" = u."organizationId"
FROM "user" u WHERE ak."organizationId" IS NULL AND u."id" = ak."createdBy" AND u."organizationId" IS NOT NULL;

UPDATE "api_key" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;

-- API keys that still have no organization (no organizations exist) cannot be scoped; remove them.
DELETE FROM "api_key" WHERE "organizationId" IS NULL;

UPDATE "menu_item" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;
UPDATE "category" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;
UPDATE "supplier" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;
UPDATE "customer" SET "organizationId" = (SELECT "id" FROM "organization" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "organizationId" IS NULL;

-- 3. Required columns
ALTER TABLE "menu_item" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "category" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "supplier" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "customer" ALTER COLUMN "organizationId" SET NOT NULL;
ALTER TABLE "api_key" ALTER COLUMN "organizationId" SET NOT NULL;

-- 4. Swap global uniques for per-organization uniques
DROP INDEX "menu_item_sku_key";
DROP INDEX "category_name_key";
DROP INDEX "supplier_code_key";
DROP INDEX "customer_phone_key";
DROP INDEX "branch_code_key";
DROP INDEX "warehouse_code_key";
CREATE UNIQUE INDEX "branch_organizationId_code_key" ON "branch"("organizationId", "code");
CREATE UNIQUE INDEX "warehouse_organizationId_code_key" ON "warehouse"("organizationId", "code");

CREATE INDEX "menu_item_organizationId_idx" ON "menu_item"("organizationId");
CREATE UNIQUE INDEX "menu_item_organizationId_sku_key" ON "menu_item"("organizationId", "sku");
CREATE INDEX "category_organizationId_idx" ON "category"("organizationId");
CREATE UNIQUE INDEX "category_organizationId_name_key" ON "category"("organizationId", "name");
CREATE INDEX "supplier_organizationId_idx" ON "supplier"("organizationId");
CREATE UNIQUE INDEX "supplier_organizationId_code_key" ON "supplier"("organizationId", "code");
CREATE INDEX "customer_organizationId_idx" ON "customer"("organizationId");
CREATE UNIQUE INDEX "customer_organizationId_phone_key" ON "customer"("organizationId", "phone");
CREATE INDEX "chat_session_organizationId_idx" ON "chat_session"("organizationId");
CREATE INDEX "audit_log_organizationId_createdAt_idx" ON "audit_log"("organizationId", "createdAt");
CREATE UNIQUE INDEX "organization_customDomain_key" ON "organization"("customDomain");
CREATE INDEX "api_key_organizationId_idx" ON "api_key"("organizationId");
CREATE INDEX "alert_organizationId_idx" ON "alert"("organizationId");

ALTER TABLE "menu_item" ADD CONSTRAINT "menu_item_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "category" ADD CONSTRAINT "category_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "customer" ADD CONSTRAINT "customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chat_session" ADD CONSTRAINT "chat_session_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "alert" ADD CONSTRAINT "alert_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "api_key" ADD CONSTRAINT "api_key_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
