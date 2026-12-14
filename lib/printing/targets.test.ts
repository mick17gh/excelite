import { describe, expect, it } from "vitest";
import { dedupeTargets, labelTargets, printerDeviceKey, receiptTargets } from "@/lib/printing/targets";
import type { ThermalPrinterTarget } from "@/lib/printing/types";

function printer(overrides: Partial<ThermalPrinterTarget>): ThermalPrinterTarget {
  return {
    id: overrides.id ?? "p",
    label: overrides.label ?? "Printer",
    role: "RECEIPT",
    connection: "NETWORK",
    paperWidth: "MM_80",
    host: "192.168.1.50",
    port: 9100,
    usbPath: null,
    printCopies: 1,
    isDefaultReceipt: false,
    isActive: true,
    sortOrder: 0,
    ...overrides,
  };
}

describe("printerDeviceKey", () => {
  it("treats every USB config as the one granted port", () => {
    expect(printerDeviceKey(printer({ connection: "USB", host: null }))).toBe("usb");
  });

  it("normalizes host case and default port", () => {
    expect(printerDeviceKey(printer({ host: " Printer.LOCAL ", port: 0 }))).toBe("net:printer.local:9100");
  });
});

describe("dedupeTargets", () => {
  it("keeps the first config per physical device", () => {
    const list = dedupeTargets([
      printer({ id: "a", host: "192.168.1.50" }),
      printer({ id: "b", host: "192.168.1.50" }),
      printer({ id: "c", host: "192.168.1.51" }),
    ]);
    expect(list.map((p) => p.id)).toEqual(["a", "c"]);
  });
});

describe("receiptTargets", () => {
  it("returns active RECEIPT/BOTH printers with the default first", () => {
    const list = receiptTargets([
      printer({ id: "a", sortOrder: 0, host: "10.0.0.1" }),
      printer({ id: "b", sortOrder: 1, host: "10.0.0.2", isDefaultReceipt: true }),
      printer({ id: "c", role: "BOTH", sortOrder: 2, host: "10.0.0.3" }),
      printer({ id: "d", role: "LABEL", host: "10.0.0.4" }),
      printer({ id: "e", role: "KITCHEN", host: "10.0.0.5" }),
      printer({ id: "f", isActive: false, host: "10.0.0.6" }),
    ]);
    expect(list.map((p) => p.id)).toEqual(["b", "a", "c"]);
  });
});

describe("labelTargets", () => {
  it("prefers LABEL printers", () => {
    const list = labelTargets([
      printer({ id: "r", isDefaultReceipt: true, host: "10.0.0.1" }),
      printer({ id: "l", role: "LABEL", host: "10.0.0.2" }),
    ]);
    expect(list.map((p) => p.id)).toEqual(["l"]);
  });

  it("falls back to the default receipt printer", () => {
    const list = labelTargets([
      printer({ id: "a", host: "10.0.0.1" }),
      printer({ id: "b", isDefaultReceipt: true, host: "10.0.0.2" }),
    ]);
    expect(list.map((p) => p.id)).toEqual(["b"]);
  });

  it("returns nothing without usable printers", () => {
    expect(labelTargets([printer({ id: "k", role: "KITCHEN" })])).toEqual([]);
  });
});
