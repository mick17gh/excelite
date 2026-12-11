import { AsyncLocalStorage } from "node:async_hooks";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { baseDb } from "@/lib/db-base";

/**
 * How queries on organization-owned tables are filtered.
 * - tenant: only rows belonging to `organizationId`
 * - system: no filter (scripts, cron, platform console) — must be explicit
 * - deny:   no organization could be resolved for this request; match nothing
 */
export type TenantState =
  | { mode: "tenant"; organizationId: string }
  | { mode: "system" }
  | { mode: "deny" };

import { TENANT_HOST_HEADER, TENANT_ORG_HEADER, TENANT_SLUG_HEADER } from "@/lib/tenant/headers";

export { TENANT_HOST_HEADER, TENANT_ORG_HEADER, TENANT_SLUG_HEADER };

declare global {
  var tenantStorage: AsyncLocalStorage<TenantState> | undefined;
}

// Must be shared across module instances: the cached Prisma client in lib/db.ts
// outlives HMR reloads and bundler layers, and reads whichever storage it first saw.
const tenantStorage = (globalThis.tenantStorage ??= new AsyncLocalStorage<TenantState>());

// Prisma queries are lazy thenables that only execute when awaited, so start
// them inside the context; otherwise they run after it has exited.
function runInState<T>(state: TenantState, fn: () => T): T {
  return tenantStorage.run(state, () => {
    const result = fn();
    if (result && typeof (result as { then?: unknown }).then === "function") {
      return Promise.resolve(result) as T;
    }
    return result;
  });
}

/** Run `fn` with queries scoped to one organization. */
export function runWithTenant<T>(organizationId: string, fn: () => T): T {
  return runInState({ mode: "tenant", organizationId }, fn);
}

/** Run `fn` without organization filtering. Platform/cron code only. */
export function runAsSystem<T>(fn: () => T): T {
  return runInState({ mode: "system" }, fn);
}

const requestStates = new WeakMap<object, Promise<TenantState>>();

function isOutsideRequestScope(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("outside a request scope");
}

async function resolveApiKeyOrg(apiKey: string): Promise<string | null> {
  const record = await baseDb.apiKey.findUnique({
    where: { key: apiKey },
    select: { organizationId: true, isActive: true },
  });
  return record?.isActive ? record.organizationId : null;
}

async function resolveSlugOrg(slug: string): Promise<string | null> {
  const org = await baseDb.organization.findUnique({
    where: { storeSlug: slug },
    select: { id: true },
  });
  return org?.id ?? null;
}

async function resolveCustomDomainOrg(host: string): Promise<string | null> {
  const org = await baseDb.organization.findUnique({
    where: { customDomain: host },
    select: { id: true, customDomainVerifiedAt: true },
  });
  return org?.customDomainVerifiedAt ? org.id : null;
}

async function resolveFromHeaders(h: Headers): Promise<TenantState> {
  // Server actions POST to the current page URL; on a storefront page that must not
  // switch a signed-in user into the store's organization.
  if (h.has("next-action")) return resolveFromSession();

  const headerOrg = h.get(TENANT_ORG_HEADER);
  if (headerOrg) return { mode: "tenant", organizationId: headerOrg };

  const headerSlug = h.get(TENANT_SLUG_HEADER);
  if (headerSlug) {
    const orgId = await resolveSlugOrg(headerSlug);
    return orgId ? { mode: "tenant", organizationId: orgId } : { mode: "deny" };
  }

  const headerHost = h.get(TENANT_HOST_HEADER);
  if (headerHost) {
    const orgId = await resolveCustomDomainOrg(headerHost);
    return orgId ? { mode: "tenant", organizationId: orgId } : { mode: "deny" };
  }

  const apiKey = h.get("x-api-key");
  if (apiKey) {
    const orgId = await resolveApiKeyOrg(apiKey);
    return orgId ? { mode: "tenant", organizationId: orgId } : { mode: "deny" };
  }

  return resolveFromSession();
}

async function resolveFromSession(): Promise<TenantState> {
  const { getRequestSession, resolveOrganizationIdForSession } = await import(
    "@/lib/permissions/require"
  );
  const session = await getRequestSession();
  if (!session?.user?.id) return { mode: "deny" };
  const organizationId = await resolveOrganizationIdForSession(session.user.id);
  return organizationId ? { mode: "tenant", organizationId } : { mode: "deny" };
}

/** Tenant state for the current async context / request. */
export async function getTenantState(): Promise<TenantState> {
  const explicit = tenantStorage.getStore();
  if (explicit) return explicit;

  let h: Headers;
  try {
    h = (await headers()) as unknown as Headers;
  } catch (error) {
    unstable_rethrow(error);
    // Plain scripts (seed, migrations, tsx) have no request: unscoped.
    if (isOutsideRequestScope(error)) return { mode: "system" };
    return { mode: "deny" };
  }

  let pending = requestStates.get(h);
  if (!pending) {
    pending = resolveFromHeaders(h).catch((error) => {
      console.error("[tenant] Failed to resolve organization for request:", error);
      return { mode: "deny" } as TenantState;
    });
    requestStates.set(h, pending);
  }
  return pending;
}
