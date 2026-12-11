/**
 * Request headers the middleware sets for public storefront requests (edge-safe module).
 * Client-sent copies are always stripped by the middleware.
 */
export const TENANT_ORG_HEADER = "x-servgo-tenant-org";
export const TENANT_SLUG_HEADER = "x-servgo-tenant-slug";
export const TENANT_HOST_HEADER = "x-servgo-tenant-host";
/** "1" when the request reached /s/{slug} via a store subdomain or custom domain rewrite. */
export const STORE_HOST_HEADER = "x-servgo-store-host";

export const TENANT_HEADERS = [
  TENANT_ORG_HEADER,
  TENANT_SLUG_HEADER,
  TENANT_HOST_HEADER,
  STORE_HOST_HEADER,
] as const;
