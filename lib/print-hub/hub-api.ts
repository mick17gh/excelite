import "server-only";

import { getStoreAvailabilityByHours, type BusinessHours } from "@/lib/storefront/hours";
import { nextPollMs } from "@/lib/print-hub/rules";
import { claimJobs, reportJob, type ClaimedPrintJob } from "@/lib/print-hub/store";
import { restoreHubAuth } from "@/lib/print-hub/sync";
import { hashHubToken, readBearerHubToken } from "@/lib/print-hub/token";

export type HubApiError = { status: 401 | 403 | 404 | 503; error: string };

const INVALID: HubApiError = { status: 401, error: "Invalid or revoked print hub token" };
const SUSPENDED: HubApiError = { status: 403, error: "Organization is suspended" };
const UNAVAILABLE: HubApiError = { status: 503, error: "Could not verify the hub right now, try again shortly" };

async function tryRestore(tokenHash: string): Promise<boolean | "unavailable"> {
  try {
    return await restoreHubAuth(tokenHash);
  } catch (error) {
    console.error("[print-hub] restore failed", error);
    return "unavailable";
  }
}

function tokenHashFrom(authorization: string | null): string | null {
  const token = readBearerHubToken(authorization);
  return token ? hashHubToken(token) : null;
}

function isOpenNow(hoursJson: string | null, timeZone: string | null): boolean {
  if (!hoursJson) return true;
  try {
    return getStoreAvailabilityByHours(JSON.parse(hoursJson) as BusinessHours, timeZone).isOpenNow;
  } catch {
    return true;
  }
}

/** Hub poll: claim waiting jobs. Redis only, unless the token needs restoring from Postgres. */
export async function hubClaim(
  authorization: string | null,
  body: { version?: unknown; max?: unknown },
): Promise<
  | { ok: true; hub: { id: string; name: string; branchName: string }; jobs: ClaimedPrintJob[]; pollMs: number }
  | ({ ok: false } & HubApiError)
> {
  const tokenHash = tokenHashFrom(authorization);
  if (!tokenHash) return { ok: false, ...INVALID };
  const version = typeof body.version === "string" ? body.version : null;
  const max = typeof body.max === "number" ? body.max : undefined;

  let result = await claimJobs(tokenHash, version, max);
  if (result.kind === "noauth") {
    const restored = await tryRestore(tokenHash);
    if (restored === "unavailable") return { ok: false, ...UNAVAILABLE };
    if (restored) result = await claimJobs(tokenHash, version, max);
  }
  if (result.kind === "suspended") return { ok: false, ...SUSPENDED };
  if (result.kind !== "ok") return { ok: false, ...INVALID };

  return {
    ok: true,
    hub: { id: result.hub.id, name: result.hub.name, branchName: result.hub.branchName },
    jobs: result.jobs,
    pollMs: nextPollMs({
      claimed: result.jobs.length,
      lastJobAt: result.lastJobAt,
      isOpen: isOpenNow(result.hours, result.timeZone),
    }),
  };
}

export async function hubReport(
  authorization: string | null,
  jobId: string,
  result: { ok: boolean; error?: string | null },
): Promise<{ ok: true; status: "PRINTED" | "PENDING" | "FAILED" } | ({ ok: false } & HubApiError)> {
  const tokenHash = tokenHashFrom(authorization);
  if (!tokenHash) return { ok: false, ...INVALID };
  const outcome = await reportJob(tokenHash, jobId, result);
  if (outcome === "noauth") return { ok: false, ...INVALID };
  if (outcome === "notfound") return { ok: false, status: 404, error: "Job not found or not claimed by this hub" };
  return { ok: true, status: outcome };
}
