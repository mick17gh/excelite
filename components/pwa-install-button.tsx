"use client";

import { Download, Share } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { cn } from "@/lib/utils";

type Props = {
  className?: string;
};

/** In-app Install / Add to Home Screen for the ServGo PWA. Hidden when already installed. */
export function PwaInstallButton({ className }: Props) {
  const { canInstall, showIosHint, installed, install } = usePwaInstall();

  if (installed || (!canInstall && !showIosHint)) return null;

  const onClick = async () => {
    if (canInstall) {
      const ok = await install();
      if (ok) toast.success("App installed");
      return;
    }
    toast.message("Add ServGo to your Home Screen", {
      description: "Tap Share, then Add to Home Screen.",
      duration: 8000,
    });
  };

  const label = canInstall ? "Install app" : "Install";

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn(
        "h-9 gap-1.5 border-[#0066FF]/25 px-2.5 text-[#0052CC] hover:bg-[#0066FF]/10 hover:text-[#0052CC] sm:px-3",
        className,
      )}
      onClick={() => void onClick()}
      aria-label={canInstall ? "Install app" : "Add to Home Screen"}
      title={canInstall ? "Install app" : "Add to Home Screen"}
    >
      {showIosHint && !canInstall ? (
        <Share className="h-4 w-4 shrink-0" aria-hidden />
      ) : (
        <Download className="h-4 w-4 shrink-0" aria-hidden />
      )}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
