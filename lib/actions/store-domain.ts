"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions/require";
import { createAuditLog } from "@/lib/services/audit";
import {
  applyCustomDomainChange,
  getCustomDomainStatus,
  verifyCustomDomain,
  type CustomDomainStatus,
} from "@/lib/tenant/custom-domains";
import { getStorePublicUrls, type StorePublicUrls } from "@/lib/tenant/store-urls";

export type StoreDomainSettings = {
  storeSlug: string | null;
  urls: StorePublicUrls;
  domain: CustomDomainStatus;
};

/** Public links + custom domain status for Settings → Online store. */
export async function getStoreDomainSettings(): Promise<
  { success: true; data: StoreDomainSettings } | { success: false; error: string }
> {
  const auth = await requirePermission("organization:view");
  if (!auth.ok) return { success: false, error: auth.error };

  const org = await db.organization.findUnique({
    where: { id: auth.ctx.organizationId },
    select: { storeSlug: true, customDomain: true, customDomainVerifiedAt: true },
  });
  const domain = await getCustomDomainStatus(auth.ctx.organizationId);
  if (!org || !domain) return { success: false, error: "Organization not found" };

  return {
    success: true,
    data: {
      storeSlug: org.storeSlug,
      urls: getStorePublicUrls({
        storeSlug: org.storeSlug,
        customDomain: org.customDomain,
        customDomainVerified: Boolean(org.customDomainVerifiedAt),
      }),
      domain,
    },
  };
}

export async function updateStoreCustomDomain(
  domain: string | null,
): Promise<{ success: true; data: { domain: string | null } } | { success: false; error: string }> {
  const auth = await requirePermission("organization:edit");
  if (!auth.ok) return { success: false, error: auth.error };

  const result = await applyCustomDomainChange(auth.ctx.organizationId, domain);
  if (!result.success) return result;

  await createAuditLog({
    action: "UPDATE",
    entityType: "Organization",
    entityId: auth.ctx.organizationId,
    userId: auth.ctx.user.id,
    newValues: { customDomain: result.data.domain },
  });
  revalidatePath("/dashboard/settings");
  return result;
}

export async function verifyStoreCustomDomain(): Promise<
  { success: true; data: { verified: boolean; message?: string } } | { success: false; error: string }
> {
  const auth = await requirePermission("organization:edit");
  if (!auth.ok) return { success: false, error: auth.error };

  const result = await verifyCustomDomain(auth.ctx.organizationId);
  revalidatePath("/dashboard/settings");
  return result;
}
