/**
 * Edge-safe host parsing for multi-store routing.
 *
 * NEXT_PUBLIC_ROOT_DOMAIN  e.g. "servgo.app"  ->  {slug}.servgo.app serves that store
 * NEXT_PUBLIC_APP_HOSTS    extra comma-separated hosts that always serve the app
 */

export type ParsedHost =
  | { kind: "app" }
  | { kind: "subdomain"; slug: string }
  | { kind: "custom"; host: string };

const RESERVED_SUBDOMAINS = new Set([
  "www",
  "app",
  "api",
  "admin",
  "dashboard",
  "platform",
  "pos",
  "kitchen",
  "mail",
  "static",
  "assets",
  "cdn",
]);

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeHost(host: string | null | undefined): string {
  if (!host) return "";
  const first = host.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.replace(/:\d+$/, "").replace(/\.$/, "");
}

export function getRootDomain(): string {
  return normalizeHost(process.env.NEXT_PUBLIC_ROOT_DOMAIN || "");
}

function hostFromUrl(url: string | undefined): string {
  if (!url) return "";
  try {
    return normalizeHost(new URL(url).host);
  } catch {
    return "";
  }
}

function getExtraAppHosts(): string[] {
  const hosts = (process.env.NEXT_PUBLIC_APP_HOSTS || "")
    .split(",")
    .map((h) => normalizeHost(h))
    .filter(Boolean);
  const appUrlHost = hostFromUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (appUrlHost) hosts.push(appUrlHost);
  return hosts;
}

export function isValidStoreSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug) && !RESERVED_SUBDOMAINS.has(slug);
}

function isLocalOrPreviewHost(host: string): boolean {
  if (host === "localhost" || host === "[::1]") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return (
    host.endsWith(".vercel.app") ||
    host.endsWith(".ngrok-free.app") ||
    host.endsWith(".ngrok.io")
  );
}

/**
 * Classify a request host.
 * Local dev supports `{slug}.localhost` as a subdomain store.
 */
export function parseHost(
  rawHost: string | null | undefined,
  rootDomain: string = getRootDomain(),
  appHosts: string[] = getExtraAppHosts(),
): ParsedHost {
  const host = normalizeHost(rawHost);
  if (!host) return { kind: "app" };

  if (host.endsWith(".localhost")) {
    const slug = host.slice(0, -".localhost".length);
    return !slug.includes(".") && isValidStoreSlug(slug) ? { kind: "subdomain", slug } : { kind: "app" };
  }

  if (appHosts.includes(host) || isLocalOrPreviewHost(host)) return { kind: "app" };

  // Without a root domain, only hosts we know serve the app are "app"; anything else is a custom domain.
  if (!rootDomain) return appHosts.length > 0 ? { kind: "custom", host } : { kind: "app" };
  if (host === rootDomain || host === `www.${rootDomain}`) return { kind: "app" };

  if (host.endsWith(`.${rootDomain}`)) {
    const sub = host.slice(0, -(rootDomain.length + 1));
    if (sub.includes(".") || !isValidStoreSlug(sub)) return { kind: "app" };
    return { kind: "subdomain", slug: sub };
  }

  return { kind: "custom", host };
}

/** Normalize a user-entered custom domain; returns null when invalid. */
export function normalizeCustomDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let value = input.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "").split("/")[0] ?? "";
  value = normalizeHost(value);
  if (!value || value.length > 253) return null;
  const labels = value.split(".");
  if (labels.length < 2) return null;
  const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (!labels.every((l) => labelPattern.test(l))) return null;
  const root = getRootDomain();
  if (root && (value === root || value.endsWith(`.${root}`))) return null;
  return value;
}
