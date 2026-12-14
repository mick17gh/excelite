# Handoff: Branch print hub (thermal printing from phones and tablets)

Ported from EXCELITE (ServGo). This builds on the existing thermal printing feature
(`BranchPrinter`, ESC/POS builders, Web Serial USB, local print relay on `127.0.0.1:9312`).
It adds a **server-side print queue in Upstash Redis** and a **print hub** so phones and tablets
(iOS, Android) can print to LAN thermal printers.

```
Phone / tablet ──enqueue──▶ Server ──▶ Upstash Redis (queue) ◀──poll── Print hub (relay in hub mode)
                              │                                      ├─ NETWORK → TCP 9100 → Printer
                              │                                      └─ USB → local device path (COM3, /dev/usb/lp0)
                              └── Postgres: print_hub rows only (source of truth for hubs, never read by idle polls)
```

## Why

Phones and tablets can't run the local relay and can't open TCP sockets, and Web Serial is
desktop-only. The hub is the existing relay running on one always-on computer per branch
(till PC, back-office PC, mini PC or Raspberry Pi). It fetches queued jobs from the server and
sends them to the printer. Desktop tills keep printing directly through their own relay.

## Why Redis and not a Postgres table

The first version used a `print_job` table. Each hub polled every few seconds, all day and all
night, and every poll ran Postgres queries. On Neon that keeps the compute awake 24/7 (no scale to
zero), which is the biggest line on the bill. In the Redis version:

- An idle hub poll is **one Redis `EVAL`** and **zero Postgres queries**. Verified by running the
  hub API with `DATABASE_URL` pointing at a dead host: idle polls, claims, prints, retries and
  reports all kept working.
- Postgres is only touched by admin actions (create/delete hub, suspend org, change business
  hours, delete branch) and by the rare self-heal described below.
- Polling slows to 60 s outside business hours, which also cuts serverless invocations.

## Decisions

| Topic | Decision |
| --- | --- |
| Transport | Hub **polls** the server over HTTPS (no inbound ports, works behind NAT). Interval chosen by the server: 0.5 s right after jobs, 1.5 s for 2 min after the branch's last job, 5 s idle while open, 60 s while closed (org business hours + timezone). |
| Auth | One bearer token per hub, `sgph_` + 24 random bytes base64url. Postgres stores only the **SHA-256 hash**; Redis holds `auth:{hash}` so polls never read Postgres. Deleting the hub removes the Redis key first. |
| Where bytes go | Host/port are **copied from the saved printer at enqueue time**. The client only sends `printerId` + bytes. The hub also refuses non-private IPs. |
| Bytes | Built in the browser (same ESC/POS builders), stored base64 in the job hash, max 256 KB, deleted once the job finishes. |
| Delivery | At-least-once with a 45 s lease. Max 3 attempts, with backoff (retry after 5 s, then 10 s). Jobs expire after 5 min (no late receipts). Job hashes expire from Redis after 1 day. |
| Concurrency | Several hubs per branch allowed. Claim is one Lua script (atomic), so a job goes to exactly one hub. |
| Online | Hub is online if it polled within 90 s (must exceed the 60 s closed interval). Stored as `seen:{hubId}` = `"<ms>|<version>"`, written on every poll inside the claim script. Enqueue fails fast if no active hub for the branch is online. |
| Suspension | Org state (`suspended`, hours, timezone) is mirrored to `org:{orgId}`. A suspended org's hubs get 403 and the relay backs off for 5 min. |
| Not configured | Without Upstash env vars the hub API returns 503, the admin UI explains why and hides "Add print hub", and `hasPrintHub` is false so devices never route to a hub. |
| Device routing | Per-browser preference `auto | relay | hub` (localStorage). Auto: no hub → relay; phone/tablet → hub; desktop → relay, falling back to hub if the relay is offline. USB on hub route uses `BranchPrinter.usbPath` (or relay env `SERVGO_HUB_USB_PATH`). Desktop USB still uses Web Serial when not routed to the hub. |
| Client wait | After enqueue, the client polls job status every 1 s for up to 20 s (covers the retry backoff). PRINTED → success toast; FAILED → error; still waiting → info toast "sent to the branch print hub". |

## 0. Infrastructure

- Add **Upstash Redis** from the Vercel Marketplace, in the **same region as the functions and
  Neon** (EXCELITE: London / eu-west-2). The integration sets `KV_REST_API_URL` /
  `KV_REST_API_TOKEN`; plain Upstash uses `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`.
  Both are read. Redeploy after adding.
