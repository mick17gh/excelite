import { describe, expect, it } from "vitest";
import { computePlatformFee, type PlatformFeeRules } from "@/lib/platform-fees/calculate";

const percent = (p: number, base: PlatformFeeRules["base"] = "AFTER_TAX"): PlatformFeeRules => ({
  mode: "PERCENT",
  base,
  percent: p,
  flatAmount: 0,
});

describe("computePlatformFee", () => {
  const order = { subtotal: 100, total: 115 };

  it("charges a percent of the total after tax", () => {
    expect(computePlatformFee(percent(2), order)).toEqual({ basis: 115, fee: 2.3 });
  });

  it("charges a percent of the subtotal before tax", () => {
    expect(computePlatformFee(percent(2, "BEFORE_TAX"), order)).toEqual({ basis: 100, fee: 2 });
  });

  it("charges a flat amount regardless of basis", () => {
    const rules: PlatformFeeRules = { mode: "FLAT", base: "AFTER_TAX", percent: 0, flatAmount: 1.5 };
    expect(computePlatformFee(rules, order)).toEqual({ basis: 115, fee: 1.5 });
  });

  it("skips a zero rate", () => {
    expect(computePlatformFee(percent(0), order)).toBeNull();
    const flat: PlatformFeeRules = { mode: "FLAT", base: "AFTER_TAX", percent: 5, flatAmount: 0 };
    expect(computePlatformFee(flat, order)).toBeNull();
  });

  it("skips a zero basis", () => {
    expect(computePlatformFee(percent(5), { subtotal: 0, total: 0 })).toBeNull();
  });

  it("rounds to 2 decimal places and skips fees that round to zero", () => {
    expect(computePlatformFee(percent(1.5), { subtotal: 33.33, total: 33.33 })).toEqual({
      basis: 33.33,
      fee: 0.5,
    });
    expect(computePlatformFee(percent(0.01), { subtotal: 10, total: 10 })).toBeNull();
  });
});
