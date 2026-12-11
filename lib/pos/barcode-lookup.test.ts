import { describe, expect, it } from "vitest";
import { buildSkuLookup, normalizeBarcodeSku, resolveBarcodeScan } from "./barcode-lookup";
import type { PosMenuItem } from "@/components/pos/pos-types";

const simpleItem: PosMenuItem = {
  id: "item-1",
  name: "Burger",
  sku: "BRG-001",
  category: "Mains",
  price: 25,
};

const optionItem: PosMenuItem = {
  id: "item-2",
  name: "Coke",
  sku: "COKE",
  category: "Drinks",
  price: 10,
  optionGroups: [
    {
      id: "grp-1",
      name: "Size",
      sortOrder: 0,
      isRequired: true,
      minSelections: 1,
      maxSelections: 1,
      options: [
        { id: "opt-small", name: "50cl", sortOrder: 0, priceDelta: 0, isDefault: true, sku: "5449000000996" },
        { id: "opt-large", name: "1L", sortOrder: 1, priceDelta: 5, isDefault: false, sku: "5449000054227" },
        { id: "opt-none", name: "2L", sortOrder: 2, priceDelta: 9, isDefault: false, sku: null },
      ],
    },
  ],
};

describe("normalizeBarcodeSku", () => {
  it("trims and uppercases", () => {
    expect(normalizeBarcodeSku("  brg-001 ")).toBe("BRG-001");
  });
});

describe("buildSkuLookup", () => {
  it("indexes products and variants by normalized sku", () => {
    const lookup = buildSkuLookup([simpleItem, optionItem]);
    expect(lookup.get("BRG-001")).toEqual({ item: simpleItem });
    expect(lookup.get("5449000054227")).toEqual({ item: optionItem, optionId: "opt-large" });
    expect(lookup.size).toBe(4);
  });

  it("prefers the product when a variant reuses a product sku", () => {
    const clash: PosMenuItem = {
      ...optionItem,
      id: "item-3",
      sku: "OTHER",
      optionGroups: [
        { ...optionItem.optionGroups![0], options: [{ ...optionItem.optionGroups![0].options[0], sku: "brg-001" }] },
      ],
    };
    const lookup = buildSkuLookup([clash, simpleItem]);
    expect(lookup.get("BRG-001")).toEqual({ item: simpleItem });
  });
});

describe("resolveBarcodeScan", () => {
  const lookup = buildSkuLookup([simpleItem, optionItem]);

  it("returns not_found for unknown or empty codes", () => {
    expect(resolveBarcodeScan("UNKNOWN", lookup).action).toBe("not_found");
    expect(resolveBarcodeScan("   ", lookup).action).toBe("not_found");
  });

  it("adds products without variants", () => {
    expect(resolveBarcodeScan("brg-001", lookup)).toEqual({ action: "add", item: simpleItem });
  });

  it("always asks for variants when the product barcode is scanned", () => {
    expect(resolveBarcodeScan("coke", lookup)).toEqual({ action: "choose", item: optionItem, optionIds: [] });
  });

  it("preselects the variant when its own barcode is scanned", () => {
    expect(resolveBarcodeScan("5449000054227", lookup)).toEqual({
      action: "choose",
      item: optionItem,
      optionIds: ["opt-large"],
    });
  });
});