- `npm i @upstash/redis`.
- Optional `PRINT_HUB_REDIS_PREFIX` (default `ph:`) if the Redis database is shared between apps
  or environments (e.g. `ph:prod:` / `ph:preview:`).
- Cost: an idle hub that's open 12 h/day makes about 8,600 + 720 ≈ 9,300 commands/day. Upstash's
  free tier is 500k commands/month, so budget roughly one paid tier step per ~2 always-on hubs, or
  raise `POLL_OPEN_IDLE_MS`.

## 1. Schema (Postgres keeps hubs only)

```prisma
model Branch {
  // ...existing
  printHubs PrintHub[]
}

/// Always-on device at a branch (the print relay in hub mode) that prints jobs queued from phones/tablets.
/// The job queue, last-seen and token lookups live in Redis (lib/print-hub/store.ts).
model PrintHub {
  id          String   @id @default(cuid())
  branchId    String
  name        String
  /// SHA-256 of the hub token; the token itself is shown once.
  tokenHash   String   @unique
  tokenPrefix String
  isActive    Boolean  @default(true)
  createdById String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  branch Branch @relation(fields: [branchId], references: [id], onDelete: Cascade)

  @@index([branchId, isActive])
  @@map("print_hub")
}
```

Generate the migration with `prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script`,
then `prisma generate` and `prisma migrate deploy`. (EXCELITE first shipped a `print_job` table and
`lastSeenAt`/`lastSeenVersion` columns, then dropped them in `20261211150000_print_hub_redis_queue`;
ServStack can go straight to the model above.)

**Tenant scoping:** register `PrintHub: branchModel` in the tenant-scoped Prisma extension. Hub API
routes have no user session, so anything that reads Postgres there (only the self-heal) uses the
**unscoped** client.

## 2. Shared rules (`lib/print-hub/rules.ts`, no I/O, safe on client)

```ts
export const POLL_CLOSED_MS = 60_000;
export const HUB_ONLINE_WINDOW_MS = POLL_CLOSED_MS + 30_000; // must exceed the closed interval
export const JOB_LEASE_MS = 45_000;
export const JOB_TTL_MS = 5 * 60_000;
export const JOB_RETENTION_SECONDS = 24 * 60 * 60;
export const JOB_MAX_ATTEMPTS = 3;
export const JOB_RETRY_DELAY_MS = 5_000;         // waits attempts × this: 5 s, then 10 s
export const JOB_MAX_BYTES = 256 * 1024;
export const JOB_MAX_COPIES = 5;
export const CLAIM_BATCH_SIZE = 5;
export const AUTH_MISS_TTL_SECONDS = 60 * 60;     // unknown token → re-check Postgres at most hourly
export const SEEN_TTL_SECONDS = 7 * 24 * 60 * 60;
export const POLL_BUSY_MS = 500;
export const POLL_ACTIVE_MS = 1_500;
export const POLL_OPEN_IDLE_MS = 5_000;
export const ACTIVE_WINDOW_MS = 2 * 60_000;
export const HUB_TOKEN_PREFIX = "sgph_";

export function isHubOnline(lastSeenAt: Date | string | number | null | undefined, now = Date.now()): boolean;
export function statusAfterFailure(attempts: number): "PENDING" | "FAILED";
export function nextPollMs(opts: { claimed: number; lastJobAt: number | null; isOpen: boolean; now?: number }): number {
  if (opts.claimed > 0) return POLL_BUSY_MS;
  const now = opts.now ?? Date.now();
  if (opts.lastJobAt && now - opts.lastJobAt <= ACTIVE_WINDOW_MS) return POLL_ACTIVE_MS;
  return opts.isOpen ? POLL_OPEN_IDLE_MS : POLL_CLOSED_MS;
}
export function clampCopies(copies: unknown): number;               // 1..5
export function parseSeen(value: string | null | undefined): { at: number; version: string | null } | null; // "ms|version"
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

## 3. Redis client (`lib/print-hub/redis.ts`, `server-only`)

```ts
import { Redis } from "@upstash/redis";

function credentials() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}
export const isPrintHubQueueConfigured = () => credentials() !== null;

