import ReceiptPrinterEncoder from "@point-of-sale/receipt-printer-encoder";
import { columnsForPaperWidth, sanitizeThermalText, wrapThermalText } from "@/lib/printing/paper-width";
import type { PaperWidth, ThermalLabel } from "@/lib/printing/types";

/** ESC/POS bytes for `copies` product labels (name, CODE128 barcode, price), each cut. */
export function buildBarcodeLabelBytes(
  label: ThermalLabel,
  paperWidth: PaperWidth,
  copies = 1,
): Uint8Array {
  const columns = columnsForPaperWidth(paperWidth);
  const sku = sanitizeThermalText(label.sku).toUpperCase();
  if (!sku) throw new Error("This product has no SKU to print as a barcode");

  const encoder = new ReceiptPrinterEncoder({ language: "esc-pos", columns, feedBeforeCut: 3 });
  encoder.initialize();

  const count = Math.min(50, Math.max(1, Math.floor(copies) || 1));
  for (let i = 0; i < count; i++) {
    encoder.align("center").bold(true);
    for (const line of wrapThermalText(label.productName, columns)) encoder.line(line);
    encoder.bold(false);
    encoder.barcode(sku, "code128", { height: 60, width: columns <= 32 ? 2 : 3, text: true });
    if (label.price) encoder.bold(true).line(sanitizeThermalText(label.price)).bold(false);
    encoder.cut();
  }
  return encoder.encode();
}
