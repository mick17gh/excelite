import "server-only";

import { baseDb } from "@/lib/db-base";
import { getPrintHubRedis } from "@/lib/print-hub/redis";
import { recordAuthMiss, wasRecentAuthMiss, writeHubState, type HubAuthRecord } from "@/lib/print-hub/store";

/**
 * Copy an organization's hub logins, suspension and opening hours from Postgres to Redis.
 * Call after anything that changes them: hub create/delete, suspend/unsuspend,
 * business hours, branch delete. No-op when Redis isn't configured.
 */
export async function syncOrgPrintHubs(organizationId: string): Promise<void> {
  if (!getPrintHubRedis()) return;
  const org = await baseDb.organization.findUnique({
    where: { id: organizationId },
    select: { suspendedAt: true, businessHours: true, storeTimezone: true },
  });
  if (!org) return;

  const hubs = await baseDb.printHub.findMany({
    where: { branch: { organizationId } },
    select: {
      id: true,
      name: true,
      tokenHash: true,
      isActive: true,
      branchId: true,
      branch: { select: { name: true, deletedAt: true } },
    },
  });

  const live: HubAuthRecord[] = [];
  const revoked: string[] = [];
  for (const hub of hubs) {
    if (hub.isActive && !hub.branch.deletedAt) {
      live.push({
        tokenHash: hub.tokenHash,
        hubId: hub.id,
        branchId: hub.branchId,
        organizationId,
        name: hub.name,
        branchName: hub.branch.name,
      });
    } else {
      revoked.push(hub.tokenHash);
    }
  }

  await writeHubState(
    {
      organizationId,
      suspended: Boolean(org.suspendedAt),
      hours: org.businessHours,
      timeZone: org.storeTimezone,
    },
    live,
    revoked,
  );
}

/** Best-effort sync for hooks on unrelated actions; never throws. */
export async function syncOrgPrintHubsSafely(organizationId: string | null | undefined): Promise<void> {
  if (!organizationId) return;
  try {
    await syncOrgPrintHubs(organizationId);
  } catch (error) {
    console.error("[print-hub] sync failed", error);
  }
}

/**
 * Redis doesn't know this token (e.g. Redis was flushed). Check Postgres at most once an hour
 * per token and restore the org's hub logins if it's valid. Returns true when restored.
 */
export async function restoreHubAuth(tokenHash: string): Promise<boolean> {
  if (await wasRecentAuthMiss(tokenHash)) return false;
  const hub = await baseDb.printHub.findUnique({
    where: { tokenHash },
    select: { isActive: true, branch: { select: { organizationId: true, deletedAt: true } } },
  });
  if (!hub || !hub.isActive || hub.branch.deletedAt || !hub.branch.organizationId) {
    await recordAuthMiss(tokenHash);
    return false;
  }
  await syncOrgPrintHubs(hub.branch.organizationId);
  return true;
}
