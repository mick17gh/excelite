import "server-only";

import { Redis } from "@upstash/redis";

let client: Redis | null | undefined;

/** Upstash REST credentials (Marketplace integration sets either naming). */
function credentials(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

export function isPrintHubQueueConfigured(): boolean {
  return credentials() !== null;
}

/** Redis for the print hub queue, or null when Upstash isn't configured. */
export function getPrintHubRedis(): Redis | null {
  if (client !== undefined) return client;
  const creds = credentials();
  client = creds ? new Redis({ url: creds.url, token: creds.token, automaticDeserialization: false }) : null;
  return client;
}

export const PRINT_HUB_NOT_CONFIGURED =
  "Print hubs need Upstash Redis on the server (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)";

const PREFIX = process.env.PRINT_HUB_REDIS_PREFIX || "ph:";

export const hubKeys = {
  prefix: PREFIX,
  auth: (tokenHash: string) => `${PREFIX}auth:${tokenHash}`,
  miss: (tokenHash: string) => `${PREFIX}miss:${tokenHash}`,
  org: (organizationId: string) => `${PREFIX}org:${organizationId}`,
  seen: (hubId: string) => `${PREFIX}seen:${hubId}`,
  job: (jobId: string) => `${PREFIX}job:${jobId}`,
  pending: (branchId: string) => `${PREFIX}pending:${branchId}`,
  claimed: (branchId: string) => `${PREFIX}claimed:${branchId}`,
  last: (branchId: string) => `${PREFIX}last:${branchId}`,
};