let client: Redis | null | undefined;
export function getPrintHubRedis(): Redis | null {
  if (client !== undefined) return client;
  const creds = credentials();
  // Values are plain strings; no JSON parsing of job data.
  client = creds ? new Redis({ ...creds, automaticDeserialization: false }) : null;
  return client;
}

export const PRINT_HUB_NOT_CONFIGURED =
  "Print hubs need Upstash Redis on the server (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)";

const PREFIX = process.env.PRINT_HUB_REDIS_PREFIX || "ph:";
export const hubKeys = {
  prefix: PREFIX,
  auth: (tokenHash: string) => `${PREFIX}auth:${tokenHash}`,
  miss: (tokenHash: string) => `${PREFIX}miss:${tokenHash}`,
  org: (orgId: string) => `${PREFIX}org:${orgId}`,
  seen: (hubId: string) => `${PREFIX}seen:${hubId}`,
  job: (jobId: string) => `${PREFIX}job:${jobId}`,
  pending: (branchId: string) => `${PREFIX}pending:${branchId}`,
  claimed: (branchId: string) => `${PREFIX}claimed:${branchId}`,
  last: (branchId: string) => `${PREFIX}last:${branchId}`,
};
```

Key layout:

| Key | Type | Contents | Expiry |
| --- | --- | --- | --- |
| `auth:{tokenHash}` | HASH | hubId, branchId, organizationId, name, branchName | none (deleted on revoke) |
| `miss:{tokenHash}` | STRING | `"1"`: this unknown token was checked in Postgres recently | 1 h |
| `org:{orgId}` | HASH | suspended `"1"/"0"`, hours (JSON), tz | none |
| `seen:{hubId}` | STRING | `"<epochMs>|<relayVersion>"` | 7 d |
| `job:{jobId}` | HASH | branchId, printerId, kind, host, port, copies, data (base64), status, attempts, error, hubId, claimedAt, notBefore, createdAt, expiresAt, finishedAt, createdById | 1 d |
| `pending:{branchId}` | LIST | job ids, oldest at the head | 1 d (refreshed on enqueue) |
| `claimed:{branchId}` | ZSET | job id → claimedAt (the lease) | none (entries removed on report/requeue) |
| `last:{branchId}` | STRING | epoch ms of the last enqueue (drives faster polling) | 10 min |

## 4. Store (`lib/print-hub/store.ts`, `server-only`)

### Claim script (one `EVAL` per hub poll)

`KEYS[1]` = `auth:{tokenHash}`. `ARGV` = prefix, now, lease ms, max attempts, batch size, relay
version, seen TTL. Returns `{'noauth'}`, `{'suspended'}` or
`{'ok', hubId, name, branchName, branchId, hours, tz, lastJobAt, ...claimedJobIds}`.

```lua
local auth = redis.call('HGETALL', KEYS[1])
if #auth == 0 then return {'noauth'} end
local a = {}
for i = 1, #auth, 2 do a[auth[i]] = auth[i + 1] end
local p = ARGV[1]
local now = tonumber(ARGV[2])
local lease = tonumber(ARGV[3])
local maxAttempts = tonumber(ARGV[4])
local max = tonumber(ARGV[5])
local org = redis.call('HMGET', p .. 'org:' .. a.organizationId, 'suspended', 'hours', 'tz')
if org[1] == '1' then return {'suspended'} end
redis.call('SET', p .. 'seen:' .. a.hubId, ARGV[2] .. '|' .. ARGV[6], 'EX', tonumber(ARGV[7]))

local branch = a.branchId
local pending = p .. 'pending:' .. branch
local claimed = p .. 'claimed:' .. branch

-- Leases that ran out: back to the front of the queue, or FAILED when out of attempts.
local stale = redis.call('ZRANGEBYSCORE', claimed, '-inf', now - lease)
for i = #stale, 1, -1 do
  local id = stale[i]
  redis.call('ZREM', claimed, id)
  local jk = p .. 'job:' .. id
  if redis.call('EXISTS', jk) == 1 then
    local attempts = tonumber(redis.call('HGET', jk, 'attempts') or '0')
    if attempts >= maxAttempts then
      redis.call('HSET', jk, 'status', 'FAILED', 'error', 'Print hub did not confirm the job', 'finishedAt', ARGV[2])
      redis.call('HDEL', jk, 'data')
    else
      redis.call('HSET', jk, 'status', 'PENDING')
      redis.call('LPUSH', pending, id)
    end
  end
