"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

function isStaleChunkError(error: Error): boolean {
  const msg = error.message || "";
  return (
    error.name === "ChunkLoadError" ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app/error]", error);
    if (!isStaleChunkError(error)) return;
    try {
      if (sessionStorage.getItem("servgo:stale-client-reload") === "1") return;
      sessionStorage.setItem("servgo:stale-client-reload", "1");
    } catch {
      // continue
    }
    window.location.reload();
  }, [error]);

  const reload = () => {
    window.location.reload();
  };

  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          The page may have gone stale after the screen locked or an update. Reload to continue.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" onClick={reload} className="rounded-xl bg-[#0066FF] hover:bg-[#0052CC]">
          Reload
        </Button>
        <Button type="button" variant="outline" onClick={reset} className="rounded-xl">
          Try again
        </Button>
      </div>
    </div>
  );
}
