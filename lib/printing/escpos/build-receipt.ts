import ReceiptPrinterEncoder from "@point-of-sale/receipt-printer-encoder";
import { format } from "date-fns";
import { formatPaymentMethodLabel } from "@/lib/payments/payment-methods";
import {
  receiptDiscountLines,
  receiptLineAmount,
  receiptSubtotalBeforeDiscount,
  receiptTaxLabel,
  receiptTaxNumberLine,
  shouldShowInclusiveFootnote,
  shouldShowTaxBreakdown,
} from "@/lib/services/receipt-display";
import { receiptLineLabel, type PrintableReceiptOrder } from "@/lib/services/receipt-print";
import {
  columnsForPaperWidth,
  formatTwoColumnLine,
  ruleLine,
  sanitizeThermalText,
  wrapThermalText,
} from "@/lib/printing/paper-width";
import type { PaperWidth } from "@/lib/printing/types";

export type ThermalReceiptOrder = PrintableReceiptOrder & {
  notes?: string | null;
};

export type BuildReceiptOptions = {
  paperWidth: PaperWidth;
  formatCurrency: (amount: number) => string;
  storefrontUrl?: string | null;
};

/** ESC/POS bytes for a customer receipt. Amounts come pre-computed on the order. */
export function buildReceiptBytes(order: ThermalReceiptOrder, options: BuildReceiptOptions): Uint8Array {
  const columns = columnsForPaperWidth(options.paperWidth);
  const money = (n: number) => sanitizeThermalText(options.formatCurrency(n));
  const storefrontUrl = options.storefrontUrl?.trim() || null;

  const encoder = new ReceiptPrinterEncoder({
    language: "esc-pos",
    columns,
    feedBeforeCut: storefrontUrl ? 10 : 4,
  });
  encoder.initialize();

  const wrapped = (text: string) => {
    for (const line of wrapThermalText(text, columns)) encoder.line(line);
  };
  const twoCol = (left: string, right: string) => {
    for (const line of formatTwoColumnLine(left, right, columns)) encoder.line(line);
  };

  const branchName = order.branch?.name || order.branchName || "Restaurant";
  const branchCode = order.branch?.code || order.branchCode || "";
  const taxLine = receiptTaxNumberLine(order);

  encoder.align("center").bold(true);
  wrapped(branchName);
  encoder.bold(false);
  if (branchCode) wrapped(branchCode);
  if (taxLine) wrapped(taxLine);
  encoder.line(ruleLine(columns));

  if (order.orderNumber) {
    encoder.size(2, 2).bold(true).line(sanitizeThermalText(`#${order.orderNumber}`)).size(1, 1).bold(false);
  }
  if (order.createdAt) {
    encoder.line(format(new Date(String(order.createdAt)), "MMM dd, yyyy HH:mm"));
  }

  encoder.align("left");
  if (order.customerName) wrapped(`Customer: ${order.customerName}`);
  if (order.type) wrapped(`Order type: ${order.type.replace(/_/g, " ")}`);

  if (order.payments && order.payments.length > 0) {
    for (const p of order.payments) twoCol(formatPaymentMethodLabel(p.paymentMethod), money(p.amount));
  } else if (order.paymentMethod) {
    wrapped(`Payment: ${formatPaymentMethodLabel(order.paymentMethod)}`);
  }

  if (order.notes?.trim()) {
    encoder.line(ruleLine(columns));
    wrapped(`Note: ${order.notes}`);
  }

  encoder.line(ruleLine(columns));
  for (const item of order.items ?? []) {
    twoCol(receiptLineLabel(item), money(receiptLineAmount(item)));
  }
  encoder.line(ruleLine(columns));

  const showBreakdown = shouldShowTaxBreakdown(order);
  if (showBreakdown) twoCol("Subtotal", money(receiptSubtotalBeforeDiscount(order)));
  for (const line of receiptDiscountLines(order)) {
    twoCol(sanitizeThermalText(line.label), `-${money(line.amount)}`);
  }
  if (showBreakdown && Number(order.tax) > 0) twoCol(receiptTaxLabel(order), money(Number(order.tax)));
  if (Number(order.deliveryFee) > 0) twoCol("Delivery fee", money(Number(order.deliveryFee)));

  encoder.bold(true);
  twoCol("TOTAL", money(Number(order.total ?? 0)));
  encoder.bold(false);

  if (shouldShowInclusiveFootnote(order)) {
    encoder.align("center");
    wrapped(`Prices include ${order.taxName || "tax"}`);
  }

  if (storefrontUrl) {
    encoder.align("center").newline().line("Scan to order online");
    encoder.qrcode(storefrontUrl, { size: 6, errorlevel: "m" });
    wrapped(storefrontUrl);
  }

  encoder.align("center").newline().line("Thank you for your business!");
  encoder.cut();
  return encoder.encode();
}