end

local out = {'ok', a.hubId, a.name or '', a.branchName or '', branch, org[2] or '', org[3] or '',
  redis.call('GET', p .. 'last:' .. branch) or ''}
local taken = 0
local deferred = {}
local budget = redis.call('LLEN', pending)
while taken < max and budget > 0 do
  budget = budget - 1
  local id = redis.call('LPOP', pending)
  if not id then break end
  local jk = p .. 'job:' .. id
  if redis.call('EXISTS', jk) == 1 then
    local job = redis.call('HMGET', jk, 'expiresAt', 'notBefore')
    local expiresAt = tonumber(job[1] or '0')
    local notBefore = tonumber(job[2] or '0')
    if expiresAt < now then
      redis.call('HSET', jk, 'status', 'FAILED', 'error', 'Expired before it could print', 'finishedAt', ARGV[2])
      redis.call('HDEL', jk, 'data')
    elseif notBefore > now then
      table.insert(deferred, id)          -- waiting out its retry backoff
    else
      redis.call('HSET', jk, 'status', 'CLAIMED', 'hubId', a.hubId, 'claimedAt', ARGV[2])
      redis.call('HINCRBY', jk, 'attempts', 1)
      redis.call('ZADD', claimed, now, id)
      table.insert(out, id)
      taken = taken + 1
    end
  end
end
for i = #deferred, 1, -1 do redis.call('LPUSH', pending, deferred[i]) end
return out
```

After the script, `claimJobs` fetches the claimed jobs' `kind, host, port, copies, data` with a
pipeline of `HMGET`s (only when something was claimed).

### Report script

`KEYS[1]` = `auth:{tokenHash}`. `ARGV` = prefix, jobId, ok `"1"/"0"`, error, now, max attempts,
retry delay ms.

```lua
local auth = redis.call('HMGET', KEYS[1], 'hubId', 'branchId')
if not auth[1] then return {'noauth'} end
local p = ARGV[1]
local id = ARGV[2]
local jk = p .. 'job:' .. id
local job = redis.call('HMGET', jk, 'status', 'hubId', 'branchId', 'attempts')
if job[1] ~= 'CLAIMED' or job[2] ~= auth[1] or job[3] ~= auth[2] then return {'notfound'} end
redis.call('ZREM', p .. 'claimed:' .. auth[2], id)
if ARGV[3] == '1' then
  redis.call('HSET', jk, 'status', 'PRINTED', 'finishedAt', ARGV[5])
  redis.call('HDEL', jk, 'data', 'error')
  return {'PRINTED'}
end
if tonumber(job[4] or '0') >= tonumber(ARGV[6]) then
  redis.call('HSET', jk, 'status', 'FAILED', 'error', ARGV[4], 'finishedAt', ARGV[5])
  redis.call('HDEL', jk, 'data')
  return {'FAILED'}
