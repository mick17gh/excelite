import type { PosMenuItem } from "@/components/pos/pos-types";

/** A scanned code: the product, plus the variant when the code was a variant's own SKU. */
export type BarcodeMatch<T extends PosMenuItem = PosMenuItem> = { item: T; optionId?: string };

export type BarcodeScanResult<T extends PosMenuItem = PosMenuItem> =
  /** No variants: add straight away. */
  | { action: "add"; item: T }
  /** Has variants: the cashier always confirms them. `optionIds` preselects a scanned variant. */
  | { action: "choose"; item: T; optionIds: string[] }
  | { action: "not_found" };

export function normalizeBarcodeSku(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Product SKUs win over variant SKUs if the same code is used for both. */
export function buildSkuLookup<T extends PosMenuItem>(items: T[]): Map<string, BarcodeMatch<T>> {
  const lookup = new Map<string, BarcodeMatch<T>>();
  for (const item of items) {
    for (const group of item.optionGroups ?? []) {
      for (const option of group.options) {
        const sku = option.sku?.trim();
        if (sku) lookup.set(normalizeBarcodeSku(sku), { item, optionId: option.id });
      }
    }
  }
  for (const item of items) {
    const sku = item.sku?.trim();
    if (sku) lookup.set(normalizeBarcodeSku(sku), { item });
  }
  return lookup;
}

export function resolveBarcodeScan<T extends PosMenuItem>(
  rawSku: string,
  lookup: Map<string, BarcodeMatch<T>>,
): BarcodeScanResult<T> {
  const key = normalizeBarcodeSku(rawSku);
  if (!key) return { action: "not_found" };

  const match = lookup.get(key);
  if (!match) return { action: "not_found" };

  if (!match.item.optionGroups?.length) return { action: "add", item: match.item };
  return { action: "choose", item: match.item, optionIds: match.optionId ? [match.optionId] : [] };
}
