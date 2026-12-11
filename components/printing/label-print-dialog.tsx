"use client";

import { useEffect, useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { printMenuBarcodeLabel } from "@/lib/printing/browser-label";
import { useBranchPrintSetup } from "@/hooks/use-branch-printers";
import { filterBranchesForUser, useBranchRestrictions } from "@/hooks/use-branch-restrictions";
import { useThermalPrinter } from "@/hooks/use-thermal-printer";
import { getBranches } from "@/lib/actions/branches";
import type { ThermalLabel } from "@/lib/printing/types";

const LABEL_BRANCH_KEY = "servgo.labelBranchId";

type BranchOption = { id: string; name: string };

/** Print a product barcode label on a branch's thermal label printer, or via the browser. */
export function LabelPrintDialog({
  open,
  onOpenChange,
  label,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: ThermalLabel | null;
}) {
  const { canViewAllBranches, userBranchId } = useBranchRestrictions();
  const [branches, setBranches] = useState<BranchOption[] | null>(null);
  const [branchId, setBranchId] = useState<string>("");
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    if (!open || branches) return;
    let cancelled = false;
    void getBranches().then((res) => {
      if (cancelled) return;
      const all = (res.data ?? []).map((b: { id: string; name: string; isActive?: boolean }) => ({
        id: b.id,
        name: b.name,
      }));
      const visible = filterBranchesForUser(all, canViewAllBranches, userBranchId);
      setBranches(visible);
      let saved: string | null = null;
      try {
        saved = window.localStorage.getItem(LABEL_BRANCH_KEY);
      } catch {
        saved = null;
      }
      const preferred =
        visible.find((b) => b.id === saved)?.id ??
        visible.find((b) => b.id === userBranchId)?.id ??
        visible[0]?.id ??
        "";
      setBranchId(preferred);
    });
    return () => {
      cancelled = true;
    };
  }, [open, branches, canViewAllBranches, userBranchId]);

  const setup = useBranchPrintSetup(branchId || null);
  const printers = setup?.printers ?? null;
  const { targets, canUseThermal, thermalDisabledReason, printing, printLabel, networkRoute } =
    useThermalPrinter(printers, "label", { hasPrintHub: setup?.hasPrintHub });

  const chooseBranch = (id: string) => {
    setBranchId(id);
    try {
      window.localStorage.setItem(LABEL_BRANCH_KEY, id);
    } catch {
      // storage unavailable
    }
  };

  const safeCopies = Math.min(50, Math.max(1, Math.floor(copies) || 1));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Print barcode label</DialogTitle>
          <DialogDescription>
            {label ? `${label.productName} · ${label.sku.toUpperCase()}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Branch printer</Label>
            {branches === null ? (
              <div className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading...
              </div>
            ) : (
              <Select value={branchId} onValueChange={chooseBranch}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="label-copies">Copies</Label>
            <Input
              id="label-copies"
              type="number"
              min={1}
              max={50}
              value={copies}
              onChange={(e) => setCopies(Number(e.target.value) || 1)}
            />
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          {printers === null && branchId
            ? "Checking printers..."
            : targets.length > 0
              ? thermalDisabledReason ??
                `Thermal printer: ${targets.map((t) => t.label).join(", ")}${
                  networkRoute === "hub" ? " (via branch print hub)" : ""
                }`
              : "This branch has no thermal printer. Use browser print instead."}
        </p>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!label}
            onClick={() => {
              if (!label) return;
              printMenuBarcodeLabel({
                sku: label.sku,
                productName: label.productName,
                price: label.price ?? undefined,
              });
            }}
          >
            <Printer className="mr-2 h-4 w-4" aria-hidden />
            Browser print
          </Button>
          <Button
            type="button"
            disabled={!label || !canUseThermal || printing}
            onClick={async () => {
              if (!label) return;
              if (await printLabel(label, safeCopies)) onOpenChange(false);
            }}
          >
            {printing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Printer className="mr-2 h-4 w-4" aria-hidden />
            )}
            Thermal print{safeCopies > 1 ? ` (${safeCopies})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