end
local attempts = tonumber(job[4] or '0')
redis.call('HSET', jk, 'status', 'PENDING', 'error', ARGV[4], 'notBefore', tonumber(ARGV[5]) + attempts * tonumber(ARGV[7]))
redis.call('HDEL', jk, 'hubId', 'claimedAt')
redis.call('LPUSH', p .. 'pending:' .. auth[2], id)
return {'PENDING'}
```

### Other store functions

- `enqueueJob({ branchId, printerId, kind, host, port, copies, dataBase64, createdById })`: one
  `MULTI`: `HSET job` (status PENDING, attempts 0, createdAt, expiresAt = now + 5 min),
  `EXPIRE job 1d`, `RPUSH pending`, `EXPIRE pending 1d`, `SET last now EX 600`. Returns a
  `randomUUID()` id.
- `getJobStatus(jobId)`: `HMGET branchId status error`.
- `getHubsSeen(hubIds)`: one `MGET` of `seen:*`, parsed with `parseSeen`.
- `writeHubState(org, liveHubs, revokedTokenHashes)`: one `MULTI`: `HSET org`, `HSET auth` per live
  hub (and `DEL miss`), `DEL auth` per revoked hub.
- `revokeHubAuth(tokenHash, hubId)`: `DEL auth seen`.
- `wasRecentAuthMiss` / `recordAuthMiss`: the 1 h `miss:` key.

## 5. Keeping Redis in sync with Postgres (`lib/print-hub/sync.ts`, `server-only`, unscoped client)

- `syncOrgPrintHubs(orgId)`: reads the org (`suspendedAt`, `businessHours`, `storeTimezone`) and all
  its hubs (with branch `name`, `deletedAt`). Hubs that are active on a non-deleted branch go into
  `auth:`, the rest are revoked. Calls `writeHubState`. No-op without Redis.
- `syncOrgPrintHubsSafely(orgId)`: same, but logs instead of throwing, for hooks in unrelated actions.
- `restoreHubAuth(tokenHash)`: the self-heal. If Redis doesn't know a token (Redis flushed, new
  Redis database, sync missed), check the `miss:` key; if absent, look the token up in Postgres. If
  valid, `syncOrgPrintHubs` for its org and return true; otherwise `recordAuthMiss` (so a bad token
  hits Postgres at most once an hour) and return false.

Call sites:

| Event | Where | Call |
| --- | --- | --- |
| Hub created | `createPrintHub` | `syncOrgPrintHubs`; if it throws, delete the new row and return an error |
| Hub deleted | `deletePrintHub` | `revokeHubAuth` **first**; if Redis fails, return an error and keep the row (otherwise the token would keep working) |
| Org suspended / unsuspended | platform `setOrganizationSuspended` | `syncOrgPrintHubsSafely` (after revoking sessions) |
| Business hours or store timezone changed | org settings update | `syncOrgPrintHubsSafely` when either field changed |
| Branch deleted | `deleteBranch` (select `organizationId`) | `syncOrgPrintHubsSafely` |

## 6. Hub API

`lib/print-hub/hub-api.ts` (`server-only`):

- `hubClaim(authorization, { version, max })`:
  1. `claimJobs`.
  2. On `noauth` → `restoreHubAuth`, and claim again if it restored. If the restore throws
     (Postgres down), return **503** instead of 401 so a valid hub isn't told its token is bad.
  3. `suspended` → 403. Still `noauth` → 401.
  4. `pollMs = nextPollMs({ claimed, lastJobAt, isOpen })`. `isOpen` comes from the org's hours JSON
     and timezone via the storefront hours helper (`getStoreAvailabilityByHours(...).isOpenNow`);
     no hours or bad JSON counts as open.
- `hubReport(authorization, jobId, { ok, error })` → `reportJob`; `noauth` → 401, `notfound` → 404.

Routes (add `/api/print-hub` to the middleware's public routes):

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| POST | `/api/print-hub/claim` | `{ version?: string, max?: number }` | `{ hub: { id, name, branchName }, jobs: [{ id, kind, host, port, copies, dataBase64 }], pollMs }` |
| POST | `/api/print-hub/jobs/:id` | `{ ok: boolean, error?: string }` | `{ status: "PRINTED" | "PENDING" | "FAILED" }` |

Both need `Authorization: Bearer sgph_...`, send `Cache-Control: no-store`, are
`dynamic = "force-dynamic"`, and return 503 `{ error: PRINT_HUB_NOT_CONFIGURED }` before doing
anything when Redis isn't configured. Errors: 401 bad/revoked token, 403 org suspended, 404 job not
claimed by this hub, 503 not configured or Postgres unreachable during a restore.

## 7. Server actions (`lib/actions/print-hub.ts`, tenant-scoped client)

| Action | Permission | Notes |
| --- | --- | --- |
| `listPrintHubs(branchId)` | `branches:view` + branch in org | `{ hubs, canEdit, configured }`. Rows from Postgres; `online`, `lastSeenAt`, `lastSeenVersion` from one `MGET` of `seen:*` (errors → everything offline) |
| `createPrintHub(branchId, name)` | `branches:edit` | Fails with `PRINT_HUB_NOT_CONFIGURED` without Redis. Creates the row, syncs (rolls back on failure). Returns `{ hub, token }`; the token is returned only here |
| `deletePrintHub(hubId)` | `branches:edit` | Revoke in Redis, then delete the row |
| `enqueuePrintJob({ printerId, dataBase64, copies, kind })` | any of `pos:access`, `orders:view`, `menu:view`, `branches:view` | Printer must be active; NETWORK needs a host; USB needs `usbPath`; branch in org; bytes 1..256 KB; the branch must have an active hub online. Returns `{ jobId }` |
| `getPrintJobStatus(jobId)` | same as enqueue | Reads Redis, then checks the job's `branchId` is in the user's org (answers "not found" otherwise) |

Extend the "printer targets for this branch" action to return `{ printers, hasPrintHub }` with
`hasPrintHub = activeHubCount > 0 && isPrintHubQueueConfigured()`, and update its client cache.

## 8. Client routing (unchanged by the Redis move)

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
→ `enqueuePrintJob`, then poll `getPrintJobStatus` every 1 s for up to 20 s. Returns `"printed"` or
`"queued"`, or throws the job error.

Relay transport: throw a distinct `RelayOfflineError` when `fetch` to the relay itself fails
(as opposed to a printer error), and export `bytesToBase64`.

`sendToPrinter(target, bytes, { copies, kind, network })` owns the copies loop and returns `{ queued }`:

- USB → Web Serial × copies.
- NETWORK + `route: "hub"` → `sendViaHub` (copies go on the job, not as repeated jobs).
- NETWORK + relay → relay × copies; on `RelayOfflineError` with `hubFallback` → `sendViaHub`.

`printThermalReceipt(order, targets, opts, network?)` and `printThermalLabel(label, targets, copies, network?)`
pass `kind` (`RECEIPT`/`LABEL`) and `network` through. Per-printer results gain `queued?: boolean`.

`useThermalPrinter(printers, purpose, { hasPrintHub })`:

- Reads `serialSupported`, `mobile` and `preference` after mount, and re-reads on the route-changed event.
- Polls relay health only when `needsRelayCheck`.
- `networkUsable = hasNetwork && (route === "hub" || relay !== "offline")`.
- On a phone with network printers and no hub, the disabled reason is "Set up a branch print hub to print from phones and tablets".
- Exposes `networkRoute`, which buttons use in the tooltip ("via the branch print hub").
- `reportResult` shows an info toast when every successful printer only queued.

## 9. Admin UI (branch → Thermal printers card)

- **Print hub** section (`BranchPrintHubs`):
  - When `configured` is false: an amber notice ("Print hubs need Upstash Redis on the server…")
    and no Add button.
  - Lists hubs with an Online/Offline badge, token prefix, "last seen … ago" and relay version,
    refreshed every 30 s while the tab is visible.
  - **Add print hub** asks for a name, then opens a one-time dialog with the token and copy buttons
    for the install commands, using `window.location.origin` as the server URL:
    - `install\windows\install.cmd -ServerUrl <origin> -HubToken <token>`
    - `SERVGO_URL=<origin> SERVGO_HUB_TOKEN=<token> ./install/macos/install.sh`
    - `SERVGO_URL=<origin> SERVGO_HUB_TOKEN=<token> ./install/linux/install.sh`
  - Remove (with confirm).
- **"Network printers on this device print through"** select: Automatic / Print relay on this
  computer / Branch print hub, saved per browser.
- **Test print** uses `resolveNetworkDelivery` (kind `TEST`) and says "queued on the print hub" when
  not yet confirmed.

## 10. Relay hub mode (`tools/<relay>/server.mjs`, version 1.2.0)

Enabled when `SERVGO_URL` and `SERVGO_HUB_TOKEN` are set (the local HTTP relay keeps running):

```js
async function hubLoop() {
  let backoff = 0, announced = false;
  for (;;) {
    let wait = 3000;
    try {
      const { status, json } = await hubRequest("/api/print-hub/claim", { version: VERSION, max: 5 });
      if (status === 401 || status === 403) {
        console.error(status === 403
          ? "[hub] organization is suspended; retrying in 5 minutes."
          : "[hub] token rejected (revoked or wrong). Create a new print hub in ServGo.");
        wait = status === 403 ? 300000 : 60000;
      } else if (status === 503) {
        console.error(`[hub] server print queue unavailable: ${json.error || "not configured"}`);
        wait = 60000;
      } else if (status >= 400) {
        throw new Error(`server returned ${status}`);
      } else {
        if (!announced) { console.log(`[hub] connected as "${json.hub?.name}" for branch "${json.hub?.branchName}"`); announced = true; }
        backoff = 0;
        for (const job of json.jobs ?? []) {
          try { await printHubJob(job); await reportHubJob(job.id, { ok: true }); }
          catch (e) { await reportHubJob(job.id, { ok: false, error: e.message }); }
        }
        // Server decides the interval (up to 60 s when closed); allow up to 5 min for future use.
        wait = Math.min(300000, Math.max(250, Number(json.pollMs) || 5000));
      }
    } catch (e) {
      backoff = Math.min(30000, backoff ? backoff * 2 : 2000); wait = backoff; announced = false;
    }
    await sleep(wait);
  }
}
```

`printHubJob` uses the same private-network check as `/print`, sends `copies` (max 5) times, and
`reportHubJob` retries 3× on network errors or 5xx. Installers take the server URL and token
(Windows `-ServerUrl`/`-HubToken` → `set` lines in the launcher; macOS/Linux env vars → plist /
systemd unit via `__HUB_URL__`/`__HUB_TOKEN__` placeholders, `chmod 600`). In bash use
`if [ -n "$HUB_TOKEN" ]; then ...; fi`, not `[ ] && echo`, so the script doesn't exit non-zero.

## 11. Tests (Vitest)

- `lib/print-hub/rules.test.ts`: online window edges (90 s) and bad dates, number timestamps,
  retry → fail at max attempts, poll intervals (busy, active, open idle, closed, active beats
  closed), `clampCopies`, `parseSeen`, token format/hash/prefix, bearer parsing.
- `lib/printing/print-route.test.ts`: no hub → relay; mobile → hub; desktop relay with fallback;
  offline relay → hub; preference overrides; `needsRelayCheck`.

## 12. Verification done in EXCELITE

Local Upstash-compatible stack: `redis:7-alpine` plus `hiett/serverless-redis-http` (SRH) on
`:8079` with `SRH_TOKEN`, used as `UPSTASH_REDIS_REST_URL=http://localhost:8079`. The hub API ran
through the real `hubClaim`/`hubReport` with the 1.2.0 relay and fake TCP printers:

