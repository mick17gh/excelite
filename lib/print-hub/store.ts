import "server-only";

import { randomUUID } from "node:crypto";
import { getPrintHubRedis, hubKeys } from "@/lib/print-hub/redis";
import {
  AUTH_MISS_TTL_SECONDS,
  CLAIM_BATCH_SIZE,
  JOB_LEASE_MS,
  JOB_MAX_ATTEMPTS,
  JOB_RETENTION_SECONDS,
  JOB_RETRY_DELAY_MS,
  JOB_TTL_MS,
  SEEN_TTL_SECONDS,
  parseSeen,
} from "@/lib/print-hub/rules";

/*
 * Redis layout (prefix `ph:`):
 *   auth:{tokenHash}   HASH hubId, branchId, organizationId, name, branchName
 *   org:{orgId}        HASH suspended ("1"/"0"), hours (JSON), tz
 *   seen:{hubId}       STRING "<epochMs>|<version>"
 *   job:{jobId}        HASH branchId, printerId, kind, connection (NETWORK|USB), host, port,
 *                           usbPath, copies, data (base64), status, attempts, error, hubId,
 *                           claimedAt, notBefore, createdAt, expiresAt
 *   pending:{branchId} LIST job ids, oldest at the head
 *   claimed:{branchId} ZSET job id -> claimedAt (lease)
 *   last:{branchId}    STRING epochMs of the last enqueue (drives faster polling)
 * Hub polls run one script; Postgres is never touched while hubs sit idle.
 */

const CLAIM_SCRIPT = `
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
      table.insert(deferred, id)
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
`;

const REPORT_SCRIPT = `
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
`;

export type ClaimedPrintJob = {
  id: string;
  kind: string;
  connection: "NETWORK" | "USB";
  host: string | null;
  port: number | null;
  usbPath: string | null;
  copies: number;
  dataBase64: string;
};

export type ClaimResult =
  | { kind: "noauth" | "suspended" }
  | {
      kind: "ok";
      hub: { id: string; name: string; branchId: string; branchName: string };
      hours: string | null;
      timeZone: string | null;
      lastJobAt: number | null;
      jobs: ClaimedPrintJob[];
    };

/** HMGET comes back as an array or an object depending on client deserialization. */
function hashFields(fields: string[], raw: unknown): Record<string, string | null> | null {
  if (raw == null) return null;
  if (Array.isArray(raw)) {
    return Object.fromEntries(fields.map((f, i) => [f, raw[i] == null ? null : String(raw[i])]));
  }
  return raw as Record<string, string | null>;
}

const JOB_FIELDS = ["kind", "connection", "host", "port", "usbPath", "copies", "data"];
const STATUS_FIELDS = ["branchId", "status", "error"];

function requireRedis() {
  const redis = getPrintHubRedis();
  if (!redis) throw new Error("Print hub queue is not configured");
  return redis;
}

export async function claimJobs(tokenHash: string, version: string | null, max = CLAIM_BATCH_SIZE): Promise<ClaimResult> {
  const redis = requireRedis();
  const now = Date.now();
  const raw = (await redis.eval(CLAIM_SCRIPT, [hubKeys.auth(tokenHash)], [
    hubKeys.prefix,
    String(now),
    String(JOB_LEASE_MS),
    String(JOB_MAX_ATTEMPTS),
    String(Math.min(CLAIM_BATCH_SIZE, Math.max(1, max))),
    (version ?? "").replace(/\|/g, "").slice(0, 32),
    String(SEEN_TTL_SECONDS),
  ])) as string[];

  if (raw[0] !== "ok") return { kind: raw[0] === "suspended" ? "suspended" : "noauth" };
  const [, hubId, name, branchName, branchId, hours, tz, last, ...ids] = raw;

  let jobs: ClaimedPrintJob[] = [];
  if (ids.length > 0) {
    const pipe = redis.pipeline();
    for (const id of ids) pipe.hmget(hubKeys.job(id), ...JOB_FIELDS);
    const rows = (await pipe.exec()) as unknown[];
    jobs = ids.flatMap((id, i) => {
      const row = hashFields(JOB_FIELDS, rows[i]);
      if (!row?.data) return [];
      const connection = row.connection === "USB" || (!row.host && row.usbPath) ? "USB" : "NETWORK";
      if (connection === "NETWORK" && !row.host) return [];
      return [
        {
          id,
          kind: row.kind ?? "RECEIPT",
          connection,
          host: row.host || null,
          port: row.port ? Number(row.port) || 9100 : null,
          usbPath: row.usbPath || null,
          copies: Number(row.copies) || 1,
          dataBase64: row.data,
        },
      ];
    });
  }

  return {
    kind: "ok",
    hub: { id: hubId, name, branchId, branchName },
    hours: hours || null,
    timeZone: tz || null,
    lastJobAt: last ? Number(last) : null,
    jobs,
  };
}

