/** Shared print-hub queue rules (no DB access, safe to import anywhere). */

/** A hub that hasn't polled for this long is treated as offline. */
export const HUB_ONLINE_WINDOW_MS = 60_000;
/** Refresh `lastSeenAt` at most this often to avoid a write per poll. */
export const HUB_SEEN_WRITE_INTERVAL_MS = 20_000;
/** A claimed job not confirmed within this window goes back to the queue. */
export const JOB_LEASE_MS = 45_000;
/** Jobs older than this are dropped instead of printing late. */
export const JOB_TTL_MS = 5 * 60_000;
export const JOB_MAX_ATTEMPTS = 3;
export const JOB_MAX_BYTES = 512 * 1024;
export const JOB_MAX_COPIES = 5;
export const CLAIM_BATCH_SIZE = 5;
/** Finished jobs are deleted after this long. */
export const JOB_RETENTION_MS = 3 * 24 * 60 * 60_000;

export const POLL_BUSY_MS = 500;
export const POLL_ACTIVE_MS = 1_500;
export const POLL_IDLE_MS = 3_000;
/** A branch counts as "active" (faster polling) for this long after its last job. */
export const ACTIVE_WINDOW_MS = 2 * 60_000;

export const HUB_TOKEN_PREFIX = "sgph_";

export function isHubOnline(lastSeenAt: Date | string | null | undefined, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const seen = typeof lastSeenAt === "string" ? Date.parse(lastSeenAt) : lastSeenAt.getTime();
  return Number.isFinite(seen) && now - seen <= HUB_ONLINE_WINDOW_MS;
}

export function shouldRecordSeen(lastSeenAt: Date | null, now = Date.now()): boolean {
  return !lastSeenAt || now - lastSeenAt.getTime() >= HUB_SEEN_WRITE_INTERVAL_MS;
}

/** After a failed attempt: retry while attempts remain, otherwise give up. */
export function statusAfterFailure(attempts: number): "PENDING" | "FAILED" {
  return attempts >= JOB_MAX_ATTEMPTS ? "FAILED" : "PENDING";
}

/** How long the hub should wait before polling again. */
export function nextPollMs(opts: { claimed: number; lastJobAt: Date | null; now?: number }): number {
  if (opts.claimed > 0) return POLL_BUSY_MS;
  const now = opts.now ?? Date.now();
  if (opts.lastJobAt && now - opts.lastJobAt.getTime() <= ACTIVE_WINDOW_MS) return POLL_ACTIVE_MS;
  return POLL_IDLE_MS;
}

export function clampCopies(copies: unknown): number {
  const n = Math.floor(Number(copies));
  if (!Number.isFinite(n)) return 1;
  return Math.min(JOB_MAX_COPIES, Math.max(1, n));
}
