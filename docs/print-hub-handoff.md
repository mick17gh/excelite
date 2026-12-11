# Handoff: Branch print hub (thermal printing from phones and tablets)

Ported from EXCELITE (ServGo). This builds on the existing thermal printing feature
(`BranchPrinter`, ESC/POS builders, Web Serial USB, local print relay on `127.0.0.1:9312`).
It adds a **server-side print queue** and a **print hub** so phones and tablets (iOS, Android)
can print to LAN thermal printers.

```
Phone / tablet ──enqueue──▶ Server (print_job table) ◀──poll── Print hub (relay in hub mode) ──TCP 9100──▶ Printer
```

## Why

Phones and tablets can't run the local relay and can't open TCP sockets, and Web Serial is
desktop-only. The hub is the existing relay running on one always-on computer per branch
(till PC, back-office PC, mini PC or Raspberry Pi). It fetches queued jobs from the server and
sends them to the printer. Desktop tills keep printing directly through their own relay.

## Decisions

| Topic | Decision |
| --- | --- |
| Transport | Hub **polls** the server over HTTPS (no inbound ports, works behind NAT). Adaptive interval: 0.5 s right after jobs, 1.5 s for 2 min after the branch's last job, 3 s idle. |
| Auth | One bearer token per hub, format `sgph_` + 24 random bytes base64url. Only the **SHA-256 hash** is stored; the token is shown once. Deleting the hub revokes it. |
| Where bytes go | Host/port are **copied from the saved printer at enqueue time**. The client only sends `printerId` + bytes, so a user can't aim the hub at an arbitrary host. The hub additionally refuses non-private IPs. |
| Bytes | Built in the browser (same ESC/POS builders), stored as `BYTEA`, max 512 KB, cleared once the job finishes. |
| Delivery | At-least-once with a lease: a claimed job not confirmed in 45 s is re-claimable. Max 3 attempts. Jobs expire after 5 min (no late receipts). Finished jobs deleted after 3 days (2% sampled sweep on claim). |
| Concurrency | Several hubs per branch allowed. Claim is a conditional `updateMany` per job (`WHERE id AND status AND claimedAt = <seen value>`), so one job goes to one hub. |
| Online | Hub is online if `lastSeenAt` is within 60 s. `lastSeenAt` is written at most every 20 s. Enqueue fails fast with a clear error if no active hub for the branch is online. |
| Device routing | Per-browser preference `auto | relay | hub` (localStorage). Auto: no hub → relay; phone/tablet → hub; desktop → relay, falling back to hub if the relay is offline. USB printers never use the hub. |
| Client wait | After enqueue, the client polls job status every 1 s for up to 15 s. PRINTED → success toast; FAILED → error; still waiting → info toast "sent to the branch print hub". |

## 1. Schema

```prisma
model Branch {
  // ...existing
  printHubs PrintHub[]
  printJobs PrintJob[]
}

model BranchPrinter {
  // ...existing
  printJobs PrintJob[]
}

/// Always-on device at a branch (the print relay in hub mode) that prints jobs queued from phones/tablets.
model PrintHub {
  id              String    @id @default(cuid())
  branchId        String
  name            String
  /// SHA-256 of the hub token; the token itself is shown once.
  tokenHash       String    @unique
  tokenPrefix     String
  isActive        Boolean   @default(true)
  lastSeenAt      DateTime?
  lastSeenVersion String?
  createdById     String?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  branch Branch     @relation(fields: [branchId], references: [id], onDelete: Cascade)
  jobs   PrintJob[]

  @@index([branchId, isActive])
  @@map("print_hub")
}

enum PrintJobStatus {
  PENDING
  CLAIMED
  PRINTED
  FAILED
}

enum PrintJobKind {
  RECEIPT
  LABEL
  TEST
}

/// ESC/POS bytes waiting for a branch print hub. Host/port are copied from the printer at enqueue time.
model PrintJob {
  id          String         @id @default(cuid())
  branchId    String
  printerId   String?
  hubId       String?
  kind        PrintJobKind
  status      PrintJobStatus @default(PENDING)
  host        String
  port        Int
  copies      Int            @default(1)
  /// Cleared once the job finishes.
  data        Bytes
  attempts    Int            @default(0)
  error       String?
  createdById String?
  createdAt   DateTime       @default(now())
  claimedAt   DateTime?
  finishedAt  DateTime?
  expiresAt   DateTime

  branch  Branch         @relation(fields: [branchId], references: [id], onDelete: Cascade)
  printer BranchPrinter? @relation(fields: [printerId], references: [id], onDelete: SetNull)
  hub     PrintHub?      @relation(fields: [hubId], references: [id], onDelete: SetNull)

  @@index([branchId, status, createdAt])
  @@map("print_job")
}
```

