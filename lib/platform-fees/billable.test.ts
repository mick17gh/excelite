import { describe, expect, it } from "vitest";
import { billableWhere, excludedWhere, parseBillingPeriod } from "@/lib/platform-fees/billable";

describe("parseBillingPeriod", () => {
  it("returns an inclusive UTC range", () => {
    const period = parseBillingPeriod("2026-11-01", "2026-11-30");
    expect(period?.start.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(period?.end.toISOString()).toBe("2026-11-30T23:59:59.999Z");
  });

  it("accepts a single day", () => {
    const period = parseBillingPeriod("2026-11-05", "2026-11-05");
    expect(period?.start.toISOString()).toBe("2026-11-05T00:00:00.000Z");
    expect(period?.end.toISOString()).toBe("2026-11-05T23:59:59.999Z");
  });

  it("rejects invalid or reversed dates", () => {
    expect(parseBillingPeriod("2026-11-30", "2026-11-01")).toBeNull();
    expect(parseBillingPeriod("11/01/2026", "2026-11-30")).toBeNull();
    expect(parseBillingPeriod("2026-13-01", "2026-13-02")).toBeNull();
  });
});

describe("billable and excluded filters", () => {
  const period = parseBillingPeriod("2026-11-01", "2026-11-30")!;

  it("bills only OPEN rows whose order is still paid and not cancelled", () => {
    expect(billableWhere("org1", period)).toEqual({
      organizationId: "org1",
      status: "OPEN",
      order: { paymentStatus: "PAID", status: { not: "CANCELLED" } },
      createdAt: { gte: period.start, lte: period.end },
    });
  });

  it("omits the date filter for the open balance", () => {
    expect(billableWhere("org1")).not.toHaveProperty("createdAt");
  });

  it("excludes OPEN rows whose order was refunded or cancelled", () => {
    expect(excludedWhere("org1", period)).toEqual({
      organizationId: "org1",
      status: "OPEN",
      OR: [{ order: { paymentStatus: { not: "PAID" } } }, { order: { status: "CANCELLED" } }],
      createdAt: { gte: period.start, lte: period.end },
    });
  });
});
