import { enqueuePrintJob, getPrintJobStatus, type PrintJobKindInput } from "@/lib/actions/print-hub";
import { bytesToBase64 } from "@/lib/printing/transports/network-relay";

const WAIT_MS = 20_000;
const POLL_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Queue the job for the branch print hub and wait briefly for confirmation.
 * Returns "queued" when the hub hasn't confirmed within the wait; it may still print.
 */
export async function sendViaHub(
  printerId: string,
  bytes: Uint8Array,
  opts: { copies: number; kind: PrintJobKindInput },
): Promise<"printed" | "queued"> {
  const queued = await enqueuePrintJob({
    printerId,
    dataBase64: bytesToBase64(bytes),
    copies: opts.copies,
    kind: opts.kind,
  });
  if (!queued.success) throw new Error(queued.error);

  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const status = await getPrintJobStatus(queued.data.jobId);
    if (!status.success) continue;
    if (status.data.status === "PRINTED") return "printed";
    if (status.data.status === "FAILED") throw new Error(status.data.error || "Print hub could not print");
  }
  return "queued";
}
