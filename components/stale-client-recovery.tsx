"use client";

import { useEffect } from "react";

const RELOAD_GUARD_KEY = "servgo:stale-client-reload";

function isStaleClientError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  return (
    name === "ChunkLoadError" ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /error loading dynamically imported module/i.test(message) ||
    /CSS_CHUNK_LOAD_FAILED/i.test(message)
  );
}

function reloadOnce(reason: string) {
  if (typeof window === "undefined") return;
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === "1") return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, "1");
  } catch {
    // sessionStorage blocked — still try one reload
  }
  console.warn(`[stale-client-recovery] Reloading (${reason})`);
  window.location.reload();
}

function clearReloadGuard() {
  try {
    sessionStorage.removeItem(RELOAD_GUARD_KEY);
  } catch {
    // ignore
  }
}

/**
 * Recovers from frozen mobile tabs / screen-lock wakes where a service worker
 * or deploy left the page with mismatched JS chunks (Next "Application error").
 */
export function StaleClientRecovery() {
  useEffect(() => {
    // Successful boot after a recovery reload — allow a future recovery.
    clearReloadGuard();

    const onError = (event: ErrorEvent) => {
      if (isStaleClientError(event.error) || isStaleClientError(event.message)) {
        event.preventDefault();
        reloadOnce("window.error");
      }
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      if (isStaleClientError(event.reason)) {
        event.preventDefault();
        reloadOnce("unhandledrejection");
      }
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    // New SW took over while this tab was frozen (common after deploy + lock screen).
    let refreshing = false;
    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      reloadOnce("serviceWorker.controllerchange");
    };
    navigator.serviceWorker?.addEventListener("controllerchange", onControllerChange);

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