Generate the migration with `prisma migrate diff` (it should contain only the two enums, two tables,
three indexes and four FKs), then `prisma generate` and `prisma migrate deploy`.

**Tenant scoping:** if ServStack has a tenant-scoped Prisma extension, register both models as
branch-scoped (EXCELITE: `PrintHub: branchModel, PrintJob: branchModel` in `TENANT_SCOPES`).
Hub API routes have no user session, so they use the **unscoped** client and always filter by the
hub's own `branchId`.

## 2. Shared rules (`lib/print-hub/rules.ts`, no DB, safe on client)

```ts
export const HUB_ONLINE_WINDOW_MS = 60_000;
export const HUB_SEEN_WRITE_INTERVAL_MS = 20_000;
export const JOB_LEASE_MS = 45_000;
export const JOB_TTL_MS = 5 * 60_000;
export const JOB_MAX_ATTEMPTS = 3;
export const JOB_MAX_BYTES = 512 * 1024;
export const JOB_MAX_COPIES = 5;
export const CLAIM_BATCH_SIZE = 5;
export const JOB_RETENTION_MS = 3 * 24 * 60 * 60_000;
export const POLL_BUSY_MS = 500;
export const POLL_ACTIVE_MS = 1_500;
export const POLL_IDLE_MS = 3_000;
export const ACTIVE_WINDOW_MS = 2 * 60_000;
export const HUB_TOKEN_PREFIX = "sgph_";

export function isHubOnline(lastSeenAt: Date | string | null | undefined, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const seen = typeof lastSeenAt === "string" ? Date.parse(lastSeenAt) : lastSeenAt.getTime();
  return Number.isFinite(seen) && now - seen <= HUB_ONLINE_WINDOW_MS;
}
export function shouldRecordSeen(lastSeenAt: Date | null, now = Date.now()): boolean {
  return !lastSeenAt || now - lastSeenAt.getTime() >= HUB_SEEN_WRITE_INTERVAL_MS;
}
export function statusAfterFailure(attempts: number): "PENDING" | "FAILED" {
  return attempts >= JOB_MAX_ATTEMPTS ? "FAILED" : "PENDING";
}
export function nextPollMs(opts: { claimed: number; lastJobAt: Date | null; now?: number }): number {
  if (opts.claimed > 0) return POLL_BUSY_MS;
  const now = opts.now ?? Date.now();
  if (opts.lastJobAt && now - opts.lastJobAt.getTime() <= ACTIVE_WINDOW_MS) return POLL_ACTIVE_MS;
  return POLL_IDLE_MS;
}
export function clampCopies(copies: unknown): number {
  const n = Math.floor(Number(copies));
  if (!Number.isFinite(n)) return 1;
  return Math.min(JOB_MAX_COPIES, Math.max(1, n));
}
```

Tokens (`lib/print-hub/token.ts`, server only):

