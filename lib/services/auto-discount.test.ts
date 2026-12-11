import { describe, expect, it } from "vitest";
import {
  autoDiscountLabel,
  computeOrderDiscount,
  resolveAutoDiscountAmount,
  resolveChannelDiscountAmount,
  validateDiscountValue,
} from "./auto-discount";
import { computeOrderTaxAmounts } from "./tax-calculation";

const percent10 = {
  autoDiscountEnabled: true,
  autoDiscountMode: "PERCENT",
  autoDiscountValue: 10,
  autoDiscountName: "Happy customer",
  storefrontDiscountEnabled: true,
  storefrontDiscountMode: "PERCENT",
  storefrontDiscountValue: 5,
  storefrontDiscountName: "Web deal",
};

describe("resolveAutoDiscountAmount", () => {
  it("returns 0 when disabled", () => {
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountEnabled: false }, 100)).toBe(0);
  });

  it("returns 0 for zero, negative or invalid values", () => {
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: 0 }, 100)).toBe(0);
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: -5 }, 100)).toBe(0);
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: "abc" }, 100)).toBe(0);
  });

  it("applies percentages", () => {
    expect(resolveAutoDiscountAmount(percent10, 100)).toBe(10);
    expect(resolveAutoDiscountAmount(percent10, 33.33)).toBe(3.33);
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: 100 }, 80)).toBe(80);
  });

  it("caps percentages above 100", () => {
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: 150 }, 80)).toBe(80);
  });

  it("caps a fixed amount at the bill", () => {
    const amount = { ...percent10, autoDiscountMode: "AMOUNT", autoDiscountValue: 50 };
    expect(resolveAutoDiscountAmount(amount, 120)).toBe(50);
    expect(resolveAutoDiscountAmount(amount, 30)).toBe(30);
  });

  it("accepts Decimal-like values", () => {
    expect(resolveAutoDiscountAmount({ ...percent10, autoDiscountValue: { toString: () => "20" } }, 50)).toBe(10);
  });
});

describe("resolveChannelDiscountAmount", () => {
  it("uses the storefront discount for ONLINE", () => {
    expect(resolveChannelDiscountAmount(percent10, 100, "ONLINE")).toEqual({ amount: 5, label: "Web deal" });
  });

  it("uses the automatic discount for other sources", () => {
    expect(resolveChannelDiscountAmount(percent10, 100, "POS")).toEqual({ amount: 10, label: "Happy customer" });
    expect(resolveChannelDiscountAmount(percent10, 100, "CALL_CENTER").amount).toBe(10);
  });

  it("returns a null label when nothing applies", () => {
    expect(resolveChannelDiscountAmount({}, 100, "POS")).toEqual({ amount: 0, label: null });
  });
});

describe("autoDiscountLabel", () => {
  it("falls back to Discount", () => {
    expect(autoDiscountLabel({ autoDiscountName: "  " })).toBe("Discount");
  });
});

describe("computeOrderDiscount", () => {
  it("stacks auto and manual discounts", () => {
    const r = computeOrderDiscount({ branch: percent10, lineTotal: 100, source: "POS", manualDiscount: 5 });
    expect(r).toEqual({
      autoAmount: 10,
      autoLabel: "Happy customer",
      manualAmount: 5,
      manualReason: "Manual discount",
      total: 15,
    });
  });

  it("caps the stacked total at the subtotal", () => {
    const r = computeOrderDiscount({ branch: percent10, lineTotal: 20, source: "POS", manualDiscount: 50, manualReason: "VIP" });
    expect(r.autoAmount).toBe(2);
    expect(r.manualAmount).toBe(18);
    expect(r.manualReason).toBe("VIP");
    expect(r.total).toBe(20);
  });

  it("ignores a zero manual discount", () => {
    const r = computeOrderDiscount({ branch: {}, lineTotal: 20, manualDiscount: 0 });
    expect(r).toEqual({ autoAmount: 0, autoLabel: null, manualAmount: 0, manualReason: null, total: 0 });
  });

  it("applies tax after the discount on tax-exclusive branches", () => {
    const d = computeOrderDiscount({ branch: percent10, lineTotal: 100, source: "POS" });
    const t = computeOrderTaxAmounts({ lineTotal: 100, discount: d.total, ratePercent: 10, enabled: true, inclusive: false });
    expect(t.subtotal).toBe(90);
    expect(t.tax).toBe(9);
    expect(t.total).toBe(99);
  });

  it("extracts tax from the discounted amount on tax-inclusive branches", () => {
    const d = computeOrderDiscount({ branch: percent10, lineTotal: 110, source: "POS" });
    const t = computeOrderTaxAmounts({ lineTotal: 110, discount: d.total, deliveryFee: 5, ratePercent: 10, enabled: true, inclusive: true });
    expect(d.total).toBe(11);
    expect(t.tax).toBe(9);
    expect(t.total).toBe(104);
  });
});

describe("validateDiscountValue", () => {
  it("rejects percent over 100 and negative values", () => {
    expect(validateDiscountValue("PERCENT", 101).ok).toBe(false);
    expect(validateDiscountValue("AMOUNT", -1).ok).toBe(false);
    expect(validateDiscountValue("AMOUNT", 500)).toEqual({ ok: true, value: 500 });
  });
});
