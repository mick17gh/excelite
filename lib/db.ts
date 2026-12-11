import { baseDb } from "@/lib/db-base";
import { withTenantScope, type TenantScopedClient } from "@/lib/tenant/prisma-scope";

declare global {
  var prisma: TenantScopedClient | undefined;
}

/**
 * Application Prisma client. Queries on organization-owned tables are filtered
 * to the current request's organization (see lib/tenant/prisma-scope.ts).
 * Use runAsSystem / runWithTenant from lib/tenant/context.ts to override.
 */
export const db: TenantScopedClient = globalThis.prisma ?? withTenantScope(baseDb);

if (process.env.NODE_ENV !== "production") {
  globalThis.prisma = db;
}
