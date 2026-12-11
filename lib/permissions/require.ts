import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { baseDb } from "@/lib/db-base";
import { Role } from "@/lib/generated/prisma/client";
import {
  getEffectivePermissions,
  hasPermissionInList,
} from "@/lib/permissions/resolver";
import type { Permission } from "@/lib/permissions/types";
import { isPlatformAdminRole } from "@/lib/tenant/roles";

export type PermissionContext = {
  user: { id: string; role: Role; organizationId: string | null };
  organizationId: string;
  permissions: Permission[];
};

/** Request-memoized better-auth session. */
export const getRequestSession = cache(async () => {
  try {
    return await auth.api.getSession({ headers: await headers() });
  } catch {
    return null;
  }
});

/**
 * Org a SUPER_ADMIN has entered for this browser session. Read from the DB row,
 * not the session cookie cache, so switching orgs takes effect immediately.
 */
export const getActiveOrganizationIdForSession = cache(
  async (userId: string): Promise<string | null> => {
    const session = await getRequestSession();
    if (!session?.session?.id || session.user.id !== userId) return null;
    const row = await baseDb.session.findUnique({
      where: { id: session.session.id },
      select: { activeOrganizationId: true },
    });
    return row?.activeOrganizationId ?? null;
  },
);

/**
 * The organization the signed-in user is acting in.
 * - SUPER_ADMIN (platform staff): the org entered via the platform console,
 *   else their home org if they still have one, else null (platform console).
 * - Everyone else: their own organization. There is no fallback.
 */
export const resolveOrganizationIdForSession = cache(
  async (userId: string): Promise<string | null> => {
    const user = await baseDb.user.findUnique({
      where: { id: userId },
      select: { organizationId: true, role: true, branchId: true, assignedWarehouseId: true },
    });
    if (!user) return null;

    if (isPlatformAdminRole(user.role)) {
      const activeId = await getActiveOrganizationIdForSession(userId);
      if (activeId) {
        const org = await baseDb.organization.findUnique({
          where: { id: activeId },
          select: { id: true },
        });
        if (org) return org.id;
      }
      return user.organizationId ?? null;
    }

    if (user.organizationId) return user.organizationId;

    // Legacy users created before organizationId was required: derive from assignment.
    let derived: string | null = null;
    if (user.branchId) {
      const branch = await baseDb.branch.findUnique({
        where: { id: user.branchId },
        select: { organizationId: true },
      });
      derived = branch?.organizationId ?? null;
    }
    if (!derived && user.assignedWarehouseId) {
      const warehouse = await baseDb.warehouse.findUnique({
        where: { id: user.assignedWarehouseId },
        select: { organizationId: true },
      });
      derived = warehouse?.organizationId ?? null;
    }
    if (derived) {
      await baseDb.user.update({ where: { id: userId }, data: { organizationId: derived } });
    }
    return derived;
  },
);

export const getPermissionContext = cache(async (): Promise<PermissionContext | null> => {
  const session = await getRequestSession();
  if (!session?.user?.id) return null;

  const role = (session.user.role as Role) || "STAFF";
  const organizationId = await resolveOrganizationIdForSession(session.user.id);
  if (!organizationId) return null;

  if (!isPlatformAdminRole(role)) {
    const org = await baseDb.organization.findUnique({
      where: { id: organizationId },
      select: { suspendedAt: true },
    });
    if (!org || org.suspendedAt) return null;
  }

  const permissions = await getEffectivePermissions(organizationId, role);
  return {
    user: {
      id: session.user.id,
      role,
      organizationId,
    },
    organizationId,
    permissions,
  };
});

/** Current org id for the signed-in user, or null (signed out / no org yet). */
export async function getCurrentOrganizationId(): Promise<string | null> {
  const session = await getRequestSession();
  if (!session?.user?.id) return null;
  return resolveOrganizationIdForSession(session.user.id);
}

/** Current org id; throws when the caller has no organization (signed out / platform console). */
export async function requireCurrentOrganizationId(): Promise<string> {
  const id = await getCurrentOrganizationId();
  if (!id) throw new Error("Unauthorized");
  return id;
}

export async function requirePermission(
  permission: Permission,
): Promise<
  | { ok: true; ctx: PermissionContext }
  | { ok: false; error: string }
> {
  const ctx = await getPermissionContext();
  if (!ctx) {
    return { ok: false, error: "Unauthorized" };
  }
  if (!hasPermissionInList(ctx.permissions, permission)) {
    return { ok: false, error: "You do not have permission to perform this action" };
  }
  return { ok: true, ctx };
}

/** Role permission matrix (Settings → Permissions): the org owner (ADMIN) or platform staff. */
export function canManageRoleMatrix(role: Role): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export async function actorHasPermission(permission: Permission): Promise<boolean> {
  const ctx = await getPermissionContext();
  if (!ctx) return false;
  return hasPermissionInList(ctx.permissions, permission);
}

const branchOrgCache = cache(async (branchId: string): Promise<string | null | undefined> => {
  const branch = await baseDb.branch.findUnique({
    where: { id: branchId },
    select: { organizationId: true },
  });
  return branch ? branch.organizationId : undefined;
});

/** True when the branch exists and belongs to the organization. */
export async function branchBelongsToOrg(
  organizationId: string,
  branchId: string | null | undefined,
): Promise<boolean> {
  if (!branchId) return false;
  const branchOrg = await branchOrgCache(branchId);
  return branchOrg === organizationId;
}

/** Returns an error message when the branch is not part of the caller's organization. */
export async function assertBranchInOrg(
  ctx: Pick<PermissionContext, "organizationId">,
  branchId: string | null | undefined,
): Promise<string | null> {
  if (!branchId) return null;
  return (await branchBelongsToOrg(ctx.organizationId, branchId)) ? null : "Branch not found";
}

/** Returns an error message when any of the branches is outside the caller's organization. */
export async function assertBranchesInOrg(
  ctx: Pick<PermissionContext, "organizationId">,
  branchIds: Array<string | null | undefined>,
): Promise<string | null> {
  const unique = [...new Set(branchIds.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return null;
  const count = await baseDb.branch.count({
    where: { id: { in: unique }, organizationId: ctx.organizationId },
  });
  return count === unique.length ? null : "Branch not found";
}
