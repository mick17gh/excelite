import { describe, expect, it } from "vitest";
import { POS_MAX_LINE_QTY, parsePosQuantity, stepPosQuantity } from "./quantity";

describe("parsePosQuantity", () => {
  it("accepts whole numbers in range", () => {
    expect(parsePosQuantity("1")).toBe(1);
    expect(parsePosQuantity(" 20 ")).toBe(20);
    expect(parsePosQuantity(POS_MAX_LINE_QTY)).toBe(POS_MAX_LINE_QTY);
  });

  it("rejects empty, zero, decimals, negatives and too large", () => {
    for (const bad of ["", "0", "1.5", "-2", "abc", String(POS_MAX_LINE_QTY + 1)]) {
      expect(parsePosQuantity(bad)).toBeNull();
    }
  });
});

describe("stepPosQuantity", () => {
  it("steps within 1..max", () => {
    expect(stepPosQuantity("1", 1)).toBe("2");
    expect(stepPosQuantity("1", -1)).toBe("1");
    expect(stepPosQuantity(String(POS_MAX_LINE_QTY), 1)).toBe(String(POS_MAX_LINE_QTY));
  });

  it("recovers from an empty or invalid field", () => {
    expect(stepPosQuantity("", 1)).toBe("1");
    expect(stepPosQuantity("", -1)).toBe("1");
  });
});
