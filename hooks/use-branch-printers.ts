"use client";

import { useEffect, useState } from "react";
import { getBranchPrinterTargets } from "@/lib/actions/branch-printers";
import type { BranchPrintSetup, ThermalPrinterTarget } from "@/lib/printing/types";

const CACHE_MS = 5 * 60_000;
const EMPTY_SETUP: BranchPrintSetup = { printers: [], hasPrintHub: false };
const cache = new Map<string, { at: number; data: BranchPrintSetup }>();
const inflight = new Map<string, Promise<BranchPrintSetup>>();

function loadSetup(branchId: string): Promise<BranchPrintSetup> {
  const hit = cache.get(branchId);
  if (hit && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit.data);
  const pending = inflight.get(branchId);
  if (pending) return pending;
  const request = getBranchPrinterTargets(branchId)
    .then((res) => {
      const data = res.success ? res.data : EMPTY_SETUP;
      cache.set(branchId, { at: Date.now(), data });
      return data;
    })
    .catch(() => EMPTY_SETUP)
    .finally(() => inflight.delete(branchId));
  inflight.set(branchId, request);
  return request;
}

/** Printers + print hub flag for a branch, cached for a few minutes per browser tab. Null while loading. */
export function useBranchPrintSetup(branchId: string | null | undefined): BranchPrintSetup | null {
  const [state, setState] = useState<{ branchId: string; setup: BranchPrintSetup } | null>(null);

  useEffect(() => {
    if (!branchId) return;
    let cancelled = false;
    void loadSetup(branchId).then((setup) => {
      if (!cancelled) setState({ branchId, setup });
    });
    return () => {
      cancelled = true;
    };
  }, [branchId]);

  if (!branchId) return EMPTY_SETUP;
  return state?.branchId === branchId ? state.setup : null;
}

/** Active thermal printers for a branch. Null while loading. */
export function useBranchPrinters(branchId: string | null | undefined): ThermalPrinterTarget[] | null {
  return useBranchPrintSetup(branchId)?.printers ?? null;
}
