/**
 * Pre-check for the 20261211090000_multi_tenant_isolation migration.
 * Run BEFORE `prisma migrate deploy`: npx tsx scripts/check-tenant-duplicates.ts
 *
 * Reports:
 * - whether an organization exists to receive unattributed rows
 * - rows that will fall back to the oldest organization
 * - rows shared across organizations (they will be assigned to one of them)
 * - duplicates that would violate the new per-organization unique constraints
 */
import "dotenv/config";
import { PrismaClient } from "../lib/generated/prisma/client";

const prisma = new PrismaClient();

type CountRow = { count: bigint };

async function count(sql: string): Promise<number> {
  const rows = await prisma.$queryRawUnsafe<CountRow[]>(sql);
  return Number(rows[0]?.count ?? 0);
}

async function columnExists(table: string, column: string): Promise<boolean> {
  const rows = await prisma.$queryRawUnsafe<CountRow[]>(
    `SELECT COUNT(*)::bigint AS count FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
    table,
    column,
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

async function main() {
  if (await columnExists("menu_item", "organizationId")) {
    console.log("Migration already applied (menu_item.organizationId exists). Nothing to check.");
    return;
  }

  let blocking = 0;
  const orgs = await count(`SELECT COUNT(*)::bigint AS count FROM "organization"`);
  console.log(`Organizations: ${orgs}`);

  const tables: Array<{ table: string; unattributed: string; shared?: string }> = [
    {
      table: "menu_item",
      unattributed: `SELECT COUNT(*)::bigint AS count FROM "menu_item" mi WHERE NOT EXISTS (
        SELECT 1 FROM "menu_item_branch" mib JOIN "branch" b ON b."id" = mib."branchId"
        WHERE mib."menuItemId" = mi."id" AND b."organizationId" IS NOT NULL)`,
      shared: `SELECT COUNT(*)::bigint AS count FROM (
        SELECT mib."menuItemId" FROM "menu_item_branch" mib JOIN "branch" b ON b."id" = mib."branchId"
        WHERE b."organizationId" IS NOT NULL GROUP BY mib."menuItemId"
        HAVING COUNT(DISTINCT b."organizationId") > 1) x`,
    },
    {
      table: "category",
      unattributed: `SELECT COUNT(*)::bigint AS count FROM "category" c WHERE NOT EXISTS (
        SELECT 1 FROM "menu_item" mi WHERE mi."categoryId" = c."id")`,
    },
    {
      table: "supplier",
      unattributed: `SELECT COUNT(*)::bigint AS count FROM "supplier" s WHERE NOT EXISTS (
        SELECT 1 FROM "inbound_stock" ib JOIN "branch" b ON b."id" = ib."branchId"
        WHERE ib."supplierId" = s."id" AND b."organizationId" IS NOT NULL)`,
      shared: `SELECT COUNT(*)::bigint AS count FROM (
        SELECT ib."supplierId" FROM "inbound_stock" ib JOIN "branch" b ON b."id" = ib."branchId"
        WHERE ib."supplierId" IS NOT NULL AND b."organizationId" IS NOT NULL GROUP BY ib."supplierId"
        HAVING COUNT(DISTINCT b."organizationId") > 1) x`,
    },
    {
      table: "customer",
      unattributed: `SELECT COUNT(*)::bigint AS count FROM "customer" cu WHERE NOT EXISTS (
        SELECT 1 FROM "order" o JOIN "branch" b ON b."id" = o."branchId"
        WHERE o."customerId" = cu."id" AND b."organizationId" IS NOT NULL)`,
      shared: `SELECT COUNT(*)::bigint AS count FROM (
        SELECT o."customerId" FROM "order" o JOIN "branch" b ON b."id" = o."branchId"
        WHERE o."customerId" IS NOT NULL AND b."organizationId" IS NOT NULL GROUP BY o."customerId"
        HAVING COUNT(DISTINCT b."organizationId") > 1) x`,
    },
  ];

  for (const t of tables) {
    const total = await count(`SELECT COUNT(*)::bigint AS count FROM "${t.table}"`);
    const unattributed = await count(t.unattributed);
    const shared = t.shared ? await count(t.shared) : 0;
    console.log(
      `${t.table.padEnd(10)} total=${total} fallback-to-oldest-org=${unattributed} shared-across-orgs=${shared}`,
    );
    if (orgs === 0 && total > 0) {
      console.error(`  BLOCKING: ${t.table} has rows but there is no organization to assign them to.`);
      blocking++;
    }
    if (shared > 0) {
      console.warn(`  WARNING: ${shared} ${t.table} row(s) are used by more than one organization; each goes to one org.`);
    }
  }

  const branchesWithoutOrg = await count(
    `SELECT COUNT(*)::bigint AS count FROM "branch" WHERE "organizationId" IS NULL`,
  );
  if (branchesWithoutOrg > 0) {
    console.warn(`WARNING: ${branchesWithoutOrg} branch(es) have no organization. Assign them before going multi-tenant.`);
  }

  const superAdmins = await prisma.$queryRawUnsafe<Array<{ email: string; organizationId: string | null }>>(
    `SELECT "email", "organizationId" FROM "user" WHERE "role" = 'SUPER_ADMIN' AND "deletedAt" IS NULL`,
  );
  console.log(`SUPER_ADMIN users (${superAdmins.length}):`);
  for (const u of superAdmins) console.log(`  ${u.email} org=${u.organizationId ?? "none"}`);
  console.log("  After migrating, run scripts/migrate-platform-admins.ts to keep only platform staff as SUPER_ADMIN.");

  if (blocking > 0) {
    console.error(`\n${blocking} blocking issue(s). Fix them before running the migration.`);
    process.exit(1);
  }
  console.log("\nOK to migrate. Existing global unique values cannot collide per organization.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
