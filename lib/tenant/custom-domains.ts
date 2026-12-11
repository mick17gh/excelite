import "server-only";

import { baseDb } from "@/lib/db-base";
import { normalizeCustomDomain } from "@/lib/tenant/host";

/**
 * Custom storefront domains are attached to the Vercel project via the Domains API
 * (VERCEL_TOKEN, VERCEL_PROJECT_ID, optional VERCEL_TEAM_ID). Without those env vars,
 * domains are stored but only platform staff can mark them verified manually.
 */

type Result<T> = { success: true; data: T } | { success: false; error: string };

export type CustomDomainDnsRecord = { type: string; name: string; value: string; reason?: string };

export type CustomDomainStatus = {
  domain: string | null;
  verified: boolean;
  automation: boolean;
  records: CustomDomainDnsRecord[];
  message?: string;
};

const VERCEL_API = "https://api.vercel.com";
const DEFAULT_CNAME_TARGET = "cname.vercel-dns.com";
const DEFAULT_APEX_A = "76.76.21.21";

function vercelConfig() {
  const token = process.env.VERCEL_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID;
  if (!token || !projectId) return null;
  return { token, projectId, teamId: process.env.VERCEL_TEAM_ID || null };
}

export function isDomainAutomationConfigured(): boolean {
  return vercelConfig() !== null;
}

type VercelBody = {
  verified?: boolean;
  misconfigured?: boolean;
  verification?: { type: string; domain: string; value: string }[];
  error?: { code?: string; message?: string };
} | null;

async function vercelFetch(
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; body: VercelBody }> {
  const cfg = vercelConfig();
  if (!cfg) return { ok: false, status: 0, body: null };
  const url = new URL(`${VERCEL_API}${path}`);
  if (cfg.teamId) url.searchParams.set("teamId", cfg.teamId);
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  let body: VercelBody = null;
  try {
    body = (await res.json()) as VercelBody;
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

function isApex(domain: string): boolean {
  return domain.split(".").length === 2;
}

/** DNS records the customer must add, regardless of automation. */
export function expectedDnsRecords(domain: string): CustomDomainDnsRecord[] {
  return isApex(domain)
    ? [{ type: "A", name: "@", value: DEFAULT_APEX_A }]
    : [{ type: "CNAME", name: domain.split(".")[0] ?? domain, value: DEFAULT_CNAME_TARGET }];
}

async function addDomainToProject(domain: string): Promise<string | null> {
  const cfg = vercelConfig();
  if (!cfg) return null;
  const res = await vercelFetch(`/v10/projects/${cfg.projectId}/domains`, {
    method: "POST",
    body: JSON.stringify({ name: domain }),
  });
  if (res.ok) return null;
  const code = res.body?.error?.code;
  if (code === "domain_already_in_use" || code === "domain_already_exists") {
    // Already attached to this project is fine; another project is not.
    const existing = await vercelFetch(`/v9/projects/${cfg.projectId}/domains/${domain}`);
    if (existing.ok) return null;
  }
  return res.body?.error?.message || "Could not add the domain to the hosting project";
}

async function removeDomainFromProject(domain: string): Promise<void> {
  const cfg = vercelConfig();
  if (!cfg) return;
  await vercelFetch(`/v9/projects/${cfg.projectId}/domains/${domain}`, { method: "DELETE" });
}

/** Stores the domain (unverified) and attaches it to the hosting project. */
export async function applyCustomDomainChange(
  organizationId: string,
  rawDomain: string | null,
): Promise<Result<{ domain: string | null }>> {
  const org = await baseDb.organization.findUnique({
    where: { id: organizationId },
    select: { customDomain: true },
  });
  if (!org) return { success: false, error: "Organization not found" };

  const domain = rawDomain ? normalizeCustomDomain(rawDomain) : null;
  if (rawDomain && !domain) {
    return { success: false, error: "Enter a valid domain such as shop.example.com" };
  }
  if (domain === org.customDomain) return { success: true, data: { domain } };

  if (domain) {
    const taken = await baseDb.organization.findUnique({
      where: { customDomain: domain },
      select: { id: true },
    });
    if (taken && taken.id !== organizationId) {
      return { success: false, error: "That domain is already used by another store" };
    }
    const addError = await addDomainToProject(domain);
    if (addError) return { success: false, error: addError };
  }

  if (org.customDomain) await removeDomainFromProject(org.customDomain);

  await baseDb.organization.update({
    where: { id: organizationId },
    data: { customDomain: domain, customDomainVerifiedAt: null },
  });

  return { success: true, data: { domain } };
}

export async function getCustomDomainStatus(organizationId: string): Promise<CustomDomainStatus | null> {
  const org = await baseDb.organization.findUnique({
    where: { id: organizationId },
    select: { customDomain: true, customDomainVerifiedAt: true },
  });
  if (!org) return null;
  return {
    domain: org.customDomain,
    verified: Boolean(org.customDomainVerifiedAt),
    automation: isDomainAutomationConfigured(),
    records: org.customDomain ? expectedDnsRecords(org.customDomain) : [],
  };
}

/**
 * Re-checks DNS/ownership with Vercel and records the result.
 * `allowManual` (platform staff only) marks the domain verified when automation is off.
 */
export async function verifyCustomDomain(
  organizationId: string,
  opts: { allowManual?: boolean } = {},
): Promise<Result<{ verified: boolean; message?: string }>> {
  const org = await baseDb.organization.findUnique({
    where: { id: organizationId },
    select: { customDomain: true },
  });
  if (!org) return { success: false, error: "Organization not found" };
  if (!org.customDomain) return { success: false, error: "No custom domain set" };
  const domain = org.customDomain;

  const cfg = vercelConfig();
  if (!cfg) {
    if (!opts.allowManual) {
      return {
        success: false,
        error: "Automatic domain verification isn't configured. Ask platform support to verify it.",
      };
    }
    await baseDb.organization.update({
      where: { id: organizationId },
      data: { customDomainVerifiedAt: new Date() },
    });
    return { success: true, data: { verified: true, message: "Marked verified manually" } };
  }

  const verify = await vercelFetch(`/v9/projects/${cfg.projectId}/domains/${domain}/verify`, {
    method: "POST",
  });
  const config = await vercelFetch(`/v6/domains/${domain}/config`);

  const ownershipVerified = verify.ok && verify.body?.verified !== false;
  const misconfigured = config.ok ? Boolean(config.body?.misconfigured) : true;
  const verified = ownershipVerified && !misconfigured;

  await baseDb.organization.update({
    where: { id: organizationId },
    data: { customDomainVerifiedAt: verified ? new Date() : null },
  });

  let message: string | undefined;
  if (!ownershipVerified) {
    const txt = verify.body?.verification?.[0];
    message = txt
      ? `Add a ${txt.type} record for ${txt.domain} with value ${txt.value}, then verify again.`
      : verify.body?.error?.message || "Domain ownership could not be verified yet.";
  } else if (misconfigured) {
    const [record] = expectedDnsRecords(domain);
    message = `DNS isn't pointing here yet. Add ${record.type} ${record.name} → ${record.value} and try again (DNS can take a while).`;
  }

  return { success: true, data: { verified, message } };
}
