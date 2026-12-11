export type ReceiptLineItem = {
  quantity?: number;
  unitPrice?: number;
  lineTotal?: number;
};

export type ReceiptDisplayOrder = {
  showTaxOnReceipt?: boolean;
  taxInclusive?: boolean;
  tax?: number;
  taxName?: string;
  taxRate?: number;
  taxNumber?: string | null;
  showTaxNumberOnReceipt?: boolean;
  subtotal?: number;
  discount?: number;
  autoDiscountAmount?: number;
  autoDiscountLabel?: string | null;
  manualDiscountAmount?: number;
  manualDiscountReason?: string | null;
  deliveryFee?: number;
  total?: number;
  items?: ReceiptLineItem[];
};

export type ReceiptDiscountLine = { label: string; amount: number };

/**
 * Discount rows for receipts: the branch automatic discount under its own name, then any
 * manual discount as "Discount (reason)". Orders saved before the split show one "Discount" row.
 */
export function receiptDiscountLines(order: ReceiptDisplayOrder): ReceiptDiscountLine[] {
  const total = Number(order.discount ?? 0);
  if (!(total > 0)) return [];
  const auto = Number(order.autoDiscountAmount ?? 0);
  const manual = Number(order.manualDiscountAmount ?? 0);
  if (!(auto > 0) && !(manual > 0)) {
    return [{ label: "Discount", amount: total }];
  }
  const lines: ReceiptDiscountLine[] = [];
  if (auto > 0) {
    lines.push({ label: order.autoDiscountLabel?.trim() || "Discount", amount: auto });
  }
  if (manual > 0) {
    const reason = order.manualDiscountReason?.trim();
    lines.push({ label: reason ? `Discount (${reason})` : "Discount", amount: manual });
  }
  return lines;
}

/** Stored subtotal is after discount; receipts list the pre-discount figure so the lines add up. */
export function receiptSubtotalBeforeDiscount(order: ReceiptDisplayOrder): number {
  return Math.round((Number(order.subtotal ?? 0) + Number(order.discount ?? 0)) * 100) / 100;
}

/** When false, hide net subtotal and tax lines; line items use menu (gross) prices. */
export function shouldShowTaxBreakdown(order: ReceiptDisplayOrder): boolean {
  return order.showTaxOnReceipt !== false;
}

/** Show TIN / VAT ID under branch name when toggle is on and a number is set. */
export function receiptTaxNumberLine(order: {
  taxNumber?: string | null;
  showTaxNumberOnReceipt?: boolean;
  branch?: { taxNumber?: string | null; showTaxNumberOnReceipt?: boolean } | null;
}): string | null {
  const show =
    order.showTaxNumberOnReceipt ?? order.branch?.showTaxNumberOnReceipt ?? false;
  const number = (order.taxNumber ?? order.branch?.taxNumber ?? "").trim();
  if (!show || !number) return null;
  return `TIN: ${number}`;
}

export function receiptLineAmount(item: ReceiptLineItem): number {
  if (item.lineTotal != null && !Number.isNaN(Number(item.lineTotal))) {
    return Number(item.lineTotal);
  }
  return Number(item.unitPrice ?? 0) * (item.quantity ?? 0);
}

export function merchandiseLinesTotal(items?: ReceiptLineItem[]): number {
  if (!items?.length) return 0;
  return items.reduce((sum, item) => sum + receiptLineAmount(item), 0);
}

export function receiptTaxLabel(order: ReceiptDisplayOrder): string {
  const name = order.taxName || "Tax";
  const rate = order.taxRate != null ? `${order.taxRate}%` : "";
  if (order.taxInclusive) {
    return rate ? `${name} included (${rate})` : `${name} included`;
  }
  return rate ? `${name} (${rate})` : name;
}

export function shouldShowInclusiveFootnote(order: ReceiptDisplayOrder): boolean {
  return (
    shouldShowTaxBreakdown(order) &&
    Boolean(order.taxInclusive) &&
    Number(order.tax) > 0
  );
}
