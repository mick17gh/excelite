import { describe, expect, it } from "vitest";
import {
  HUB_ONLINE_WINDOW_MS,
  HUB_SEEN_WRITE_INTERVAL_MS,
  JOB_MAX_ATTEMPTS,
  POLL_ACTIVE_MS,
  POLL_BUSY_MS,
  POLL_IDLE_MS,
  clampCopies,
  isHubOnline,
  nextPollMs,
  shouldRecordSeen,
  statusAfterFailure,
} from "@/lib/print-hub/rules";
import { hashHubToken, hubTokenPrefix, generateHubToken, readBearerHubToken } from "@/lib/print-hub/token";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");

describe("isHubOnline", () => {
  it("is online within the window", () => {
    expect(isHubOnline(new Date(NOW - 10_000), NOW)).toBe(true);
    expect(isHubOnline(new Date(NOW - HUB_ONLINE_WINDOW_MS).toISOString(), NOW)).toBe(true);
  });

  it("is offline when never seen or stale", () => {
    expect(isHubOnline(null, NOW)).toBe(false);
    expect(isHubOnline(new Date(NOW - HUB_ONLINE_WINDOW_MS - 1), NOW)).toBe(false);
    expect(isHubOnline("not a date", NOW)).toBe(false);
  });
});

describe("shouldRecordSeen", () => {
  it("throttles lastSeenAt writes", () => {
    expect(shouldRecordSeen(null, NOW)).toBe(true);
    expect(shouldRecordSeen(new Date(NOW - 1_000), NOW)).toBe(false);
    expect(shouldRecordSeen(new Date(NOW - HUB_SEEN_WRITE_INTERVAL_MS), NOW)).toBe(true);
  });
});

describe("statusAfterFailure", () => {
  it("retries until attempts run out", () => {
    expect(statusAfterFailure(1)).toBe("PENDING");
    expect(statusAfterFailure(JOB_MAX_ATTEMPTS - 1)).toBe("PENDING");
    expect(statusAfterFailure(JOB_MAX_ATTEMPTS)).toBe("FAILED");
  });
});

describe("nextPollMs", () => {
  it("polls again quickly after claiming jobs", () => {
    expect(nextPollMs({ claimed: 2, lastJobAt: null, now: NOW })).toBe(POLL_BUSY_MS);
  });

  it("polls faster while the branch is printing", () => {
    expect(nextPollMs({ claimed: 0, lastJobAt: new Date(NOW - 30_000), now: NOW })).toBe(POLL_ACTIVE_MS);
  });

  it("slows down when idle", () => {
    expect(nextPollMs({ claimed: 0, lastJobAt: null, now: NOW })).toBe(POLL_IDLE_MS);
    expect(nextPollMs({ claimed: 0, lastJobAt: new Date(NOW - 10 * 60_000), now: NOW })).toBe(POLL_IDLE_MS);
  });
});

describe("clampCopies", () => {
  it("keeps copies between 1 and 5", () => {
    expect(clampCopies(0)).toBe(1);
    expect(clampCopies(3.7)).toBe(3);
    expect(clampCopies(99)).toBe(5);
    expect(clampCopies("abc")).toBe(1);
  });
});

describe("hub tokens", () => {
  it("generates prefixed random tokens with a stable hash", () => {
    const a = generateHubToken();
    const b = generateHubToken();
    expect(a.startsWith("sgph_")).toBe(true);
    expect(a).not.toBe(b);
    expect(hashHubToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashHubToken(a)).toBe(hashHubToken(a));
    expect(hubTokenPrefix(a)).toHaveLength(11);
  });

  it("reads only hub bearer tokens", () => {
    expect(readBearerHubToken("Bearer sgph_abc123")).toBe("sgph_abc123");
    expect(readBearerHubToken("bearer  sgph_abc123 ")).toBe("sgph_abc123");
    expect(readBearerHubToken("Bearer sk_live_123")).toBeNull();
    expect(readBearerHubToken("sgph_abc123")).toBeNull();
    expect(readBearerHubToken(null)).toBeNull();
  });
});
