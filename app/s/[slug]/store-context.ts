import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { STORE_HOST_HEADER, TENANT_HOST_HEADER } from "@/lib/tenant/headers";
import {
  getOrganizationByCustomDomain,
  getStorefrontOrgBySlug,
  isStorefrontServable,
  type StorefrontOrg,
} from "@/lib/tenant/storefront-org";
import { storeBasePath } from "@/lib/tenant/store-urls";

/** Path segment the middleware uses when rewriting a custom-domain request. */
const CUSTOM_HOST_SEGMENT = "_host";

export type StoreRouteContext = {
  org: StorefrontOrg;
  /** "" on the store's own subdomain/custom domain, "/s/{slug}" on the shared app host. */
  basePath: string;
};

/** Servable store for a /s/[slug] segment (or the custom domain behind "_host"). */
export async function resolveStoreForSegment(
  segment: string,
  requestHeaders: Headers,
): Promise<{ org: StorefrontOrg; onStoreHost: boolean } | null> {
  const onStoreHost = requestHeaders.get(STORE_HOST_HEADER) === "1";
  if (segment === CUSTOM_HOST_SEGMENT) {
    const host = requestHeaders.get(TENANT_HOST_HEADER);
    if (!onStoreHost || !host) return null;
    const org = await getOrganizationByCustomDomain(host);
    return org && isStorefrontServable(org) ? { org, onStoreHost } : null;
  }
  const org = await getStorefrontOrgBySlug(segment);
  return org ? { org, onStoreHost } : null;
}

/** Servable store for /s/[slug] routes, or 404. */
export const getStoreRouteContext = cache(async (slug: string): Promise<StoreRouteContext> => {
  const resolved = await resolveStoreForSegment(slug, (await headers()) as unknown as Headers);
  if (!resolved) notFound();
  return {
    org: resolved.org,
    basePath: storeBasePath(resolved.org.storeSlug, resolved.onStoreHost),
  };
});