```ts
import { createHash, randomBytes } from "node:crypto";
export const generateHubToken = () => `${HUB_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
export const hashHubToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const hubTokenPrefix = (t: string) => t.slice(0, HUB_TOKEN_PREFIX.length + 6);
export function readBearerHubToken(header: string | null): string | null {
  const token = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "")?.[1] ?? null;
  return token && token.startsWith(HUB_TOKEN_PREFIX) && token.length <= 128 ? token : null;
}
```

## 3. Hub-side queue (`lib/print-hub/queue.ts`, `server-only`, unscoped client)

- `authenticateHub(authorizationHeader)` → look up by `tokenHash`; reject if hub inactive, branch
  soft-deleted, or organization suspended. Returns `{ id, name, branchId, branchName, lastSeenAt }`.
- `claimJobsForHub(hub, { version, max })`:
  1. Record seen (throttled) with `lastSeenVersion`.
  2. Expire: `PENDING|CLAIMED` with `expiresAt < now` → `FAILED "Expired before it could print"`;
     `CLAIMED` with `claimedAt < now - lease` and `attempts >= max` → `FAILED "Print hub did not confirm the job"`.
     Both clear `data`.
  3. 2% of calls: delete `PRINTED|FAILED` older than retention for this branch.
  4. Candidates: `branchId = hub.branchId AND attempts < MAX AND (status = PENDING OR (status = CLAIMED AND claimedAt < now - lease))`,
     oldest first, `take ≤ 5`.
  5. For each: `updateMany({ where: { id, status: seen.status, claimedAt: seen.claimedAt }, data: { status: CLAIMED, hubId, claimedAt: now, attempts: { increment: 1 } } })`;
     keep it only when `count === 1`.
  6. Return claimed jobs `{ id, kind, host, port, copies, dataBase64 }` and `pollMs` from `nextPollMs`
     (look up the branch's latest job `createdAt` only when nothing was claimed).
- `reportJobResult(hub, jobId, { ok, error })`: only for a job with `hubId = hub.id`, same branch,
  `status = CLAIMED`.
  - ok → `PRINTED`, `finishedAt`, clear `error` and `data`.
  - fail → `statusAfterFailure(attempts)`: `FAILED` (clear data) or back to `PENDING` with `hubId = null, claimedAt = null`, keeping `error`.

## 4. Hub API (public in middleware: add `/api/print-hub` to public routes)

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| POST | `/api/print-hub/claim` | `{ version?: string, max?: number }` | `{ hub: { id, name, branchName }, jobs: [{ id, kind, host, port, copies, dataBase64 }], pollMs }` |
| POST | `/api/print-hub/jobs/:id` | `{ ok: boolean, error?: string }` | `{ status: "PRINTED" | "PENDING" | "FAILED" }`, 404 if not claimed by this hub |

Both need `Authorization: Bearer sgph_...`, return 401 `{ error }` on bad/revoked tokens, and send
`Cache-Control: no-store`. Mark them `dynamic = "force-dynamic"`.

## 5. Server actions (`lib/actions/print-hub.ts`, tenant-scoped client)

| Action | Permission | Notes |
| --- | --- | --- |
| `listPrintHubs(branchId)` | `branches:view` + branch in org | `{ hubs: PrintHubSummary[], canEdit }`. Summary: id, name, tokenPrefix, isActive, `online` (computed), lastSeenAt, lastSeenVersion, createdAt |
| `createPrintHub(branchId, name)` | `branches:edit` | Returns `{ hub, token }`. Token is returned only here |
| `deletePrintHub(hubId)` | `branches:edit` | Jobs keep history (`hubId` → null) |
| `enqueuePrintJob({ printerId, dataBase64, copies, kind })` | any of `pos:access`, `orders:view`, `menu:view`, `branches:view` | Printer must be active + NETWORK + have a host; branch in org; bytes 1..512 KB; branch must have an active hub (`"This branch has no print hub set up"`) that is online (`"The branch print hub is offline. Check the hub computer is on."`). Creates job with `expiresAt = now + 5 min`. Returns `{ jobId }` |
| `getPrintJobStatus(jobId)` | same as enqueue | `{ status, error }` |

Also extend the existing "printer targets for this branch" action to return
`{ printers, hasPrintHub }` (`hasPrintHub = count(active hubs) > 0`) and update its client cache.

## 6. Client routing

`lib/printing/print-route.ts`:

```ts
export type PrintRoutePreference = "auto" | "relay" | "hub";
export type NetworkDelivery = { route: "relay" | "hub"; hubFallback: boolean };
// localStorage key "servgo.printRoute"; dispatch "servgo:print-route-changed" on change.

export function isLikelyMobileDevice(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (nav.userAgentData?.mobile) return true;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent)) return true;
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1; // iPadOS
}

export function resolveNetworkDelivery({ preference, hasPrintHub, relayStatus, mobile }): NetworkDelivery {
  if (!hasPrintHub || preference === "relay") return { route: "relay", hubFallback: false };
  if (preference === "hub" || mobile) return { route: "hub", hubFallback: false };
  if (relayStatus === "offline") return { route: "hub", hubFallback: false };
  return { route: "relay", hubFallback: true };
}

