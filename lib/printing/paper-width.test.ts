import { describe, expect, it } from "vitest";
import {
  columnsForPaperWidth,
  formatTwoColumnLine,
  ruleLine,
  sanitizeThermalText,
  wrapThermalText,
} from "@/lib/printing/paper-width";

describe("columnsForPaperWidth", () => {
  it("maps paper widths to Font A columns", () => {
    expect(columnsForPaperWidth("MM_58")).toBe(32);
    expect(columnsForPaperWidth("MM_76")).toBe(42);
    expect(columnsForPaperWidth("MM_80")).toBe(48);
  });
});

describe("sanitizeThermalText", () => {
  it("maps currency symbols to ASCII", () => {
    expect(sanitizeThermalText("GH₵ 12.50")).toBe("GHC 12.50");
    expect(sanitizeThermalText("₦500")).toBe("N500");
    expect(sanitizeThermalText("€5")).toBe("EUR 5");
    expect(sanitizeThermalText("£5")).toBe("GBP 5");
  });

  it("strips accents and drops other non-ASCII", () => {
    expect(sanitizeThermalText("Café crème 🍰")).toBe("Cafe creme");
    expect(sanitizeThermalText("2 × “Jollof” – large")).toBe('2 x "Jollof" - large');
  });

  it("handles empty values", () => {
    expect(sanitizeThermalText(null)).toBe("");
    expect(sanitizeThermalText(undefined)).toBe("");
  });
});

describe("wrapThermalText", () => {
  it("wraps on word boundaries within the width", () => {
    const lines = wrapThermalText("Grilled chicken with spicy pepper sauce", 16);
    expect(lines.every((l) => l.length <= 16)).toBe(true);
    expect(lines.join(" ")).toBe("Grilled chicken with spicy pepper sauce");
  });

  it("hard-splits words longer than a line", () => {
    expect(wrapThermalText("ABCDEFGHIJ", 4)).toEqual(["ABCD", "EFGH", "IJ"]);
  });
});

describe("formatTwoColumnLine", () => {
  it("right-aligns the value to the full width", () => {
    const [line] = formatTwoColumnLine("Subtotal", "GH₵ 10.00", 32);
    expect(line).toHaveLength(32);
    expect(line.startsWith("Subtotal")).toBe(true);
    expect(line.endsWith("GHC 10.00")).toBe(true);
  });

  it("wraps a long label and keeps the value on the last line", () => {
    const lines = formatTwoColumnLine("2x Extra large family pizza with cheese", "120.00", 32);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= 32)).toBe(true);
    expect(lines.at(-1)?.endsWith("120.00")).toBe(true);
  });
});

describe("ruleLine", () => {
  it("fills the width", () => {
    expect(ruleLine(5)).toBe("-----");
    expect(ruleLine(3, "=")).toBe("===");
  });
});
