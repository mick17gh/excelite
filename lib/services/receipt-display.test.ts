import { describe, expect, it } from "vitest";
import { receiptDiscountLines, receiptSubtotalBeforeDiscount } from "./receipt-display";

describe("receiptDiscountLines", () => {
  it("returns nothing without a discount", () => {
    expect(receiptDiscountLines({ discount: 0 })).toEqual([]);
  });

  it("falls back to a single Discount row for legacy orders", () => {
    expect(receiptDiscountLines({ discount: 5 })).toEqual([{ label: "Discount", amount: 5 }]);
  });

  it("shows the custom automatic discount name and the manual reason", () => {
    expect(
      receiptDiscountLines({
        discount: 15,
        autoDiscountAmount: 10,
        autoDiscountLabel: "Loyal customer",
        manualDiscountAmount: 5,
        manualDiscountReason: "VIP",
      }),
    ).toEqual([
      { label: "Loyal customer", amount: 10 },
      { label: "Discount (VIP)", amount: 5 },
    ]);
  });
});

describe("receiptSubtotalBeforeDiscount", () => {
  it("adds the discount back to the stored subtotal", () => {
    expect(receiptSubtotalBeforeDiscount({ subtotal: 90, discount: 10 })).toBe(100);
  });
});
