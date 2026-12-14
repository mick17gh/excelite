#!/usr/bin/env node
// ServGo print relay: forwards raw ESC/POS bytes from the browser to LAN thermal printers (TCP 9100).
// Optional hub mode (SERVGO_URL + SERVGO_HUB_TOKEN) also prints jobs queued on the server by phones/tablets.
// Node 18+, no dependencies. Listens on 127.0.0.1 only by default.

import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";

const VERSION = "1.3.0";
const PORT = Number(process.env.PRINT_RELAY_PORT || 9312);
const HOST = process.env.PRINT_RELAY_HOST || "127.0.0.1";
const ALLOWED_ORIGINS = (process.env.PRINT_RELAY_ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const PRINT_TIMEOUT_MS = 8000;
const PROBE_TIMEOUT_MS = 3000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
/** Fallback USB device on this machine when a hub job has no usbPath (e.g. COM3 or /dev/usb/lp0). */
const HUB_USB_PATH = (process.env.SERVGO_HUB_USB_PATH || "").trim();

function isPrivateIPv4(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 169 && p[1] === 254)
  );
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPrivateIPv4(lower.slice(7));
    return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80");
  }
  return false;
}

/** Only LAN printers: private IPs, or `.local` / bare hostnames that resolve to a private IP. */
async function resolvePrinterHost(host) {
  if (typeof host !== "string" || !host.trim() || host.length > 253) throw new Error("Printer host is required");
  const clean = host.trim();
  if (net.isIP(clean)) {
    if (!isPrivateIp(clean)) throw new Error("Only local network printer addresses are allowed");
    return clean;
  }
  if (!/^[a-z0-9.-]+$/i.test(clean)) throw new Error("Invalid printer host");
  let address;
  try {
    ({ address } = await dns.lookup(clean));
  } catch {
    throw new Error(`Cannot resolve printer host ${clean}`);
  }
  if (!isPrivateIp(address)) throw new Error("Only local network printer addresses are allowed");
  return address;
}

function parsePort(value) {
  const port = Number(value ?? 9100);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid printer port");
  return port;
}

function connect(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Printer ${host}:${port} did not respond`));
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Cannot reach printer ${host}:${port} (${err.code || err.message})`));
    });
  });
}

async function sendBytes(host, port, data) {
  const socket = await connect(host, port, PRINT_TIMEOUT_MS);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Printer ${host}:${port} timed out while printing`));
    }, PRINT_TIMEOUT_MS);
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Printer ${host}:${port} error (${err.code || err.message})`));
    });
    socket.end(data, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Normalize Windows COM names so Node can open them (COM3 → \\.\COM3). */
function resolveUsbDevicePath(raw) {
  const path = typeof raw === "string" ? raw.trim() : "";
  if (!path) throw new Error("USB printer path is missing on the hub");
  if (/^COM\d{1,3}$/i.test(path)) return `\\\\.\\${path.toUpperCase()}`;
  return path;
}

/** Write raw ESC/POS bytes to a local USB/serial device attached to this hub computer. */
async function sendUsbBytes(devicePath, data) {
  const device = resolveUsbDevicePath(devicePath);
  let handle;
  try {
    handle = await fs.open(device, "w");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot open USB printer ${devicePath} (${message})`);
  }
  try {
    await Promise.race([
      handle.write(data),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error(`USB printer ${devicePath} timed out while printing`)), PRINT_TIMEOUT_MS);
      }),
    ]);
  } finally {
    await handle.close().catch(() => {});
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (!origin) return headers;
  if (ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function originAllowed(req) {
  const origin = req.headers.origin;
  return !origin || ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin);
}

function send(req, res, status, body) {
  res.writeHead(status, { ...corsHeaders(req), "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Print job too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }
  if (!originAllowed(req)) {
    send(req, res, 403, { ok: false, error: "Origin not allowed by print relay" });
    return;
  }

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      send(req, res, 200, { ok: true, name: "servgo-print-relay", version: VERSION });
      return;
    }

    if (req.method === "GET" && url.pathname === "/probe") {
      const port = parsePort(url.searchParams.get("port"));
      const host = await resolvePrinterHost(url.searchParams.get("host"));
      const socket = await connect(host, port, PROBE_TIMEOUT_MS);
      socket.destroy();
      send(req, res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/print") {
      const body = await readJson(req);
      const port = parsePort(body.port);
      const host = await resolvePrinterHost(body.host);
      if (typeof body.dataBase64 !== "string" || !body.dataBase64) throw new Error("dataBase64 is required");
      const data = Buffer.from(body.dataBase64, "base64");
      if (data.length === 0) throw new Error("Print job is empty");
      await sendBytes(host, port, data);
      console.log(`[${new Date().toISOString()}] printed ${data.length} bytes to ${host}:${port}`);
      send(req, res, 200, { ok: true, bytes: data.length });
      return;
    }

    send(req, res, 404, { ok: false, error: "Not found" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Print relay error";
    console.error(`[${new Date().toISOString()}] ${req.method} ${url.pathname}: ${message}`);
    send(req, res, 502, { ok: false, error: message });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Is the relay already running?`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`ServGo print relay ${VERSION} listening on http://${HOST}:${PORT}`);
  if (ALLOWED_ORIGINS.length) console.log(`Allowed origins: ${ALLOWED_ORIGINS.join(", ")}`);
});