- **Postgres not used by polls:** with `DATABASE_URL` pointing at a dead host, idle polls (200,
  `pollMs` 5000), claims, prints, retries and reports all worked.
- A 2-copy job reached the printer twice → `PRINTED`, data removed.
- A job to a closed port was retried after 5 s and 10 s → `FAILED` with the error kept. With the
  printer brought up 7 s in, the same job printed on its third attempt.
- A job to `8.8.8.8` was refused by the hub → `FAILED`.
- A job older than 5 min → `FAILED "Expired before it could print"`, never sent.
- Suspended org → 403. Closed all week → `pollMs` 60000 (1500 while a job was < 2 min old).
- Redis auth key deleted → next poll restored it from Postgres (200). Unknown token → 401; the
  second try was served from the `miss:` key without Postgres. Unknown token with Postgres down →
  503 (was 500 before the fix).
- Last seen and relay version recorded in `seen:{hubId}`.
- `tsc` clean, ESLint clean on new/changed files, full Vitest suite passing except one older
  Paystack test that was already failing.

## Gotchas

- **`hmget` shape:** with `automaticDeserialization: false`, `@upstash/redis` returns `HMGET` as an
  **array**, not an object. EXCELITE normalizes with a `hashFields(fields, raw)` helper; without it,
  claimed jobs come back empty and status reads return null.
