import "server-only";

import { cache } from "react";
import { db } from "@/lib/db";
import { getRequestSession } from "@/lib/permissions/require";
import { isPlatformAdminRole } from "@/lib/tenant/roles";

export type PlatformActor = { id: string; name: string; email: string };

/** Signed-in platform admin (role read from the DB, not the session cookie cache). */
export const getPlatformActor = cache(async (): Promise<PlatformActor | null> => {
  const session = await getRequestSession();
  if (!session?.user?.id) return null;
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, role: true, isActive: true, deletedAt: true },
  });
  if (!user || !user.isActive || user.deletedAt || !isPlatformAdminRole(user.role)) return null;
  return { id: user.id, name: user.name, email: user.email };
});

export async function requirePlatformAdmin(): Promise<
  { ok: true; actor: PlatformActor } | { ok: false; error: string }
> {
  const actor = await getPlatformActor();
  if (!actor) return { ok: false, error: "Platform admin access required" };
  return { ok: true, actor };
}
