/**
 * Storefront URL helpers (safe for client, server and edge).
 *
 * A store is reachable at:
 *   - {appUrl}/s/{slug}                (always, when it has a slug)
 *   - https://{slug}.{ROOT_DOMAIN}     (when NEXT_PUBLIC_ROOT_DOMAIN is set)
 *   - https://{customDomain}           (once verified)
 * On subdomain/custom-domain hosts the middleware rewrites "/" to "/s/{slug}",
 * so in-store links use an empty base path there.
 */

export type StoreUrlInput = {
  storeSlug: string | null;
  customDomain?: string | null;
  customDomainVerified?: boolean;
};

export type StorePublicUrls = {
  path: string | null;
  subdomain: string | null;
  customDomain: string | null;
  primary: string | null;
};

function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function getStorePublicUrls(input: StoreUrlInput): StorePublicUrls {
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "").trim().toLowerCase();
  const path = input.storeSlug ? `${appUrl()}/s/${input.storeSlug}` : null;
  const subdomain = input.storeSlug && root ? `https://${input.storeSlug}.${root}` : null;
  const customDomain =
    input.customDomain && input.customDomainVerified ? `https://${input.customDomain}` : null;
  return { path, subdomain, customDomain, primary: customDomain ?? subdomain ?? path };
}

/** Prefix for in-store links: "/s/{slug}" on the shared app host, "" on a store's own host. */
export function storeBasePath(slug: string | null | undefined, onStoreHost = false): string {
  if (!slug || onStoreHost) return "";
  return `/s/${slug}`;
}

/** Joins a store base path with an in-store path ("/checkout", "/track?x=1"). */
export function storeHref(basePath: string, path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!basePath) return normalized;
  return normalized === "/" ? basePath : `${basePath}${normalized}`;
}
