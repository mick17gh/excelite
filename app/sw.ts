/// <reference types="@serwist/next/typings" />
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Next may emit optional RSC boundary chunks in the manifest that 404 at runtime. */
function filterPrecacheEntries(
  entries: (PrecacheEntry | string)[] | undefined,
): (PrecacheEntry | string)[] {
  if (!entries?.length) return [];
  return entries.filter((entry) => {
    const url = typeof entry === "string" ? entry : entry.url;
    return !url.includes("/_next/static/chunks/next/dist/client/components/builtin/");
  });
}

const PRIVATE_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[^.]+\.local)$/i;

/** Print relay calls (per-browser URL, usually 127.0.0.1:9312) must never be served from cache. */
const printRelayBypass = {
  matcher: ({ url }: { url: URL }) =>
    url.origin !== self.location.origin && (PRIVATE_HOST.test(url.hostname) || url.port === "9312"),
  handler: new NetworkOnly(),
};

const serwist = new Serwist({
  precacheEntries: filterPrecacheEntries(self.__SW_MANIFEST),
  // Stay waiting until the app UI posts SKIP_WAITING (update prompt).
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [printRelayBypass, ...defaultCache],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