export function needsRelayCheck({ preference, hasPrintHub, mobile }): boolean {
  if (!hasPrintHub || preference === "relay") return true;
  if (preference === "hub") return false;
  return !mobile;
}
```

Not polling `127.0.0.1` on phones avoids Chrome's local-network permission prompt there.

Transport `lib/printing/transports/print-hub.ts`: `sendViaHub(printerId, bytes, { copies, kind })`
→ `enqueuePrintJob`, then poll `getPrintJobStatus` every 1 s up to 15 s. Returns `"printed"` or
`"queued"`, or throws the job error.

Relay transport: throw a distinct `RelayOfflineError` when `fetch` to the relay itself fails
(as opposed to a printer error), and export `bytesToBase64`.

`sendToPrinter(target, bytes, { copies, kind, network })` now owns the copies loop and returns `{ queued }`:

- USB → Web Serial × copies.
- NETWORK + `route: "hub"` → `sendViaHub` (copies go on the job, not as repeated jobs).
- NETWORK + relay → relay × copies; on `RelayOfflineError` with `hubFallback` → `sendViaHub`.

`printThermalReceipt(order, targets, opts, network?)` and `printThermalLabel(label, targets, copies, network?)`
pass `kind` (`RECEIPT`/`LABEL`) and `network` through. Per-printer results gain `queued?: boolean`.

`useThermalPrinter(printers, purpose, { hasPrintHub })`:

- Reads `serialSupported`, `mobile` and `preference` after mount, and re-reads on the route-changed event.
- Polls relay health only when `needsRelayCheck`.
- Computes `network` with `useMemo`.
- `networkUsable = hasNetwork && (route === "hub" || relay !== "offline")`.
- On a phone with network printers and no hub, the disabled reason is "Set up a branch print hub to print from phones and tablets".
- Exposes `networkRoute`, which buttons use in the tooltip ("via the branch print hub").
- `reportResult` shows an info toast when every successful printer only queued.

Pass `hasPrintHub` from the cached branch print setup into the receipt button (POS modal, order
reprint) and the label print dialog.

## 7. Admin UI (branch → Thermal printers card)

- New **Print hub** section (`BranchPrintHubs`):
  - Lists hubs with an Online/Offline badge, token prefix, "last seen … ago" and relay version, refreshed every 30 s while the tab is visible.
  - **Add print hub** asks for a name, then opens a one-time dialog with the token and copy buttons for the install commands, using `window.location.origin` as the server URL:
    - `install\windows\install.cmd -ServerUrl <origin> -HubToken <token>`
    - `SERVGO_URL=<origin> SERVGO_HUB_TOKEN=<token> ./install/macos/install.sh`
    - `SERVGO_URL=<origin> SERVGO_HUB_TOKEN=<token> ./install/linux/install.sh`
  - Remove (with confirm).
  - Reports `hasActiveHub` to the panel.
- New **"Network printers on this device print through"** select: Automatic / Print relay on this computer / Branch print hub. It's saved per browser.
- **Test print** uses the same `resolveNetworkDelivery` (kind `TEST`) and says "queued on the print hub" when not yet confirmed.

## 8. Relay hub mode (`tools/<relay>/server.mjs`, bump version to 1.1.0)

Enabled when `SERVGO_URL` and `SERVGO_HUB_TOKEN` env vars are set (the local HTTP relay keeps running):

```js
const HUB_URL = (process.env.SERVGO_URL || "").trim().replace(/\/+$/, "");
const HUB_TOKEN = (process.env.SERVGO_HUB_TOKEN || "").trim();