// ---------------------------------------------------------------------------
// Hub mode: when SERVGO_URL and SERVGO_HUB_TOKEN are set, fetch jobs queued by
// phones/tablets from the ServGo server and print them on this branch's LAN.
// ---------------------------------------------------------------------------

const HUB_URL = (process.env.SERVGO_URL || "").trim().replace(/\/+$/, "");
const HUB_TOKEN = (process.env.SERVGO_HUB_TOKEN || "").trim();
const HUB_REQUEST_TIMEOUT_MS = 15000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function hubRequest(path, body) {
  const res = await fetch(`${HUB_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${HUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(HUB_REQUEST_TIMEOUT_MS),
  });
  let json = {};
  try {
    json = await res.json();
  } catch {
    json = {};
  }
  return { status: res.status, json };
}

async function printHubJob(job) {
  const data = Buffer.from(String(job.dataBase64 || ""), "base64");
  if (data.length === 0) throw new Error("Print job is empty");
  const copies = Math.min(5, Math.max(1, Number(job.copies) || 1));
  const connection = job.connection === "USB" || (!job.host && (job.usbPath || HUB_USB_PATH)) ? "USB" : "NETWORK";

  if (connection === "USB") {
    const usbPath = String(job.usbPath || HUB_USB_PATH || "").trim();
    if (!usbPath) {
      throw new Error(
        "USB print job has no device path. Set usbPath on the printer (e.g. COM3) or SERVGO_HUB_USB_PATH on this hub.",
      );
    }
    for (let i = 0; i < copies; i++) await sendUsbBytes(usbPath, data);
    return { bytes: data.length, dest: `usb:${usbPath}` };
  }

  const host = await resolvePrinterHost(job.host);
  const port = parsePort(job.port);
  for (let i = 0; i < copies; i++) await sendBytes(host, port, data);
  return { bytes: data.length, dest: `${host}:${port}` };
}

async function reportHubJob(jobId, result) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { status } = await hubRequest(`/api/print-hub/jobs/${encodeURIComponent(jobId)}`, result);
      if (status < 500) return;
    } catch {
      // retry below
    }
    await sleep(1000 * (attempt + 1));
  }
  console.error(`[hub] could not report result for job ${jobId}`);
}

async function hubLoop() {
  let backoff = 0;
  let announced = false;
  for (;;) {
    let wait = 3000;
    try {
      const { status, json } = await hubRequest("/api/print-hub/claim", { version: VERSION, max: 5 });
      if (status === 401 || status === 403) {
        console.error(
          status === 403
            ? "[hub] organization is suspended; retrying in 5 minutes."
            : "[hub] token rejected (revoked or wrong). Create a new print hub in ServGo.",
        );
        wait = status === 403 ? 300000 : 60000;
      } else if (status === 503) {
        console.error(`[hub] server print queue unavailable: ${json.error || "not configured"}`);
        wait = 60000;
      } else if (status >= 400) {
        throw new Error(`server returned ${status}`);
      } else {
        if (!announced) {
          console.log(`[hub] connected as "${json.hub?.name}" for branch "${json.hub?.branchName}"`);
          announced = true;
        }
        backoff = 0;
        for (const job of Array.isArray(json.jobs) ? json.jobs : []) {
          try {
            const printed = await printHubJob(job);
            console.log(
              `[${new Date().toISOString()}] [hub] ${job.kind} job ${job.id}: ${printed.bytes} bytes to ${printed.dest}`,
            );
            await reportHubJob(job.id, { ok: true });
          } catch (error) {
            const message = error instanceof Error ? error.message : "Print failed";
            console.error(`[${new Date().toISOString()}] [hub] job ${job.id} failed: ${message}`);
            await reportHubJob(job.id, { ok: false, error: message });
          }
        }
        wait = Math.min(300000, Math.max(250, Number(json.pollMs) || 5000));
      }
    } catch (error) {
      backoff = Math.min(30000, backoff ? backoff * 2 : 2000);
      wait = backoff;
      announced = false;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[hub] cannot reach ${HUB_URL} (${message}); retrying in ${Math.round(wait / 1000)}s`);
    }
    await sleep(wait);
  }
}

if (HUB_URL && HUB_TOKEN) {
  if (!/^https?:\/\//i.test(HUB_URL)) {
    console.error("[hub] SERVGO_URL must start with https://");
  } else {
    console.log(`[hub] hub mode on, polling ${HUB_URL}`);
    void hubLoop();
  }
}