export async function reportJob(
  tokenHash: string,
  jobId: string,
  result: { ok: boolean; error?: string | null },
): Promise<"PRINTED" | "PENDING" | "FAILED" | "notfound" | "noauth"> {
  const redis = requireRedis();
  const raw = (await redis.eval(REPORT_SCRIPT, [hubKeys.auth(tokenHash)], [
    hubKeys.prefix,
    jobId,
    result.ok ? "1" : "0",
    (result.error || "Printer did not accept the job").slice(0, 500),
    String(Date.now()),
    String(JOB_MAX_ATTEMPTS),
    String(JOB_RETRY_DELAY_MS),
  ])) as string[];
  return raw[0] as "PRINTED" | "PENDING" | "FAILED" | "notfound" | "noauth";
}

export async function enqueueJob(job: {
  branchId: string;
  printerId: string;
  kind: string;
  connection: "NETWORK" | "USB";
  host: string | null;
  port: number | null;
  usbPath: string | null;
  copies: number;
  dataBase64: string;
  createdById: string | null;
}): Promise<string> {
  const redis = requireRedis();
  const id = randomUUID();
  const now = Date.now();
  const tx = redis.multi();
  tx.hset(hubKeys.job(id), {
    branchId: job.branchId,
    printerId: job.printerId,
    kind: job.kind,
    connection: job.connection,
    host: job.host ?? "",
    port: job.port != null ? String(job.port) : "",
    usbPath: job.usbPath ?? "",
    copies: String(job.copies),
    data: job.dataBase64,
    status: "PENDING",
    attempts: "0",
    createdAt: String(now),
    expiresAt: String(now + JOB_TTL_MS),
    createdById: job.createdById ?? "",
  });
  tx.expire(hubKeys.job(id), JOB_RETENTION_SECONDS);
  tx.rpush(hubKeys.pending(job.branchId), id);
  tx.expire(hubKeys.pending(job.branchId), JOB_RETENTION_SECONDS);
  tx.set(hubKeys.last(job.branchId), String(now), { ex: 600 });
  await tx.exec();
  return id;
}

export async function getJobStatus(
  jobId: string,
): Promise<{ branchId: string; status: string; error: string | null } | null> {
  const redis = requireRedis();
  const row = hashFields(STATUS_FIELDS, await redis.hmget(hubKeys.job(jobId), ...STATUS_FIELDS));
  if (!row?.status || !row.branchId) return null;
  return { branchId: row.branchId, status: row.status, error: row.error || null };
}

/** Last poll per hub id. */
export async function getHubsSeen(
  hubIds: string[],
): Promise<Map<string, { at: number; version: string | null }>> {
  const map = new Map<string, { at: number; version: string | null }>();
  if (hubIds.length === 0) return map;
  const redis = requireRedis();
  const values = (await redis.mget(...hubIds.map(hubKeys.seen))) as (string | null)[];
  hubIds.forEach((id, i) => {
    const seen = parseSeen(values[i]);
    if (seen) map.set(id, seen);
  });
  return map;
}

export type HubAuthRecord = {
  tokenHash: string;
  hubId: string;
  branchId: string;
  organizationId: string;
  name: string;
  branchName: string;
};

export type OrgHubState = {
  organizationId: string;
  suspended: boolean;
  hours: unknown;
  timeZone: string | null;
};

export async function writeHubState(org: OrgHubState, hubs: HubAuthRecord[], revokeTokenHashes: string[] = []) {
  const redis = requireRedis();
  const tx = redis.multi();
  tx.hset(hubKeys.org(org.organizationId), {
    suspended: org.suspended ? "1" : "0",
    hours: org.hours ? JSON.stringify(org.hours) : "",
    tz: org.timeZone ?? "",
  });
  for (const hub of hubs) {
    tx.hset(hubKeys.auth(hub.tokenHash), {
      hubId: hub.hubId,
      branchId: hub.branchId,
      organizationId: hub.organizationId,
      name: hub.name,
      branchName: hub.branchName,
    });
    tx.del(hubKeys.miss(hub.tokenHash));
  }
  for (const tokenHash of revokeTokenHashes) tx.del(hubKeys.auth(tokenHash));
  await tx.exec();
}

export async function revokeHubAuth(tokenHash: string, hubId: string) {
  const redis = requireRedis();
  await redis.del(hubKeys.auth(tokenHash), hubKeys.seen(hubId));
}

/** True when this unknown token was already checked against Postgres recently. */
export async function wasRecentAuthMiss(tokenHash: string): Promise<boolean> {
  const redis = requireRedis();
  return (await redis.exists(hubKeys.miss(tokenHash))) === 1;
}

export async function recordAuthMiss(tokenHash: string) {
  const redis = requireRedis();
  await redis.set(hubKeys.miss(tokenHash), "1", { ex: AUTH_MISS_TTL_SECONDS });
}
