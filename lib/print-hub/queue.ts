import "server-only";

import { baseDb } from "@/lib/db-base";
import {
  CLAIM_BATCH_SIZE,
  JOB_LEASE_MS,
  JOB_MAX_ATTEMPTS,
  JOB_RETENTION_MS,
  nextPollMs,
  shouldRecordSeen,
  statusAfterFailure,
} from "@/lib/print-hub/rules";
import { hashHubToken, readBearerHubToken } from "@/lib/print-hub/token";

const EMPTY_BYTES = new Uint8Array(0);

export type AuthenticatedHub = {
  id: string;
  name: string;
  branchId: string;
  branchName: string;
  lastSeenAt: Date | null;
};

export type ClaimedPrintJob = {
  id: string;
  kind: string;
  host: string;
  port: number;
  copies: number;
  dataBase64: string;
};

/** Resolve the hub from `Authorization: Bearer sgph_...`. Null when missing, revoked or suspended. */
export async function authenticateHub(authorization: string | null): Promise<AuthenticatedHub | null> {
  const token = readBearerHubToken(authorization);
  if (!token) return null;
  const hub = await baseDb.printHub.findUnique({
    where: { tokenHash: hashHubToken(token) },
    select: {
      id: true,
      name: true,
      isActive: true,
      branchId: true,
      lastSeenAt: true,
      branch: {
        select: { name: true, deletedAt: true, organization: { select: { suspendedAt: true } } },
      },
    },
  });
  if (!hub || !hub.isActive || hub.branch.deletedAt || hub.branch.organization?.suspendedAt) return null;
  return {
    id: hub.id,
    name: hub.name,
    branchId: hub.branchId,
    branchName: hub.branch.name,
    lastSeenAt: hub.lastSeenAt,
  };
}

async function recordSeen(hub: AuthenticatedHub, version: string | null, now: Date) {
  if (!shouldRecordSeen(hub.lastSeenAt, now.getTime())) return;
  await baseDb.printHub.update({
    where: { id: hub.id },
    data: { lastSeenAt: now, ...(version ? { lastSeenVersion: version.slice(0, 32) } : {}) },
  });
}

/** Fail expired jobs and jobs whose last lease ran out with no attempts left. */
async function expireJobs(branchId: string, now: Date) {
  const staleBefore = new Date(now.getTime() - JOB_LEASE_MS);
  await baseDb.printJob.updateMany({
    where: { branchId, status: { in: ["PENDING", "CLAIMED"] }, expiresAt: { lt: now } },
    data: { status: "FAILED", error: "Expired before it could print", finishedAt: now, data: EMPTY_BYTES },
  });
  await baseDb.printJob.updateMany({
    where: {
      branchId,
      status: "CLAIMED",
      claimedAt: { lt: staleBefore },
      attempts: { gte: JOB_MAX_ATTEMPTS },
    },
    data: { status: "FAILED", error: "Print hub did not confirm the job", finishedAt: now, data: EMPTY_BYTES },
  });
}

async function sweepOldJobs(branchId: string, now: Date) {
  await baseDb.printJob.deleteMany({
    where: {
      branchId,
      status: { in: ["PRINTED", "FAILED"] },
      createdAt: { lt: new Date(now.getTime() - JOB_RETENTION_MS) },
    },
  });
}

/**
 * Claim up to `max` jobs for the hub's branch. Each claim is a conditional update,
 * so two hubs on one branch never print the same job.
 */
export async function claimJobsForHub(
  hub: AuthenticatedHub,
  opts: { version?: string | null; max?: number } = {},
): Promise<{ jobs: ClaimedPrintJob[]; pollMs: number }> {
  const now = new Date();
  await recordSeen(hub, opts.version ?? null, now);
  await expireJobs(hub.branchId, now);
  if (Math.random() < 0.02) await sweepOldJobs(hub.branchId, now);

  const staleBefore = new Date(now.getTime() - JOB_LEASE_MS);
  const take = Math.min(CLAIM_BATCH_SIZE, Math.max(1, opts.max ?? CLAIM_BATCH_SIZE));
  const candidates = await baseDb.printJob.findMany({
    where: {
      branchId: hub.branchId,
      attempts: { lt: JOB_MAX_ATTEMPTS },
      OR: [{ status: "PENDING" }, { status: "CLAIMED", claimedAt: { lt: staleBefore } }],
    },
    orderBy: { createdAt: "asc" },
    take,
    select: { id: true, status: true, claimedAt: true },
  });

  const claimedIds: string[] = [];
  for (const job of candidates) {
    const { count } = await baseDb.printJob.updateMany({
      where: { id: job.id, status: job.status, claimedAt: job.claimedAt },
      data: { status: "CLAIMED", hubId: hub.id, claimedAt: now, attempts: { increment: 1 } },
    });
    if (count === 1) claimedIds.push(job.id);
  }

  const claimed = claimedIds.length
    ? await baseDb.printJob.findMany({
        where: { id: { in: claimedIds } },
        orderBy: { createdAt: "asc" },
        select: { id: true, kind: true, host: true, port: true, copies: true, data: true },
      })
    : [];

  const lastJob = claimed.length
    ? null
    : await baseDb.printJob.findFirst({
        where: { branchId: hub.branchId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });

  return {
    jobs: claimed.map((j) => ({
      id: j.id,
      kind: j.kind,
      host: j.host,
      port: j.port,
      copies: j.copies,
      dataBase64: Buffer.from(j.data).toString("base64"),
    })),
    pollMs: nextPollMs({ claimed: claimed.length, lastJobAt: lastJob?.createdAt ?? null, now: now.getTime() }),
  };
}

/** Hub reports the outcome of a job it claimed. Failures retry until attempts run out. */
export async function reportJobResult(
  hub: AuthenticatedHub,
  jobId: string,
  result: { ok: boolean; error?: string | null },
): Promise<{ status: "PRINTED" | "PENDING" | "FAILED" } | null> {
  const job = await baseDb.printJob.findFirst({
    where: { id: jobId, hubId: hub.id, branchId: hub.branchId, status: "CLAIMED" },
    select: { id: true, attempts: true },
  });
  if (!job) return null;

  const now = new Date();
  if (result.ok) {
    await baseDb.printJob.update({
      where: { id: job.id },
      data: { status: "PRINTED", error: null, finishedAt: now, data: EMPTY_BYTES },
    });
    return { status: "PRINTED" };
  }

  const status = statusAfterFailure(job.attempts);
  const error = (result.error || "Printer did not accept the job").slice(0, 500);
  await baseDb.printJob.update({
    where: { id: job.id },
    data:
      status === "FAILED"
        ? { status, error, finishedAt: now, data: EMPTY_BYTES }
        : { status, error, hubId: null, claimedAt: null },
  });
  return { status };
}
