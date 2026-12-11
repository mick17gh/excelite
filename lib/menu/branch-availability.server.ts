import "server-only";
import { db } from "@/lib/db";
import { getSessionOrganizationId } from "@/lib/actions/organization";
import { menuItemVisibilityWhere } from "@/lib/menu/branch-availability";

export async function resolveOrgBranchIds(
  branchIds: string[]
): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const unique = [...new Set(branchIds)];
  if (unique.length === 0) {
    return { ok: false, error: "No branches selected" };
  }

  const orgId = await getSessionOrganizationId();

  const branches = await db.branch.findMany({
    where: {
      id: { in: unique },
      deletedAt: null,
      isActive: true,
      ...(orgId ? { organizationId: orgId } : {}),
    },
    select: { id: true },
  });

  if (branches.length !== unique.length) {
    return { ok: false, error: "One or more selected branches are invalid" };
  }

  return { ok: true, ids: unique };
}

export async function assertMenuItemsVisibleAtBranch(
  menuItemIds: string[],
  branchId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (menuItemIds.length === 0) return { ok: true };

  const items = await db.menuItem.findMany({
    where: {
      id: { in: menuItemIds },
      deletedAt: null,
      isActive: true,
      ...menuItemVisibilityWhere(branchId),
    },
    select: { id: true, name: true },
  });

  if (items.length !== menuItemIds.length) {
    const found = new Set(items.map((i) => i.id));
    const missing = menuItemIds.filter((id) => !found.has(id));
    return {
      ok: false,
      error: `One or more items are not available at this branch (${missing.length} invalid)`,
    };
  }

  return { ok: true };
}
