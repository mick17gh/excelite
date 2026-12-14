import type { PrintJobKindInput } from "@/lib/actions/print-hub";
import { buildBarcodeLabelBytes } from "@/lib/printing/escpos/build-barcode-label";
import {
  buildReceiptBytes,
  type BuildReceiptOptions,
  type ThermalReceiptOrder,
} from "@/lib/printing/escpos/build-receipt";
import type { NetworkDelivery } from "@/lib/printing/print-route";
import { dedupeTargets } from "@/lib/printing/targets";
import { RelayOfflineError, sendViaRelay } from "@/lib/printing/transports/network-relay";
import { sendViaHub } from "@/lib/printing/transports/print-hub";
import { sendViaWebSerial } from "@/lib/printing/transports/web-serial";
import type {
  PaperWidth,
  PrintJobResult,
  PrintTargetResult,
  ThermalLabel,
  ThermalPrinterTarget,
} from "@/lib/printing/types";

export type SendOptions = {
  copies?: number;
  kind?: PrintJobKindInput;
  network?: NetworkDelivery;
};

const RELAY_ONLY: NetworkDelivery = { route: "relay", hubFallback: false };

/** Send bytes `copies` times. Network/USB via local relay+Web Serial, or the branch print hub. */
export async function sendToPrinter(
  target: ThermalPrinterTarget,
  bytes: Uint8Array,
  opts: SendOptions = {},
): Promise<{ queued: boolean }> {
  const copies = Math.min(5, Math.max(1, Math.floor(opts.copies ?? 1)));
  const network = opts.network ?? RELAY_ONLY;
  const viaHub = async () => {
    const outcome = await sendViaHub(target.id, bytes, { copies, kind: opts.kind ?? "RECEIPT" });
    return { queued: outcome === "queued" };
  };

  if (target.connection === "USB") {
    // Phones/tablets (and desktop when routed to hub) print USB through the hub PC.
    if (network.route === "hub") return viaHub();
    for (let i = 0; i < copies; i++) await sendViaWebSerial(bytes);
    return { queued: false };
  }

  const host = target.host?.trim();
  if (!host) throw new Error(`${target.label} has no IP address`);

  if (network.route === "hub") return viaHub();
  try {
    for (let i = 0; i < copies; i++) await sendViaRelay(host, target.port || 9100, bytes);
    return { queued: false };
  } catch (error) {
    if (network.hubFallback && error instanceof RelayOfflineError) return viaHub();
    throw error;
  }
}

/**
 * Build per paper width and send to each printer.
 * Throws only when every printer failed, so partial success is reported per printer.
 */
async function runJob(
  targets: ThermalPrinterTarget[],
  build: (paperWidth: PaperWidth) => Uint8Array,
  copiesFor: (target: ThermalPrinterTarget) => number,
  send: Omit<SendOptions, "copies">,
): Promise<PrintJobResult> {
  const unique = dedupeTargets(targets);
  if (unique.length === 0) throw new Error("No thermal printer is set up for this branch");

  const results: PrintTargetResult[] = [];
  for (const target of unique) {
    try {
      const bytes = build(target.paperWidth);
      const { queued } = await sendToPrinter(target, bytes, { ...send, copies: copiesFor(target) });
      results.push({ printerId: target.id, label: target.label, ok: true, queued });
    } catch (error) {
      results.push({
        printerId: target.id,
        label: target.label,
        ok: false,
        error: error instanceof Error ? error.message : "Print failed",
      });
    }
  }

  const printed = results.filter((r) => r.ok).length;
  if (printed === 0) {
    throw new Error(results.map((r) => `${r.label}: ${r.error}`).join("; "));
  }
  return { printed, results };
}

export function printThermalReceipt(
  order: ThermalReceiptOrder,
  targets: ThermalPrinterTarget[],
  options: Omit<BuildReceiptOptions, "paperWidth">,
  network?: NetworkDelivery,
): Promise<PrintJobResult> {
  return runJob(
    targets,
    (paperWidth) => buildReceiptBytes(order, { ...options, paperWidth }),
    (t) => t.printCopies,
    { kind: "RECEIPT", network },
  );
}

export function printThermalLabel(
  label: ThermalLabel,
  targets: ThermalPrinterTarget[],
  copies: number,
  network?: NetworkDelivery,
): Promise<PrintJobResult> {
  return runJob(targets, (paperWidth) => buildBarcodeLabelBytes(label, paperWidth, copies), () => 1, {
    kind: "LABEL",
    network,
  });
}
