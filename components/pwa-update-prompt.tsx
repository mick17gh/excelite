"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useSerwist } from "@serwist/next/react";
import { Button } from "@/components/ui/button";

const UPDATE_CHECK_MS = 60_000;

/**
 * When a new service worker is waiting (after a deploy), show a banner so
 * users already in the app can refresh into the update on their own click.
 */
export function PwaUpdatePrompt() {
  const { serwist } = useSerwist();
  const [updateReady, setUpdateReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!serwist || typeof window === "undefined") return;

    const onWaiting = () => setUpdateReady(true);
    serwist.addEventListener("waiting", onWaiting);

    // If a worker is already waiting when this tab opens.
    void navigator.serviceWorker?.getRegistration().then((reg) => {
      if (reg?.waiting) setUpdateReady(true);
    });

    const check = () => {
      void navigator.serviceWorker?.getRegistration().then((reg) => {
        void reg?.update();
      });
    };
    check();
    const id = window.setInterval(check, UPDATE_CHECK_MS);

    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      serwist.removeEventListener("waiting", onWaiting);
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [serwist]);

  if (!updateReady) return null;

  const applyUpdate = () => {
    if (!serwist || refreshing) return;
    setRefreshing(true);

    const reload = () => window.location.reload();

    serwist.addEventListener("controlling", () => {
      reload();
    });
    serwist.messageSkipWaiting();

    // Fallback if controlling never fires (e.g. no previous controller).
    window.setTimeout(reload, 1500);
  };

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4"
    >
      <div className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border border-[#0066FF]/25 bg-white px-3 py-2.5 shadow-lg dark:bg-card">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-[#001F5C] dark:text-foreground">
            Update available
          </p>
          <p className="text-xs text-muted-foreground">
            Refresh to get the latest ServGo version.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          className="shrink-0 rounded-lg bg-[#0066FF] hover:bg-[#0052CC]"
          disabled={refreshing}
          onClick={applyUpdate}
        >
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
          {refreshing ? "Updating…" : "Refresh"}
        </Button>
      </div>
    </div>
  );
}
