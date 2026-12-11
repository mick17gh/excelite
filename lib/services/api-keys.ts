import { db } from "@/lib/db";

export type ApiScope =
  | "menu:read"
  | "menu:write"
  | "categories:read"
  | "branches:read"
  | "inventory:read"
  | "inventory:write"
  | "sales:read"
  | "sales:write"
  | "orders:read"
  | "orders:write"
  | "analytics:read"
  | "staff:read"
  | "reports:read"
  | "customers:read"
  | "customers:write"
  | "warehouse:read"
  | "warehouse:write"
  | "delivery:read"
  | "delivery:write"
  | "payments:read"
  | "payments:write";

export type ApiKeyAuthResult =
  | { ok: false; error: string; organizationId?: undefined; branchId?: undefined; scopes?: undefined }
  | { ok: true; error?: undefined; organizationId: string; branchId: string | null; scopes: Set<ApiScope> };

function parseScopes(scopes: string): Set<ApiScope> {
  const set = new Set<ApiScope>();
  for (const raw of scopes.split(",")) {
    const s = raw.trim();
    if (!s) continue;
    set.add(s as ApiScope);
  }
  return set;
}

export async function authenticateApiKey(
  apiKey: string | null,
  requiredScope?: ApiScope
): Promise<ApiKeyAuthResult> {
  if (!apiKey) return { ok: false, error: "Missing API key" };

  const record = await db.apiKey.findUnique({
    where: { key: apiKey },
    select: {
      isActive: true,
      scopes: true,
      branchId: true,
      organizationId: true,
      organization: { select: { suspendedAt: true } },
    },
  });

  if (!record) return { ok: false, error: "API key not found" };
  if (!record.isActive) return { ok: false, error: "API key is inactive" };
  if (record.organization.suspendedAt) return { ok: false, error: "Organization is suspended" };

  const scopes = parseScopes(record.scopes || "");
  if (requiredScope && !scopes.has(requiredScope)) {
    return { ok: false, error: "Insufficient scope" };
  }

  return { ok: true, organizationId: record.organizationId, branchId: record.branchId, scopes };
}

/** Branch filter for API key queries: the key's own branch, else any branch in its org. */
export function apiKeyBranchWhere(auth: { organizationId: string; branchId: string | null }) {
  return auth.branchId
    ? { id: auth.branchId, organizationId: auth.organizationId }
    : { organizationId: auth.organizationId };
}

