import { PrismaClient } from "@/lib/generated/prisma";

declare global {
  var prismaBase: PrismaClient | undefined;
}

/**
 * Unscoped Prisma client. Only for auth, tenant resolution, and platform-level
 * code. Application code should import `db` from "@/lib/db", which enforces
 * organization isolation.
 */
export const baseDb = globalThis.prismaBase ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaBase = baseDb;
}
