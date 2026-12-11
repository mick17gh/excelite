import "server-only";

import { cache } from "react";
import { db } from "@/lib/db";
import { getStorefrontOrgId } from "@/lib/storefront/surface";
import { normalizeHost, parseHost } from "@/lib/tenant/host";

const storefrontOrgSelect = {
  id: true,
  name: true,
  storeName: true,
  storeSlug: true,
  storeDescription: true,
  storeLogoUrl: true,
  storeTheme: true,
  customDomain: true,
  customDomainVerifiedAt: true,
  storefrontPlatformEnabled: true,
  suspendedAt: true,
} as const;

export type StorefrontOrg = {
  id: string;
  name: string;
  storeName: string | null;
  storeSlug: string | null;
  storeDescription: string | null;
  storeLogoUrl: string | null;
  storeTheme: unknown;
  customDomain: string | null;
  customDomainVerifiedAt: Date | null;
  storefrontPlatformEnabled: boolean;
  suspendedAt: Date | null;
};

/** Org can serve its public storefront (not suspended, storefront feature on). */
export function isStorefrontServable(
  org: Pick<StorefrontOrg, "storefrontPlatformEnabled" | "suspendedAt"> | null | undefined,
): boolean {
  return Boolean(org && org.storefrontPlatformEnabled && !org.suspendedAt);
}

export const getOrganizationBySlug = cache(async (slug: string): Promise<StorefrontOrg | null> => {
  const value = slug.trim().toLowerCase();
  if (!value) return null;
  return db.organization.findUnique({ where: { storeSlug: value }, select: storefrontOrgSelect });
});

export const getOrganizationByCustomDomain = cache(
  async (host: string): Promise<StorefrontOrg | null> => {
    const value = normalizeHost(host);
    if (!value) return null;
    const org = await db.organization.findUnique({
      where: { customDomain: value },
      select: storefrontOrgSelect,
    });
    return org?.customDomainVerifiedAt ? org : null;
  },
);

export const getOrganizationById = cache(async (id: string): Promise<StorefrontOrg | null> => {
  if (!id) return null;
  return db.organization.findUnique({ where: { id }, select: storefrontOrgSelect });
});

/** Servable storefront org for a slug, or null (render 404). */
export async function getStorefrontOrgBySlug(slug: string): Promise<StorefrontOrg | null> {
  const org = await getOrganizationBySlug(slug);
  return isStorefrontServable(org) ? org : null;
}

/** Org addressed by the request host (subdomain or verified custom domain), servable or not. */
export async function getOrganizationForHost(host: string | null | undefined): Promise<StorefrontOrg | null> {
  const parsed = parseHost(host);
  if (parsed.kind === "subdomain") return getOrganizationBySlug(parsed.slug);
  if (parsed.kind === "custom") return getOrganizationByCustomDomain(parsed.host);
  return null;
}

/** Single-tenant deployments: org from NEXT_PUBLIC_STOREFRONT_ORG_ID. */
export async function getEnvStorefrontOrg(): Promise<StorefrontOrg | null> {
  const id = getStorefrontOrgId();
  if (!id) return null;
  const org = await getOrganizationById(id);
  return isStorefrontServable(org) ? org : null;
}

/** Public check used by /api/public/store/[organizationId] routes. */
export async function isOrganizationStorefrontActive(organizationId: string): Promise<boolean> {
  return isStorefrontServable(await getOrganizationById(organizationId));
}
