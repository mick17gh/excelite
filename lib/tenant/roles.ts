import type { Role } from "@/lib/generated/prisma/client";

/** Platform staff. Client organizations top out at ADMIN. */
export const PLATFORM_ROLE = "SUPER_ADMIN" as const;

/** Highest role a client organization can hold or assign. */
export const ORG_OWNER_ROLE = "ADMIN" as const;

export function isPlatformAdminRole(role: Role | string | null | undefined): boolean {
  return role === PLATFORM_ROLE;
}

/** Org owner or platform staff acting inside an org. */
export function isOrgOwnerRole(role: Role | string | null | undefined): boolean {
  return role === ORG_OWNER_ROLE || role === PLATFORM_ROLE;
}

/** Roles a user inside a client org may assign; SUPER_ADMIN is never assignable from an org. */
export function canAssignRole(
  actorRole: Role | string | null | undefined,
  targetRole: Role | string,
): boolean {
  if (targetRole === PLATFORM_ROLE) return false;
  if (targetRole === ORG_OWNER_ROLE) return isOrgOwnerRole(actorRole);
  return true;
}

/** Whether the actor may edit a user that currently holds `existingRole`. */
export function canEditUserWithRole(
  actorRole: Role | string | null | undefined,
  existingRole: Role | string,
): boolean {
  if (existingRole === PLATFORM_ROLE) return isPlatformAdminRole(actorRole);
  if (existingRole === ORG_OWNER_ROLE) return isOrgOwnerRole(actorRole);
  return true;
}
