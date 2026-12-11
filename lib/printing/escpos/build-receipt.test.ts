import { describe, expect, it } from "vitest";
import { buildReceiptBytes, type ThermalReceiptOrder } from "@/lib/printing/escpos/build-receipt";

const formatCurrency = (n: number) => `GH₵ ${n.toFixed(2)}`;

const order: ThermalReceiptOrder = {
  orderNumber: "ORD-1042",
  createdAt: "2026-12-11T10:30:00.000Z",
  branch: { name: "Osu Branch", code: "OSU", taxNumber: "C0012345678", showTaxNumberOnReceipt: true },
  customerName: "Ama Mensah",
  paymentMethod: "CASH",
  type: "TAKEAWAY",
  items: [
    { name: "Jollof rice", quantity: 2, unitPrice: 45, lineTotal: 90 },
    { name: "Café latte", quantity: 1, unitPrice: 25, lineTotal: 25 },
  ],
  subtotal: 115,
  discount: 5,
  tax: 0,
  total: 110,
  showTaxOnReceipt: false,
  notes: "No pepper",
};

function decode(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

function containsSequence(bytes: Uint8Array, seq: number[]): boolean {
  outer: for (let i = 0; i <= bytes.length - seq.length; i++) {
    for (let j = 0; j < seq.length; j++) if (bytes[i + j] !== seq[j]) continue outer;
    return true;
  }
  return false;
}

describe("buildReceiptBytes", () => {
  it("includes branch, order number, items and totals", () => {
    const text = decode(buildReceiptBytes(order, { paperWidth: "MM_80", formatCurrency }));
    expect(text).toContain("Osu Branch");
    expect(text).toContain("ORD-1042");
    expect(text).toContain("Jollof rice");
    expect(text).toContain("Cafe latte");
    expect(text).toContain("GHC 110.00");
    expect(text).toContain("No pepper");
  });

  it("ends with a paper cut (GS V)", () => {
    const bytes = buildReceiptBytes(order, { paperWidth: "MM_58", formatCurrency });
    expect(containsSequence(bytes, [0x1d, 0x56])).toBe(true);
  });

  it("never emits UTF-8 currency glyphs", () => {
    const bytes = buildReceiptBytes(order, { paperWidth: "MM_80", formatCurrency });
    expect(containsSequence(bytes, [0xe2, 0x82, 0xb5])).toBe(false);
    expect(decode(bytes)).not.toContain("₵");
  });

  it("adds the storefront QR when a URL is given", () => {
    const without = buildReceiptBytes(order, { paperWidth: "MM_80", formatCurrency });
    const withQr = buildReceiptBytes(order, {
      paperWidth: "MM_80",
      formatCurrency,
      storefrontUrl: "https://servgo-online.excelite.app",
    });
    expect(withQr.length).toBeGreaterThan(without.length);
    expect(decode(withQr)).toContain("servgo-online.excelite.app");
  });

  it("fits lines within the narrow paper width", () => {
    const text = decode(buildReceiptBytes(order, { paperWidth: "MM_58", formatCurrency }));
    const printable = text.split(/[\x00-\x09\x0b-\x1f]/).join("\n").split("\n");
    const longest = Math.max(...printable.filter((l) => /^[\x20-\x7e]+$/.test(l)).map((l) => l.length));
    expect(longest).toBeLessThanOrEqual(32);
  });
});