- **Lua and keys:** the scripts build keys from the prefix (only `KEYS[1]` is declared). That's
  fine on Upstash single-region and plain Redis, not on Redis Cluster.
- **Online window vs closed polling:** `HUB_ONLINE_WINDOW_MS` must stay above `POLL_CLOSED_MS`, or
  hubs flicker offline overnight and phones get "hub offline" errors.
- **First print after closing time** can take up to 60 s (the hub is on the slow interval). After
  that the branch is "active" for 2 min and polls every 1.5 s.
- **Middleware:** add `/api/print-hub` to public routes, or hub requests get redirected to `/login`.
- **Tenant context:** hub routes have no session; the self-heal uses the unscoped client.
- **Forgetting a sync hook** only matters until the next sync: suspension and hours changes won't
  reach the hub until something calls `syncOrgPrintHubs` for that org. New tokens self-heal;
  revocations don't, which is why delete revokes in Redis first.
- **Offline POS:** hub printing needs internet on both the phone and the hub. Offline sales on a
  phone can still use browser Print.
- **Cache:** the client caches "has hub" for 5 minutes per tab. After adding the first hub, reload POS tabs.
- **Relay fallback mid-job:** if the relay disappears part-way through copies, the fallback to the
  hub reprints all copies of that job.
- **Keep the hub awake:** turn off sleep on the hub computer. A sleeping laptop shows Offline.