async function hubRequest(path, body) {
  const res = await fetch(`${HUB_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${HUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  let json = {};
  try { json = await res.json(); } catch { json = {}; }
  return { status: res.status, json };
}

async function printHubJob(job) {
  const host = await resolvePrinterHost(job.host);   // same private-network check as /print
  const port = parsePort(job.port);
  const data = Buffer.from(String(job.dataBase64 || ""), "base64");
  if (data.length === 0) throw new Error("Print job is empty");
  const copies = Math.min(5, Math.max(1, Number(job.copies) || 1));
  for (let i = 0; i < copies; i++) await sendBytes(host, port, data);
  return data.length;
}

async function reportHubJob(jobId, result) {          // retry 3x on network/5xx
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { status } = await hubRequest(`/api/print-hub/jobs/${encodeURIComponent(jobId)}`, result);
      if (status < 500) return;
    } catch {}
    await sleep(1000 * (attempt + 1));
  }
}

async function hubLoop() {
  let backoff = 0, announced = false;
  for (;;) {
    let wait = 3000;
    try {
      const { status, json } = await hubRequest("/api/print-hub/claim", { version: VERSION, max: 5 });
      if (status === 401 || status === 403) { console.error("[hub] token rejected"); wait = 60000; }
      else if (status >= 400) throw new Error(`server returned ${status}`);
      else {
        if (!announced) { console.log(`[hub] connected as "${json.hub?.name}"`); announced = true; }
        backoff = 0;
        for (const job of json.jobs ?? []) {
          try { await printHubJob(job); await reportHubJob(job.id, { ok: true }); }
          catch (e) { await reportHubJob(job.id, { ok: false, error: e.message }); }
        }
        wait = Math.min(30000, Math.max(250, Number(json.pollMs) || 3000));
      }
    } catch (e) {
      backoff = Math.min(30000, backoff ? backoff * 2 : 2000); wait = backoff; announced = false;
    }
    await sleep(wait);
  }
}
if (HUB_URL && HUB_TOKEN && /^https?:\/\//i.test(HUB_URL)) void hubLoop();
```

Installers gain hub settings and write them into the service definition:

- Windows `install.ps1`: new `-ServerUrl` and `-HubToken` params, emitted as `set SERVGO_URL=...` / `set SERVGO_HUB_TOKEN=...` in the launcher `.cmd`.
- macOS `install.sh`: reads `SERVGO_URL` / `SERVGO_HUB_TOKEN` from the environment. Adds `SERVGO_URL` / `SERVGO_HUB_TOKEN` keys to the plist `EnvironmentVariables`, filled through sed placeholders `__HUB_URL__` / `__HUB_TOKEN__`. The plist is `chmod 600` because it contains the token.
- Linux `install.sh`: same environment variables. Adds `Environment=SERVGO_URL=...` / `Environment=SERVGO_HUB_TOKEN=...` to the systemd unit, also `chmod 600`. Linger is already enabled, so a Raspberry Pi hub runs without anyone logged in.
- All three print "Hub mode is on" when a token was given. In bash use `if [ -n "$HUB_TOKEN" ]; then ...; fi`, not `[ ] && echo`, so the script doesn't exit non-zero.

README: add a "Print hub mode" section covering setup, how devices choose, behaviour (60 s online
window, 3 attempts, 5 min expiry, multi-hub, private IPs only, revoke), a checklist step and
troubleshooting ("Hub shows Offline", "token rejected", "Set up a branch print hub").

## 9. Tests (Vitest)

- `lib/print-hub/rules.test.ts`:
  - Online window edges and bad dates.
  - Seen-write throttle.
  - Retry → fail at max attempts.
  - Poll intervals (busy, active, idle).
  - `clampCopies`.
  - Token format, hash and prefix length.
  - Bearer parsing (wrong scheme, non-hub token, missing).
- `lib/printing/print-route.test.ts`:
  - No hub → relay.
  - Mobile → hub.
  - Desktop: relay with fallback; offline relay → hub.
  - The preference overrides.
  - `needsRelayCheck` cases.

## 10. Verification done in EXCELITE

- `tsc` clean; ESLint clean on all new and changed files; full Vitest suite passing (except one
  older Paystack test that was already failing).
- End-to-end against `next dev`, with a real hub row, real jobs and a fake TCP printer:
  - A bad token gets 401.
  - A 2-copy job reached the printer twice and became `PRINTED`, with its data cleared.
  - A job to a closed port was retried 3 times, then became `FAILED`, keeping the error.
  - A job to `8.8.8.8` was refused by the hub ("Only local network printer addresses are allowed") and became `FAILED` after 3 attempts.
  - The hub's `lastSeenAt` and `lastSeenVersion` were recorded.

## Gotchas

- **Middleware:** add `/api/print-hub` to public routes, or hub requests get redirected to `/login`.
- **Tenant context:** hub routes have no session. Don't use the request-scoped tenant client there; use the unscoped client and filter by the hub's `branchId`.
- **Polling cost:** each hub makes about 20 requests/min when idle (one small read; the `lastSeenAt` write is throttled to every 20 s). Raise `POLL_IDLE_MS` if serverless invocations matter more than first-print latency.
- **Offline POS:** hub printing needs internet on both the phone and the hub. Offline sales on a phone can still use browser Print.
- **Cache:** the client caches "has hub" for 5 minutes per tab. After adding the first hub, reload POS tabs.
- **Untested gap:** a failed relay attempt part-way through copies falls back to the hub and reprints all copies of that job. That's acceptable because it only happens when the relay disappears mid-job.
- **Keep the hub awake:** turn off sleep on the hub computer. A sleeping laptop shows Offline.
