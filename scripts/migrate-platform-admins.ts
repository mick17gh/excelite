/**
 * Splits existing SUPER_ADMIN users into platform staff and client owners.
 * Run AFTER the multi-tenant migration:
 *
 *   PLATFORM_ADMIN_EMAILS="you@servgo.app,ops@servgo.app" npx tsx scripts/migrate-platform-admins.ts          # dry run
 *   PLATFORM_ADMIN_EMAILS="you@servgo.app,ops@servgo.app" npx tsx scripts/migrate-platform-admins.ts --apply
 *
 * - Listed emails stay SUPER_ADMIN and are detached from any organization/branch/warehouse.
 * - Every other SUPER_ADMIN becomes ADMIN (owner) of the organization they already belong to.
 */
import "dotenv/config";
import { PrismaClient } from "../lib/generated/prisma/client";

const prisma = new PrismaClient();

async function main() {
  const apply = process.argv.includes("--apply");
  const platformEmails = new Set(
    (process.env.PLATFORM_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );

  if (platformEmails.size === 0) {
    console.error("Set PLATFORM_ADMIN_EMAILS to a comma-separated list of platform staff emails.");
    process.exit(1);
  }

  const superAdmins = await prisma.user.findMany({
    where: { role: "SUPER_ADMIN" },
    select: { id: true, email: true, organizationId: true, branchId: true },
    orderBy: { createdAt: "asc" },
  });

  const toPlatform = superAdmins.filter((u) => platformEmails.has(u.email.toLowerCase()));
  const toOwner = superAdmins.filter((u) => !platformEmails.has(u.email.toLowerCase()));
  const orphanOwners = toOwner.filter((u) => !u.organizationId);

  const missing = [...platformEmails].filter(
    (email) => !superAdmins.some((u) => u.email.toLowerCase() === email),
  );

  console.log(`SUPER_ADMIN users: ${superAdmins.length}`);
  console.log(`\nStay platform staff (org detached): ${toPlatform.length}`);
  for (const u of toPlatform) console.log(`  - ${u.email}${u.organizationId ? ` (was in org ${u.organizationId})` : ""}`);
  console.log(`\nBecome ADMIN of their organization: ${toOwner.length}`);
  for (const u of toOwner) console.log(`  - ${u.email} → org ${u.organizationId ?? "NONE"}`);

  if (missing.length > 0) {
    console.log(`\nWarning: these PLATFORM_ADMIN_EMAILS are not SUPER_ADMIN users: ${missing.join(", ")}`);
  }
  if (orphanOwners.length > 0) {
    console.log(
      `\nWarning: ${orphanOwners.length} user(s) would become ADMIN without an organization; they will be sent to onboarding:`,
    );
    for (const u of orphanOwners) console.log(`  - ${u.email}`);
  }
  if (toPlatform.length === 0) {
    console.log("\nWarning: no platform staff would remain. Nobody could open /platform.");
  }

  if (!apply) {
    console.log("\nDry run. Re-run with --apply to write changes.");
    return;
  }

  await prisma.$transaction([
    prisma.user.updateMany({
      where: { id: { in: toPlatform.map((u) => u.id) } },
      data: { organizationId: null, branchId: null, assignedWarehouseId: null },
    }),
    prisma.user.updateMany({
      where: { id: { in: toOwner.map((u) => u.id) } },
      data: { role: "ADMIN" },
    }),
    // Force re-login so cached session cookies pick up the new role/org.
    prisma.session.deleteMany({
      where: { userId: { in: superAdmins.map((u) => u.id) } },
    }),
  ]);

  console.log("\nApplied.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
