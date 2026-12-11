import { createHash, randomBytes } from "node:crypto";
import { HUB_TOKEN_PREFIX } from "@/lib/print-hub/rules";

export function generateHubToken(): string {
  return `${HUB_TOKEN_PREFIX}${randomBytes(24).toString("base64url")}`;
}

export function hashHubToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Short, non-secret identifier shown in the admin list. */
export function hubTokenPrefix(token: string): string {
  return token.slice(0, HUB_TOKEN_PREFIX.length + 6);
}

/** Bearer token from an Authorization header, if it looks like a hub token. */
export function readBearerHubToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  const token = match?.[1] ?? null;
  return token && token.startsWith(HUB_TOKEN_PREFIX) && token.length <= 128 ? token : null;
}
