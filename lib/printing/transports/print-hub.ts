import { toast } from "sonner";
import { enqueuePrintJob, getPrintJobStatus, type PrintJobKindInput } from "@/lib/actions/print-hub";
import { bytesToBase64 } from "@/lib/printing/transports/network-relay";

const WATCH_MS = 20_000;
const POLL_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Background: surface hub print failures without blocking the cashier UI. */
function watchHubJob(jobId: string) {
  void (async () => {
    const deadline = Date.now() + WATCH_MS;
    while (Date.now() < deadline) {
      await sleep(POLL_MS);
      try {
        const status = await getPrintJobStatus(jobId);
        if (!status.success) continue;
        if (status.data.status === "PRINTED") return;
        if (status.data.status === "FAILED") {
          toast.error(status.data.error || "Print hub could not print");
          return;
        }
      } catch {
        // ignore transient status errors while watching
      }
    }
  })();
}

/**
 * Queue the job for the branch print hub and return immediately.
 * Confirmation (and failure toasts) continue in the background so Thermal print feels instant.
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

  watchHubJob(queued.data.jobId);
  return "queued";
}
