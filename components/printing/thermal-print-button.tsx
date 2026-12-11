"use client";

import { useEffect, useRef } from "react";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useBranchPrintSetup } from "@/hooks/use-branch-printers";
import { useThermalPrinter } from "@/hooks/use-thermal-printer";
import type { ThermalReceiptOrder } from "@/lib/printing/escpos/build-receipt";
import { cn } from "@/lib/utils";

export const AUTO_PRINT_STORAGE_KEY = "servgo.autoPrintReceipt";

export function readAutoPrintPreference(): boolean {
  try {
    return window.localStorage.getItem(AUTO_PRINT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeAutoPrintPreference(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(AUTO_PRINT_STORAGE_KEY, "1");
    else window.localStorage.removeItem(AUTO_PRINT_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}

type Props = {
  branchId: string | null | undefined;
  order: ThermalReceiptOrder;
  formatCurrency: (n: number) => string;
  storefrontUrl?: string | null;
  /** Print once automatically as soon as a printer is usable. */
  autoPrint?: boolean;
  iconOnly?: boolean;
  className?: string;
};

/** "Thermal print" for a receipt; disabled with the reason when no printer is usable. Hidden when the branch has none. */
export function ThermalReceiptButton({
  branchId,
  order,
  formatCurrency,
  storefrontUrl,
  autoPrint = false,
  iconOnly = false,
  className,
}: Props) {
  const setup = useBranchPrintSetup(branchId);
  const printers = setup?.printers ?? null;
  const { targets, canUseThermal, thermalDisabledReason, printing, printReceipt, networkRoute } =
    useThermalPrinter(printers, "receipt", { hasPrintHub: setup?.hasPrintHub });
  const autoPrinted = useRef(false);

  useEffect(() => {
    if (!autoPrint || autoPrinted.current || !canUseThermal) return;
    autoPrinted.current = true;
    void printReceipt(order, { formatCurrency, storefrontUrl });
  }, [autoPrint, canUseThermal, order, formatCurrency, storefrontUrl, printReceipt]);

  if (!printers || targets.length === 0) return null;

  const button = (
    <Button
      type="button"
      variant="outline"
      size={iconOnly ? "icon" : "default"}
      className={cn(iconOnly && "h-8 w-8", className)}
      disabled={!canUseThermal || printing}
      aria-label="Thermal print"
      onClick={() => void printReceipt(order, { formatCurrency, storefrontUrl })}
    >
      {printing ? (
        <Loader2 className={cn("h-4 w-4 animate-spin", !iconOnly && "mr-2")} aria-hidden />
      ) : (
        <Printer className={cn("h-4 w-4", !iconOnly && "mr-2")} aria-hidden />
      )}
      {!iconOnly && "Thermal print"}
    </Button>
  );

  const via = networkRoute === "hub" ? " via the branch print hub" : "";
  const tip = thermalDisabledReason ?? `Print on ${targets.map((t) => t.label).join(", ")}${via}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("inline-flex", !iconOnly && "w-full sm:w-auto")}>{button}</span>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}
