import { describe, expect, it } from "vitest";
import {
  HUB_ONLINE_WINDOW_MS,
  JOB_MAX_ATTEMPTS,
  POLL_ACTIVE_MS,
  POLL_BUSY_MS,
  POLL_CLOSED_MS,
  POLL_OPEN_IDLE_MS,
  clampCopies,
  isHubOnline,
  nextPollMs,
  parseSeen,
  statusAfterFailure,
} from "@/lib/print-hub/rules";
import { generateHubToken, hashHubToken, hubTokenPrefix, readBearerHubToken } from "@/lib/print-hub/token";

const NOW = Date.parse("2026-12-11T12:00:00.000Z");

describe("isHubOnline", () => {
  it("is online within the window", () => {
    expect(isHubOnline(NOW - 10_000, NOW)).toBe(true);
    expect(isHubOnline(new Date(NOW - HUB_ONLINE_WINDOW_MS).toISOString(), NOW)).toBe(true);
  });

  it("stays online across a closed-hours poll gap", () => {
    expect(HUB_ONLINE_WINDOW_MS).toBeGreaterThan(POLL_CLOSED_MS);
    expect(isHubOnline(NOW - POLL_CLOSED_MS - 5_000, NOW)).toBe(true);
  });

  it("is offline when never seen or stale", () => {
    expect(isHubOnline(null, NOW)).toBe(false);
    expect(isHubOnline(NOW - HUB_ONLINE_WINDOW_MS - 1, NOW)).toBe(false);
    expect(isHubOnline("not a date", NOW)).toBe(false);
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
    expect(nextPollMs({ claimed: 2, lastJobAt: null, isOpen: false, now: NOW })).toBe(POLL_BUSY_MS);
  });

  it("polls faster while the branch is printing, even after hours", () => {
    expect(nextPollMs({ claimed: 0, lastJobAt: NOW - 30_000, isOpen: false, now: NOW })).toBe(POLL_ACTIVE_MS);
  });

  it("idles slower when open and much slower when closed", () => {
    expect(nextPollMs({ claimed: 0, lastJobAt: null, isOpen: true, now: NOW })).toBe(POLL_OPEN_IDLE_MS);
    expect(nextPollMs({ claimed: 0, lastJobAt: NOW - 10 * 60_000, isOpen: false, now: NOW })).toBe(POLL_CLOSED_MS);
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

describe("parseSeen", () => {
  it("reads epoch and version", () => {
    expect(parseSeen("1765454400000|1.2.0")).toEqual({ at: 1765454400000, version: "1.2.0" });
    expect(parseSeen("1765454400000|")).toEqual({ at: 1765454400000, version: null });
    expect(parseSeen(null)).toBeNull();
    expect(parseSeen("garbage")).toBeNull();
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
