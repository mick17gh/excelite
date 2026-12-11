/** Shared print-hub queue rules (no I/O, safe to import anywhere). */

/** Polls while the business is closed are this far apart; the online window must exceed it. */
export const POLL_CLOSED_MS = 60_000;
/** A hub that hasn't polled for this long is treated as offline. */
export const HUB_ONLINE_WINDOW_MS = POLL_CLOSED_MS + 30_000;
/** A claimed job not confirmed within this window goes back to the queue. */
export const JOB_LEASE_MS = 45_000;
/** Jobs older than this are dropped instead of printing late. */
export const JOB_TTL_MS = 5 * 60_000;
/** Redis keeps finished jobs (for status checks) this long. */
export const JOB_RETENTION_SECONDS = 24 * 60 * 60;
export const JOB_MAX_ATTEMPTS = 3;
/** A failed job waits attempts × this before the next try (5 s, then 10 s). */
export const JOB_RETRY_DELAY_MS = 5_000;
export const JOB_MAX_BYTES = 256 * 1024;
export const JOB_MAX_COPIES = 5;
export const CLAIM_BATCH_SIZE = 5;
/** A token unknown to Redis is re-checked against Postgres at most this often. */
export const AUTH_MISS_TTL_SECONDS = 60 * 60;
export const SEEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export const POLL_BUSY_MS = 500;
export const POLL_ACTIVE_MS = 1_500;
/** Idle while open. Each idle poll is one Redis command. */
export const POLL_OPEN_IDLE_MS = 5_000;
/** A branch counts as "active" (faster polling) for this long after its last job. */
export const ACTIVE_WINDOW_MS = 2 * 60_000;

export const HUB_TOKEN_PREFIX = "sgph_";

export function isHubOnline(lastSeenAt: Date | string | number | null | undefined, now = Date.now()): boolean {
  if (lastSeenAt == null) return false;
  const seen =
    typeof lastSeenAt === "number"
      ? lastSeenAt
      : typeof lastSeenAt === "string"
        ? Date.parse(lastSeenAt)
        : lastSeenAt.getTime();
  return Number.isFinite(seen) && now - seen <= HUB_ONLINE_WINDOW_MS;
}

/** After a failed attempt: retry while attempts remain, otherwise give up. */
export function statusAfterFailure(attempts: number): "PENDING" | "FAILED" {
  return attempts >= JOB_MAX_ATTEMPTS ? "FAILED" : "PENDING";
}

/** How long the hub should wait before polling again. */
export function nextPollMs(opts: {
  claimed: number;
  lastJobAt: number | null;
  isOpen: boolean;
  now?: number;
}): number {
  if (opts.claimed > 0) return POLL_BUSY_MS;
  const now = opts.now ?? Date.now();
  if (opts.lastJobAt && now - opts.lastJobAt <= ACTIVE_WINDOW_MS) return POLL_ACTIVE_MS;
  return opts.isOpen ? POLL_OPEN_IDLE_MS : POLL_CLOSED_MS;
}

export function clampCopies(copies: unknown): number {
  const n = Math.floor(Number(copies));
  if (!Number.isFinite(n)) return 1;
  return Math.min(JOB_MAX_COPIES, Math.max(1, n));
}

/** `ph:seen:{hubId}` value is `"<epochMs>|<relayVersion>"`. */
export function parseSeen(value: string | null | undefined): { at: number; version: string | null } | null {
  if (!value) return null;
  const [at, version] = String(value).split("|");
  const ms = Number(at);
  return Number.isFinite(ms) ? { at: ms, version: version || null } : null;
}
