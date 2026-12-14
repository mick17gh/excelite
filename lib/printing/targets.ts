import type { ThermalPrinterTarget } from "@/lib/printing/types";

function bySortOrder(a: ThermalPrinterTarget, b: ThermalPrinterTarget): number {
  return a.sortOrder - b.sortOrder || a.label.localeCompare(b.label);
}

/** Physical printer identity, so two configs pointing at one device print once. */
export function printerDeviceKey(target: ThermalPrinterTarget): string {
  if (target.connection === "USB") {
    const path = (target.usbPath ?? "").trim().toLowerCase();
    return path ? `usb:${path}` : "usb";
  }
  return `net:${(target.host ?? "").trim().toLowerCase()}:${target.port || 9100}`;
}

export function dedupeTargets(targets: ThermalPrinterTarget[]): ThermalPrinterTarget[] {
  const seen = new Set<string>();
  return targets.filter((t) => {
    const key = printerDeviceKey(t);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Active receipt printers: default first, then by sort order. */
export function receiptTargets(printers: ThermalPrinterTarget[]): ThermalPrinterTarget[] {
  const list = printers
    .filter((p) => p.isActive && (p.role === "RECEIPT" || p.role === "BOTH"))
    .sort((a, b) => Number(b.isDefaultReceipt) - Number(a.isDefaultReceipt) || bySortOrder(a, b));
  return dedupeTargets(list);
}

/** Active label printers, falling back to the default (or first) receipt printer. */
export function labelTargets(printers: ThermalPrinterTarget[]): ThermalPrinterTarget[] {
  const labels = printers.filter((p) => p.isActive && p.role === "LABEL").sort(bySortOrder);
  if (labels.length > 0) return dedupeTargets(labels);
  const receipt = receiptTargets(printers);
  return receipt.length > 0 ? [receipt[0]] : [];
}
