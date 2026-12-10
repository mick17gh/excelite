import { describe, expect, it } from "vitest";
import { mergeReceiveLines, normalizeScannedCode, unitAllowsDecimal } from "./receive-stock";

describe("normalizeScannedCode", () => {
  it("trims whitespace and scanner control characters", () => {
    expect(normalizeScannedCode("  5012345678900\r\n")).toBe("5012345678900");
    expect(normalizeScannedCode("\tABC-123 ")).toBe("ABC-123");
  });

  it("preserves leading zeros", () => {
    expect(normalizeScannedCode("0012345678905")).toBe("0012345678905");
  });

  it("returns empty string for blank input", () => {
    expect(normalizeScannedCode("   ")).toBe("");
  });
});

describe("mergeReceiveLines", () => {
  it("rejects an empty receipt", () => {
    expect(mergeReceiveLines([])).toEqual({ ok: false, error: "Add at least one item to receive" });
  });

  it("rejects zero, negative and non-numeric quantities", () => {
    expect(mergeReceiveLines([{ itemId: "a", quantity: 0 }]).ok).toBe(false);
    expect(mergeReceiveLines([{ itemId: "a", quantity: -2 }]).ok).toBe(false);
    expect(mergeReceiveLines([{ itemId: "a", quantity: Number.NaN }]).ok).toBe(false);
  });

  it("rejects negative unit cost", () => {
    const result = mergeReceiveLines([{ itemId: "a", quantity: 1, unitCost: -1 }]);
    expect(result).toEqual({ ok: false, error: "Unit cost cannot be negative" });
  });

  it("rejects lines without an item id", () => {
    expect(mergeReceiveLines([{ itemId: "", quantity: 1 }]).ok).toBe(false);
  });

  it("merges duplicate items and keeps the last unit cost", () => {
    const result = mergeReceiveLines([
      { itemId: "a", quantity: 2, unitCost: 5 },
      { itemId: "b", quantity: 1 },
      { itemId: "a", quantity: 3, unitCost: 6 },
    ]);
    expect(result).toEqual({
      ok: true,
      lines: [
        { itemId: "a", quantity: 5, unitCost: 6 },
        { itemId: "b", quantity: 1, unitCost: null },
      ],
    });
  });

  it("rounds merged decimal quantities to 3 places", () => {
    const result = mergeReceiveLines([
      { itemId: "a", quantity: 0.1 },
      { itemId: "a", quantity: 0.2 },
    ]);
    expect(result.ok && result.lines[0].quantity).toBe(0.3);
  });

  it("keeps an earlier unit cost when a later duplicate omits it", () => {
    const result = mergeReceiveLines([
      { itemId: "a", quantity: 1, unitCost: 4 },
      { itemId: "a", quantity: 1 },
    ]);
    expect(result.ok && result.lines[0].unitCost).toBe(4);
  });
});

describe("unitAllowsDecimal", () => {
  it("allows decimals for weight and volume units", () => {
    expect(unitAllowsDecimal("KG")).toBe(true);
    expect(unitAllowsDecimal("LITER")).toBe(true);
  });

  it("requires whole numbers for count units", () => {
    expect(unitAllowsDecimal("PIECE")).toBe(false);
    expect(unitAllowsDecimal("CARTON")).toBe(false);
  });
});
