"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useIntervalWhenVisible } from "@/hooks/use-interval-when-visible";
import type { ThermalReceiptOrder } from "@/lib/printing/escpos/build-receipt";
import { printThermalLabel, printThermalReceipt } from "@/lib/printing/print-jobs";
import {
  PRINT_ROUTE_CHANGED_EVENT,
  getPrintRoutePreference,
  isLikelyMobileDevice,
  needsRelayCheck,
  resolveNetworkDelivery,
  type PrintRoutePreference,
  type RelayStatus,
} from "@/lib/printing/print-route";
import { RELAY_URL_CHANGED_EVENT } from "@/lib/printing/relay-url";
import { labelTargets, receiptTargets } from "@/lib/printing/targets";
import { checkRelayHealth } from "@/lib/printing/transports/network-relay";
import { isWebSerialSupported } from "@/lib/printing/transports/web-serial";
import type { PrintJobResult, ThermalLabel, ThermalPrinterTarget } from "@/lib/printing/types";

function reportResult(result: PrintJobResult, what: string) {
  const failed = result.results.filter((r) => !r.ok);
  const queued = result.results.filter((r) => r.ok && r.queued);
  if (failed.length === 0) {
    if (queued.length > 0 && queued.length === result.printed) {
      toast.info(`${what} sent to the branch print hub. It will print when the printer responds.`);
    } else {
      toast.success(result.printed > 1 ? `${what} sent to ${result.printed} printers` : `${what} printed`);
    }
  } else {
    toast.warning(
      `${what} printed on ${result.printed} of ${result.results.length} printers. ${failed
        .map((f) => `${f.label}: ${f.error}`)
        .join("; ")}`,
    );
  }
}

/**
 * Thermal printing for one branch's printers. `purpose` picks receipt or label targets.
 * Network printers go through this computer's relay or the branch print hub. USB uses Web Serial
 * on desktop, or the print hub (hub PC USB path) on phones/tablets. Relay health is polled only
 * when it may be used.
 */
export function useThermalPrinter(
  printers: ThermalPrinterTarget[] | null | undefined,
  purpose: "receipt" | "label" = "receipt",
  opts: { hasPrintHub?: boolean } = {},
) {
  const hasPrintHub = Boolean(opts.hasPrintHub);
  const targets = useMemo(() => {
    const list = printers ?? [];
    return purpose === "label" ? labelTargets(list) : receiptTargets(list);
  }, [printers, purpose]);

  const hasNetwork = targets.some((t) => t.connection === "NETWORK");
  const hasUsb = targets.some((t) => t.connection === "USB");
  const [relay, setRelay] = useState<RelayStatus>("unknown");
  const [printing, setPrinting] = useState(false);
  const [device, setDevice] = useState<{
    serialSupported: boolean;
    mobile: boolean;
    preference: PrintRoutePreference;
  }>({ serialSupported: false, mobile: false, preference: "auto" });

  useEffect(() => {
    const read = () =>
      setDevice({
        serialSupported: isWebSerialSupported(),
        mobile: isLikelyMobileDevice(),
        preference: getPrintRoutePreference(),
      });
    void Promise.resolve().then(read);
    window.addEventListener(PRINT_ROUTE_CHANGED_EVENT, read);
    return () => window.removeEventListener(PRINT_ROUTE_CHANGED_EVENT, read);
  }, []);

  const checkRelay =
    hasNetwork &&
    needsRelayCheck({ preference: device.preference, hasPrintHub, mobile: device.mobile });

  const refreshRelay = useCallback(async () => {
    const health = await checkRelayHealth();
    setRelay(health.ok ? "online" : "offline");
  }, []);

  useEffect(() => {
    if (!checkRelay) return;
    void refreshRelay();
    const onChange = () => void refreshRelay();
    window.addEventListener(RELAY_URL_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(RELAY_URL_CHANGED_EVENT, onChange);
  }, [checkRelay, refreshRelay]);

  useIntervalWhenVisible(() => void refreshRelay(), 30_000, checkRelay);

  const network = useMemo(
    () =>
      resolveNetworkDelivery({
        preference: device.preference,
        hasPrintHub,
        relayStatus: relay,
        mobile: device.mobile,
      }),
    [device.preference, device.mobile, hasPrintHub, relay],
  );

  const localUsbUsable = hasUsb && device.serialSupported;
  const hubUsable = hasPrintHub && network.route === "hub" && (hasNetwork || hasUsb);
  const relayNetworkUsable = hasNetwork && network.route === "relay" && relay !== "offline";
  const canReachPrinter = localUsbUsable || hubUsable || relayNetworkUsable;

  let thermalDisabledReason: string | null = null;
  if (targets.length === 0) {
    thermalDisabledReason =
      purpose === "label"
        ? "No label or receipt printer is set up for this branch"
        : "No receipt printer is set up for this branch";
  } else if (!canReachPrinter) {
    if (hasUsb && !hasNetwork && !hasPrintHub) {
      thermalDisabledReason = device.mobile
        ? "Set up a branch print hub (with USB device path) to print from phones and tablets"
        : "USB thermal printing requires Chrome or Edge on this computer";
    } else if (hasNetwork && relay === "offline" && !hasPrintHub) {
      thermalDisabledReason = device.mobile
        ? "Set up a branch print hub to print from phones and tablets"
        : "Print relay is offline on this computer";
    } else if ((hasNetwork || hasUsb) && hasPrintHub && network.route !== "hub" && relay === "offline") {
      thermalDisabledReason = "Print relay is offline on this computer";
    } else {
      thermalDisabledReason = "No reachable thermal printer";
    }
  }
  const canUseThermal = thermalDisabledReason === null;

  const printReceipt = useCallback(
    async (
      order: ThermalReceiptOrder,
      printOpts: { formatCurrency: (n: number) => string; storefrontUrl?: string | null },
    ): Promise<boolean> => {
      setPrinting(true);
      try {
        const result = await printThermalReceipt(order, targets, printOpts, network);
        reportResult(result, "Receipt");
        return result.printed > 0;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Thermal print failed");
        return false;
      } finally {
        setPrinting(false);
        // Don't block the UI spinner on a health check.
        if (checkRelay) void refreshRelay();
      }
    },
    [targets, network, checkRelay, refreshRelay],
  );

  const printLabel = useCallback(
    async (label: ThermalLabel, copies = 1): Promise<boolean> => {
      setPrinting(true);
      try {
        reportResult(await printThermalLabel(label, targets, copies, network), "Label");
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Label print failed");
        return false;
      } finally {
        setPrinting(false);
      }
    },
    [targets, network],
  );

  return {
    targets,
    canUseThermal,
    thermalDisabledReason,
    relayStatus: checkRelay ? relay : null,
    networkRoute: hasNetwork ? network.route : null,
    printing,
    printReceipt,
    printLabel,
    refreshRelay,
  };
}
