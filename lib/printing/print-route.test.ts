import { describe, expect, it } from "vitest";
import { needsRelayCheck, resolveNetworkDelivery } from "@/lib/printing/print-route";

const base = { preference: "auto" as const, hasPrintHub: true, relayStatus: "unknown" as const, mobile: false };

describe("resolveNetworkDelivery", () => {
  it("uses the relay when the branch has no hub", () => {
    expect(resolveNetworkDelivery({ ...base, hasPrintHub: false, mobile: true })).toEqual({
      route: "relay",
      hubFallback: false,
    });
  });

  it("sends phones and tablets to the hub", () => {
    expect(resolveNetworkDelivery({ ...base, mobile: true })).toEqual({ route: "hub", hubFallback: false });
  });

  it("prefers the relay on computers, falling back to the hub", () => {
    expect(resolveNetworkDelivery({ ...base, relayStatus: "online" })).toEqual({ route: "relay", hubFallback: true });
    expect(resolveNetworkDelivery(base)).toEqual({ route: "relay", hubFallback: true });
    expect(resolveNetworkDelivery({ ...base, relayStatus: "offline" })).toEqual({ route: "hub", hubFallback: false });
  });

  it("honours the per-device preference", () => {
    expect(resolveNetworkDelivery({ ...base, preference: "hub" })).toEqual({ route: "hub", hubFallback: false });
    expect(resolveNetworkDelivery({ ...base, preference: "relay", mobile: true })).toEqual({
      route: "relay",
      hubFallback: false,
    });
  });
});

describe("needsRelayCheck", () => {
  it("skips the relay check when the hub is always used", () => {
    expect(needsRelayCheck({ preference: "auto", hasPrintHub: true, mobile: true })).toBe(false);
    expect(needsRelayCheck({ preference: "hub", hasPrintHub: true, mobile: false })).toBe(false);
  });

  it("checks the relay otherwise", () => {
    expect(needsRelayCheck({ preference: "auto", hasPrintHub: true, mobile: false })).toBe(true);
    expect(needsRelayCheck({ preference: "auto", hasPrintHub: false, mobile: true })).toBe(true);
    expect(needsRelayCheck({ preference: "relay", hasPrintHub: true, mobile: true })).toBe(true);
  });
});
