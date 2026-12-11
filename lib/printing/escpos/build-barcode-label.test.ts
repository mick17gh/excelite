import { describe, expect, it } from "vitest";
import { buildBarcodeLabelBytes } from "@/lib/printing/escpos/build-barcode-label";

function decode(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

function countSequence(bytes: Uint8Array, seq: number[]): number {
  let count = 0;
  outer: for (let i = 0; i <= bytes.length - seq.length; i++) {
    for (let j = 0; j < seq.length; j++) if (bytes[i + j] !== seq[j]) continue outer;
    count++;
  }
  return count;
}

const label = { sku: "jr-001", productName: "Jollof Rice — Large", price: "GH₵ 45.00" };

describe("buildBarcodeLabelBytes", () => {
  it("prints the product name, uppercased SKU barcode and ASCII price", () => {
    const text = decode(buildBarcodeLabelBytes(label, "MM_58"));
    expect(text).toContain("Jollof Rice - Large");
    expect(text).toContain("JR-001");
    expect(text).toContain("GHC 45.00");
    // GS k: barcode command
    expect(countSequence(buildBarcodeLabelBytes(label, "MM_58"), [0x1d, 0x6b])).toBe(1);
  });

  it("emits one barcode and one cut per copy", () => {
    const bytes = buildBarcodeLabelBytes(label, "MM_80", 3);
    expect(countSequence(bytes, [0x1d, 0x6b])).toBe(3);
    expect(countSequence(bytes, [0x1d, 0x56])).toBe(3);
  });

  it("clamps copies to at least one", () => {
    const bytes = buildBarcodeLabelBytes(label, "MM_80", 0);
    expect(countSequence(bytes, [0x1d, 0x6b])).toBe(1);
  });
});
