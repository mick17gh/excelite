"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Printer } from "lucide-react";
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
  /** Fires when a job is successfully sent (or cleared for a new order). */
  onSentChange?: (sent: boolean) => void;
};

function orderKey(order: ThermalReceiptOrder): string {
  const withId = order as ThermalReceiptOrder & { id?: string };
  return String(withId.id ?? order.orderNumber ?? order.createdAt ?? "");
}

/** "Thermal print" for a receipt; disabled with the reason when no printer is usable. Hidden when the branch has none. */
export function ThermalReceiptButton({
  branchId,
  order,
  formatCurrency,
  storefrontUrl,
  autoPrint = false,
  iconOnly = false,
  className,
  onSentChange,
}: Props) {
  const setup = useBranchPrintSetup(branchId);
  const printers = setup?.printers ?? null;
  const { targets, canUseThermal, thermalDisabledReason, printing, printReceipt, networkRoute } =
    useThermalPrinter(printers, "receipt", { hasPrintHub: setup?.hasPrintHub });
  const autoPrinted = useRef(false);
  const [sent, setSent] = useState(false);
  const key = orderKey(order);

  useEffect(() => {
    autoPrinted.current = false;
    setSent(false);
    onSentChange?.(false);
    // Only reset when the receipt identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onSentChange is a render callback
  }, [key]);

  useEffect(() => {
    if (!autoPrint || autoPrinted.current || !canUseThermal || sent) return;
    autoPrinted.current = true;
    void (async () => {
      const ok = await printReceipt(order, { formatCurrency, storefrontUrl });
      if (ok) {
        setSent(true);
        onSentChange?.(true);
      } else {
        autoPrinted.current = false;
      }
    })();
  }, [
    autoPrint,
    canUseThermal,
    sent,
    order,
    formatCurrency,
    storefrontUrl,
    printReceipt,
    onSentChange,
  ]);

  if (!printers || targets.length === 0) return null;

  const runPrint = async () => {
    const ok = await printReceipt(order, { formatCurrency, storefrontUrl });
    if (ok) {
      setSent(true);
      onSentChange?.(true);
    }
  };

  const via = networkRoute === "hub" ? " via the branch print hub" : "";
  const tip = sent
    ? "Receipt already sent to the printer"
    : (thermalDisabledReason ?? `Print on ${targets.map((t) => t.label).join(", ")}${via}`);

  if (sent) {
    const sentButton = (
      <Button
        type="button"
        variant="outline"
        size={iconOnly ? "icon" : "default"}
        className={cn(iconOnly && "h-8 w-8", className)}
        disabled
        aria-label="Sent to printer"
      >
        <CheckCircle2
          className={cn("h-4 w-4 text-emerald-600", !iconOnly && "mr-2")}
          aria-hidden
        />
        {!iconOnly && "Sent to printer"}
      </Button>
    );

    return (
      <span className={cn("inline-flex items-center gap-1.5", !iconOnly && "w-full sm:w-auto")}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">{sentButton}</span>
          </TooltipTrigger>
          <TooltipContent>{tip}</TooltipContent>
        </Tooltip>
        <Button
          type="button"
          variant="ghost"
          size={iconOnly ? "icon" : "sm"}
          className={cn(iconOnly && "h-8 w-8", "text-muted-foreground")}
          disabled={!canUseThermal || printing}
          aria-label="Print again"
          title="Print again"
          onClick={() => void runPrint()}
        >
          {printing ? (
            <Loader2 className={cn("h-4 w-4 animate-spin", !iconOnly && "mr-1")} aria-hidden />
          ) : (
            <Printer className={cn("h-4 w-4", !iconOnly && "mr-1")} aria-hidden />
          )}
          {!iconOnly && "Print again"}
        </Button>
      </span>
    );
  }

  const button = (
    <Button
      type="button"
      variant="outline"
      size={iconOnly ? "icon" : "default"}
      className={cn(iconOnly && "h-8 w-8", className)}
      disabled={!canUseThermal || printing}
      aria-label="Thermal print"
      onClick={() => void runPrint()}
    >
      {printing ? (
        <Loader2 className={cn("h-4 w-4 animate-spin", !iconOnly && "mr-2")} aria-hidden />
      ) : (
        <Printer className={cn("h-4 w-4", !iconOnly && "mr-2")} aria-hidden />
      )}
      {!iconOnly && "Thermal print"}
    </Button>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("inline-flex", !iconOnly && "w-full sm:w-auto")}>{button}</span>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}
