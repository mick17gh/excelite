import "dotenv/config";
import { PrismaClient } from "../lib/generated/prisma/client";
import * as bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Starting seed...");

  // Clear existing data
  await prisma.auditLog.deleteMany();
  await prisma.alert.deleteMany();
  await prisma.target.deleteMany();
  await prisma.transferLog.deleteMany();
  await prisma.wasteLog.deleteMany();
  await prisma.outboundStock.deleteMany();
  await prisma.inboundStock.deleteMany();
  await prisma.inventoryItem.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.saleItem.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.staffSchedule.deleteMany();
  await prisma.staff.deleteMany();
  await prisma.menuItem.deleteMany();
  await prisma.session.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
  await prisma.branch.deleteMany();
  await prisma.organization.deleteMany();

  const hashedPassword = await bcrypt.hash("pass1234", 10);

  console.log("👤 Creating platform admin...");

  // Platform staff: no organization. Lands on /platform to create and enter client orgs.
  await prisma.user.create({
    data: {
      name: "Mite",
      email: "miteexpressgh@gmail.com",
      emailVerified: true,
      role: "SUPER_ADMIN",
      organizationId: null,
      isActive: true,
      accounts: {
        create: {
          accountId: "mike-account",
          providerId: "credential",
          password: hashedPassword,
        },
      },
    },
  });

  console.log("🏪 Creating demo organization...");

  const demoOrg = await prisma.organization.create({
    data: {
      name: "Demo Store",
      storeName: "Demo Store",
      storeSlug: "demo",
      maxBranches: 3,
      maxUsers: 5,
    },
  });

  const demoBranch = await prisma.branch.create({
    data: {
      name: "Main Branch",
      code: "MAIN",
      address: "1 Demo Street",
      city: "Accra",
      organizationId: demoOrg.id,
    },
  });

  // Client owner: highest role a client organization can hold.
  await prisma.user.create({
    data: {
      name: "Demo Owner",
      email: "owner@demo.servgo.local",
      emailVerified: true,
      role: "ADMIN",
      organizationId: demoOrg.id,
      branchId: demoBranch.id,
      isActive: true,
      accounts: {
        create: {
          accountId: "demo-owner-account",
          providerId: "credential",
          password: hashedPassword,
        },
      },
    },
  });

  console.log("✅ Seed completed successfully!");
  console.log("\n📋 Accounts (password: pass1234):");
  console.log("   Platform admin: miteexpressgh@gmail.com (SUPER_ADMIN, no org) → /platform");
  console.log("   Demo owner:     owner@demo.servgo.local (ADMIN, Demo Store) → /dashboard");
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
