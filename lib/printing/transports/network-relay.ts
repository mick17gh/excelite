import { getRelayUrl } from "@/lib/printing/relay-url";

export type RelayHealth = { ok: boolean; version?: string; name?: string };

/** The relay itself couldn't be reached (not a printer error). */
export class RelayOfflineError extends Error {
  constructor() {
    super("Print relay is offline on this computer");
    this.name = "RelayOfflineError";
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function relayFetch(path: string, init: RequestInit & { timeoutMs: number }): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs);
  try {
    return await fetch(`${getRelayUrl()}${path}`, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function relayError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

export async function checkRelayHealth(timeoutMs = 1500): Promise<RelayHealth> {
  try {
    const res = await relayFetch("/health", { method: "GET", timeoutMs });
    if (!res.ok) return { ok: false };
    const body = (await res.json()) as RelayHealth;
    return { ok: body.ok !== false, version: body.version, name: body.name };
  } catch {
    return { ok: false };
  }
}

export async function sendViaRelay(host: string, port: number, bytes: Uint8Array): Promise<void> {
  let res: Response;
  try {
    res = await relayFetch("/print", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host, port, dataBase64: bytesToBase64(bytes) }),
      timeoutMs: 12_000,
    });
  } catch {
    throw new RelayOfflineError();
  }
  if (!res.ok) throw new Error(await relayError(res, `Printer ${host}:${port} did not accept the job`));
}

/** TCP reachability check from the relay to the printer. */
export async function probePrinter(host: string, port: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const query = new URLSearchParams({ host, port: String(port) });
    const res = await relayFetch(`/probe?${query}`, { method: "GET", timeoutMs: 5000 });
    if (res.ok) return { ok: true };
    return { ok: false, error: await relayError(res, "Printer is not reachable") };
  } catch {
    return { ok: false, error: "Print relay is offline on this computer" };
  }
}
