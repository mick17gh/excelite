"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  History,
  Loader2,
  Minus,
  PackagePlus,
  Plus,
  ScanBarcode,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { AddInventoryItemForm } from "@/components/inventory/inventory-forms";
import { dashboardPrimaryButtonClass } from "@/components/dashboard/dashboard-theme";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { useCurrency } from "@/contexts/currency-context";
import {
  lookupInventoryByBarcode,
  receiveStock,
  searchInventoryForReceive,
  type ScannedInventoryItem,
} from "@/lib/actions/inventory";
import { normalizeScannedCode, unitAllowsDecimal } from "@/lib/inventory/receive-stock";
import { UNIT_LABELS } from "@/lib/constants/units";
import { cn } from "@/lib/utils";

const CameraBarcodeScanner = dynamic(
  () => import("@/components/inventory/camera-barcode-scanner").then((m) => m.CameraBarcodeScanner),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-black text-white/70">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    ),
  },
);

type Option = { id: string; name: string; code: string };

type Props = {
  branches: Option[];
  suppliers: Option[];
  categories: Option[];
  defaultBranchId: string;
};

type ReceiptLine = {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  category: string;
  currentStock: number;
  maxStock: number;
  previousCost: number;
  quantity: number;
  unitCost: number;
};

type ReceiveDraft = {
  branchId: string;
  supplierId: string;
  invoiceNumber: string;
  lines: ReceiptLine[];
  savedAt: number;
};

type ActiveCard =
  | { kind: "item"; item: ScannedInventoryItem; qty: string; cost: string }
  | { kind: "not_found"; code: string };

const DRAFT_PREFIX = "servgo:receive-draft:";
const NO_SUPPLIER = "__none__";

function draftKey(branchId: string) {
  return `${DRAFT_PREFIX}${branchId}`;
}

function readDraft(branchId: string): ReceiveDraft | null {
  if (typeof window === "undefined" || !branchId) return null;
  try {
    const raw = window.localStorage.getItem(draftKey(branchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReceiveDraft;
    if (!Array.isArray(parsed.lines) || parsed.lines.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function formatQty(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function unitLabel(unit: string) {
  return UNIT_LABELS[unit as keyof typeof UNIT_LABELS] ?? unit;
}

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isDesktop;
}

export function ReceiveStockContent({ branches, suppliers, categories, defaultBranchId }: Props) {
  const { formatCurrency } = useCurrency();
  const isDesktop = useIsDesktop();

  const [branchId, setBranchId] = useState(defaultBranchId);
  const [supplierId, setSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [card, setCard] = useState<ActiveCard | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [addItemSku, setAddItemSku] = useState("");
  const [pendingDraft, setPendingDraft] = useState<ReceiveDraft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [lastSummary, setLastSummary] = useState<string | null>(null);

  const manualInputRef = useRef<HTMLInputElement>(null);
  const lookupSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const [suggestions, setSuggestions] = useState<ScannedInventoryItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [suggestionsFor, setSuggestionsFor] = useState("");

  const branchName = branches.find((b) => b.id === branchId)?.name ?? "";

  // Draft: check for a saved draft whenever the branch changes.
  useEffect(() => {
    setDraftReady(false);
    const draft = readDraft(branchId);
    if (draft) {
      setPendingDraft(draft);
    } else {
      setPendingDraft(null);
      setDraftReady(true);
    }
  }, [branchId]);

  // Draft: persist the in-progress receipt.
  useEffect(() => {
    if (!draftReady || !branchId) return;
    try {
      if (lines.length === 0) {
        window.localStorage.removeItem(draftKey(branchId));
        return;
      }
      const draft: ReceiveDraft = { branchId, supplierId, invoiceNumber, lines, savedAt: Date.now() };
      window.localStorage.setItem(draftKey(branchId), JSON.stringify(draft));
    } catch {
      // storage full or unavailable — draft is best-effort
    }
  }, [draftReady, branchId, supplierId, invoiceNumber, lines]);

  useEffect(() => {
    if (lines.length === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [lines.length]);

  const resumeDraft = () => {
    if (!pendingDraft) return;
    setLines(pendingDraft.lines);
    setSupplierId(pendingDraft.supplierId || "");
    setInvoiceNumber(pendingDraft.invoiceNumber || "");
    setPendingDraft(null);
    setDraftReady(true);
    toast.success(`Draft restored — ${pendingDraft.lines.length} item${pendingDraft.lines.length === 1 ? "" : "s"}`);
  };

  const discardDraft = () => {
    try {
      window.localStorage.removeItem(draftKey(branchId));
    } catch {
      // ignore
    }
    setPendingDraft(null);
    setDraftReady(true);
  };

  const changeBranch = (nextId: string) => {
    if (!nextId || nextId === branchId) return;
    if (lines.length > 0) {
      const ok = window.confirm(
        `Switch branch? Your current list stays saved as a draft for ${branchName}.`,
      );
      if (!ok) return;
    }
    setDraftReady(false);
    setLines([]);
    setCard(null);
    setSupplierId("");
    setInvoiceNumber("");
    setBranchId(nextId);
  };

  const openItemCard = useCallback(
    (item: ScannedInventoryItem) => {
      const existing = lines.find((l) => l.itemId === item.id);
      setCard({
        kind: "item",
        item,
        qty: "",
        cost: String(existing?.unitCost ?? item.unitCost),
      });
    },
    [lines],
  );

  const handleCode = useCallback(
    async (raw: string) => {
      const code = normalizeScannedCode(raw);
      if (!code) return;
      if (!branchId) {
        toast.error("Select a branch first");
        return;
      }
      const seq = ++lookupSeqRef.current;
      setLookingUp(true);
      setLastSummary(null);
      try {
        const result = await lookupInventoryByBarcode(branchId, code);
        if (seq !== lookupSeqRef.current) return;
        if (!result.success) {
          toast.error(result.error);
          return;
        }
        if (!result.data) {
          setCard({ kind: "not_found", code });
          return;
        }
        openItemCard(result.data);
      } catch {
        if (seq === lookupSeqRef.current) toast.error("Couldn't look up that barcode");
      } finally {
        if (seq === lookupSeqRef.current) setLookingUp(false);
      }
    },
    [branchId, openItemCard],
  );

  useEffect(() => {
    const query = manualCode.trim();
    if (!branchId || query.length < 2) return;
    const seq = ++searchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const result = await searchInventoryForReceive(branchId, query);
        if (seq !== searchSeqRef.current) return;
        setSuggestions(result.success ? result.data : []);
        setSuggestionsFor(query);
      } catch {
        if (seq === searchSeqRef.current) setSuggestions([]);
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [branchId, manualCode]);

  const updateManualCode = (value: string) => {
    setManualCode(value);
    if (value.trim().length < 2) {
      searchSeqRef.current++;
      setSuggestions([]);
      setSearching(false);
    }
  };

  const pickSuggestion = (item: ScannedInventoryItem) => {
    searchSeqRef.current++;
    lookupSeqRef.current++;
    setManualCode("");
    setSuggestions([]);
    setSearching(false);
    setLookingUp(false);
    setLastSummary(null);
    openItemCard(item);
  };

  useBarcodeScanner({
    enabled: !cameraOpen && !addItemOpen && !saving,
    onScan: (value) => void handleCode(value),
  });

  const submitManual = (event: React.FormEvent) => {
    event.preventDefault();
    const code = manualCode;
    const exact = suggestions.find(
      (s) => s.sku.toLowerCase() === code.trim().toLowerCase(),
    );
    const onlyMatch =
      suggestionsFor === code.trim() && suggestions.length === 1 ? suggestions[0] : null;
    if (!exact && onlyMatch) {
      pickSuggestion(onlyMatch);
      return;
    }
    searchSeqRef.current++;
    setSuggestions([]);
    setSearching(false);
    setManualCode("");
    void handleCode(code);
  };

  const addCardToList = () => {
    if (!card || card.kind !== "item") return;
    const { item } = card;
    const qty = Number(card.qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Enter a quantity greater than 0");
      return;
    }
    if (!unitAllowsDecimal(item.unit) && !Number.isInteger(qty)) {
      toast.error(`${unitLabel(item.unit)} quantities must be whole numbers`);
      return;
    }
    const cost = card.cost.trim() === "" ? item.unitCost : Number(card.cost);
    if (!Number.isFinite(cost) || cost < 0) {
      toast.error("Unit cost cannot be negative");
      return;
    }

    setLines((prev) => {
      const idx = prev.findIndex((l) => l.itemId === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.round((next[idx].quantity + qty) * 1000) / 1000,
          unitCost: cost,
          currentStock: item.currentStock,
        };
        // Move updated line to the top so it's visible.
        const [updated] = next.splice(idx, 1);
        return [updated, ...next];
      }
      return [
        {
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          unit: item.unit,
          category: item.category,
          currentStock: item.currentStock,
          maxStock: item.maxStock,
          previousCost: item.unitCost,
          quantity: qty,
          unitCost: cost,
        },
        ...prev,
      ];
    });
    toast.success(`${formatQty(qty)} × ${item.name} added`, { duration: 1500 });
    setCard(null);
    if (!cameraOpen) {
      window.setTimeout(() => manualInputRef.current?.focus(), 50);
    }
  };

  const updateLine = (itemId: string, patch: Partial<Pick<ReceiptLine, "quantity" | "unitCost">>) => {
    setLines((prev) => prev.map((l) => (l.itemId === itemId ? { ...l, ...patch } : l)));
  };

  const removeLine = (itemId: string) => {
    setLines((prev) => prev.filter((l) => l.itemId !== itemId));
  };

  const totals = useMemo(() => {
    let units = 0;
    let cost = 0;
    for (const l of lines) {
      units += l.quantity;
      cost += l.quantity * l.unitCost;
    }
    return { units: Math.round(units * 1000) / 1000, cost: Math.round(cost * 100) / 100 };
  }, [lines]);

  const invalidLines = lines.filter(
    (l) => !(l.quantity > 0) || (!unitAllowsDecimal(l.unit) && !Number.isInteger(l.quantity)),
  );

  const saveReceipt = async () => {
    if (lines.length === 0 || saving) return;
    if (invalidLines.length > 0) {
      toast.error("Fix the highlighted quantities before saving");
      return;
    }
    setSaving(true);
    try {
      const result = await receiveStock({
        branchId,
        supplierId: supplierId || null,
        invoiceNumber: invoiceNumber || null,
        lines: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitCost: l.unitCost })),
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      const summary = `${result.data.lines} item${result.data.lines === 1 ? "" : "s"} · ${formatQty(
        result.data.totalUnits,
      )} units received · ${formatCurrency(result.data.totalCost)}`;
      toast.success("Stock received", { description: summary });
      setLastSummary(summary);
      setLines([]);
      setInvoiceNumber("");
      setCard(null);
      setCameraOpen(false);
      try {
        window.localStorage.removeItem(draftKey(branchId));
      } catch {
        // ignore
      }
    } catch {
      toast.error("Failed to save receipt");
    } finally {
      setSaving(false);
    }
  };

  const openCreateItem = (code: string) => {
    setAddItemSku(code);
    setCameraOpen(false);
    setCard(null);
    setAddItemOpen(true);
  };

  const existingForCard =
    card?.kind === "item" ? lines.find((l) => l.itemId === card.item.id) : undefined;

  const cardNode = card ? (
    card.kind === "item" ? (
      <ItemCard
        item={card.item}
        qty={card.qty}
        cost={card.cost}
        alreadyOnList={existingForCard?.quantity}
        formatCurrency={formatCurrency}
        onQtyChange={(qty) => setCard((c) => (c && c.kind === "item" ? { ...c, qty } : c))}
        onCostChange={(cost) => setCard((c) => (c && c.kind === "item" ? { ...c, cost } : c))}
        onAdd={addCardToList}
        onCancel={() => setCard(null)}
      />
    ) : (
      <NotFoundCard
        code={card.code}
        onCreate={() => openCreateItem(card.code)}
        onDismiss={() => setCard(null)}
      />
    )
  ) : null;

  const mobileOverlayOpen = cameraOpen && !isDesktop;

  return (
    <div className="space-y-4 pb-28 md:pb-24">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Link
            href="/dashboard/inventory"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            Inventory
          </Link>
          <h1 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Receive stock</h1>
          <p className="text-sm text-muted-foreground">
            Scan incoming products, enter quantities, then save the delivery.
          </p>
        </div>
      </div>

      {/* Delivery details */}
      <div className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <Label>Branch</Label>
          <Combobox
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
            value={branchId}
            onValueChange={changeBranch}
            placeholder="Select branch..."
            searchPlaceholder="Search branches..."
            emptyText="No branches found."
          />
        </div>
        <div className="grid gap-1.5">
          <Label>
            Supplier <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Combobox
            options={[
              { value: NO_SUPPLIER, label: "No supplier / walk-in" },
              ...suppliers.map((s) => ({ value: s.id, label: s.name })),
            ]}
            value={supplierId || NO_SUPPLIER}
            onValueChange={(value) => setSupplierId(value === NO_SUPPLIER ? "" : value)}
            placeholder="No supplier / walk-in"
            searchPlaceholder="Search suppliers..."
            emptyText="No suppliers found."
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invoice">
            Invoice / waybill no. <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="invoice"
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
            placeholder="e.g. INV-2041"
          />
        </div>
      </div>

      {pendingDraft ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-[#0066FF]/25 bg-[#0066FF]/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <History className="mt-0.5 h-5 w-5 shrink-0 text-[#0066FF]" />
            <div>
              <p className="text-sm font-semibold">Unsaved receipt found</p>
              <p className="text-sm text-muted-foreground">
                {pendingDraft.lines.length} item{pendingDraft.lines.length === 1 ? "" : "s"} from{" "}
                {new Date(pendingDraft.savedAt).toLocaleString()}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="rounded-xl" onClick={discardDraft}>
              Discard
            </Button>
            <Button className={dashboardPrimaryButtonClass} onClick={resumeDraft}>
              Resume draft
            </Button>
          </div>
        </div>
      ) : null}

      {lastSummary ? (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-100">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>
            <span className="font-semibold">Saved.</span> {lastSummary}
          </span>
        </div>
      ) : null}

      <div
        className={cn(
          "grid gap-4",
          cameraOpen && isDesktop && "md:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]",
        )}
      >
        <div className="min-w-0 space-y-4">
          {/* Scan bar */}
          <div className="rounded-2xl border bg-card p-4">
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="button"
                onClick={() => setCameraOpen((v) => !v)}
                disabled={!branchId || Boolean(pendingDraft)}
                className={cn(dashboardPrimaryButtonClass, "h-12 gap-2 px-5 text-base sm:h-11")}
              >
                <Camera className="h-5 w-5" />
                {cameraOpen && isDesktop ? "Hide camera" : "Scan with camera"}
              </Button>
              <form onSubmit={submitManual} className="flex flex-1 gap-2">
                <div className="relative flex-1">
                  <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={manualInputRef}
                    value={manualCode}
                    onChange={(e) => updateManualCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && manualCode) {
                        e.preventDefault();
                        updateManualCode("");
                      }
                    }}
                    placeholder="Scan barcode, or search by name / SKU"
                    className="h-12 pl-9 pr-9 sm:h-11"
                    inputMode="text"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={!branchId || Boolean(pendingDraft)}
                    role="combobox"
                    aria-expanded={suggestions.length > 0}
                    aria-controls="receive-search-results"
                  />
                  {searching ? (
                    <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                  ) : null}
                  {manualCode.trim().length >= 2 && (suggestions.length > 0 || !searching) ? (
                    <div
                      id="receive-search-results"
                      role="listbox"
                      className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
                    >
                      {suggestions.length === 0 ? (
                        <p className="px-3 py-2.5 text-sm text-muted-foreground">
                          No items match. Press Enter to look up as a barcode.
                        </p>
                      ) : (
                        suggestions.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            role="option"
                            aria-selected={false}
                            onClick={() => pickSuggestion(s)}
                            className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-muted focus:bg-muted focus:outline-none"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{s.name}</span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {s.sku} · {s.category}
                              </span>
                            </span>
                            <span className="shrink-0 text-right text-xs text-muted-foreground">
                              {s.currentStock} {unitLabel(s.unit)}
                              <span className="block">in stock</span>
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  ) : null}
                </div>
                <Button
                  type="submit"
                  variant="outline"
                  className="h-12 rounded-xl sm:h-11"
                  disabled={!manualCode.trim() || lookingUp}
                  aria-label="Look up barcode"
                >
                  {lookingUp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              </form>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Type a product name to search, or scan — USB and Bluetooth barcode scanners work here too.
            </p>
          </div>

          {/* Card (desktop or camera closed) */}
          {!mobileOverlayOpen && cardNode ? <div>{cardNode}</div> : null}

          {/* Receipt list */}
          <div className="rounded-2xl border bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <p className="font-semibold">
                Receipt
                {lines.length > 0 ? (
                  <span className="ml-2 rounded-full bg-[#0066FF]/10 px-2 py-0.5 text-xs font-semibold text-[#0052CC]">
                    {lines.length}
                  </span>
                ) : null}
              </p>
              {lines.length > 0 ? (
                <button
                  type="button"
                  className="text-xs font-medium text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    if (window.confirm("Clear all items from this receipt?")) setLines([]);
                  }}
                >
                  Clear all
                </button>
              ) : null}
            </div>

            {lines.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <PackagePlus className="h-10 w-10 text-muted-foreground/50" />
                <p className="font-medium">No items yet</p>
                <p className="max-w-xs text-sm text-muted-foreground">
                  Scan a product barcode to see its stock and add the quantity received.
                </p>
              </div>
            ) : (
              <ul className="divide-y">
                {lines.map((line) => (
                  <ReceiptLineRow
                    key={`${line.itemId}:${line.quantity}:${line.unitCost}`}
                    line={line}
                    invalid={invalidLines.includes(line)}
                    formatCurrency={formatCurrency}
                    onChange={(patch) => updateLine(line.itemId, patch)}
                    onRemove={() => removeLine(line.itemId)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Desktop camera panel */}
        {cameraOpen && isDesktop ? (
          <div className="md:sticky md:top-4 md:self-start">
            <CameraBarcodeScanner
              className="aspect-[3/4] w-full rounded-2xl shadow-lg"
              paused={Boolean(card) || lookingUp}
              onDetected={(code) => void handleCode(code)}
              onClose={() => setCameraOpen(false)}
            />
          </div>
        ) : null}
      </div>

      {/* Sticky save bar */}
      {lines.length > 0 && !mobileOverlayOpen ? (
        <div className="fixed inset-x-0 bottom-16 z-40 px-4 md:bottom-4 md:left-auto md:right-6 md:w-[min(560px,calc(100%-3rem))] md:px-0">
          <div className="flex items-center justify-between gap-3 rounded-2xl border bg-background/95 p-3 shadow-xl backdrop-blur">
            <div className="min-w-0 text-sm">
              <p className="font-semibold">
                {lines.length} item{lines.length === 1 ? "" : "s"} · {formatQty(totals.units)} units
              </p>
              <p className="text-muted-foreground">{formatCurrency(totals.cost)}</p>
            </div>
            <Button
              className={cn(dashboardPrimaryButtonClass, "h-11 px-5")}
              onClick={() => void saveReceipt()}
              disabled={saving || invalidLines.length > 0}
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save receipt
            </Button>
          </div>
        </div>
      ) : null}

      {/* Mobile full-screen camera overlay */}
      {mobileOverlayOpen ? (
        <div className="fixed inset-0 z-[60] flex flex-col bg-black">
          <CameraBarcodeScanner
            className="flex-1"
            paused={Boolean(card) || lookingUp}
            onDetected={(code) => void handleCode(code)}
            onClose={() => setCameraOpen(false)}
          />
          {lookingUp && !card ? (
            <div className="pointer-events-none absolute inset-x-0 top-20 flex justify-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 text-sm text-white">
                <Loader2 className="h-4 w-4 animate-spin" /> Looking up…
              </span>
            </div>
          ) : null}
          {cardNode ? (
            <div className="absolute inset-x-0 bottom-0 max-h-[75vh] overflow-y-auto rounded-t-3xl bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl animate-in slide-in-from-bottom duration-200">
              {cardNode}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 bg-black px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-white">
              <p className="text-sm text-white/80">
                {lines.length > 0
                  ? `${lines.length} item${lines.length === 1 ? "" : "s"} on receipt`
                  : "Nothing scanned yet"}
              </p>
              <Button
                className="h-11 rounded-xl bg-white px-5 font-semibold text-[#001F5C] hover:bg-white/90"
                onClick={() => setCameraOpen(false)}
              >
                Done
              </Button>
            </div>
          )}
        </div>
      ) : null}

      <AddInventoryItemForm
        open={addItemOpen}
        onOpenChange={setAddItemOpen}
        branches={branches}
        categories={categories}
        initialSku={addItemSku}
        initialBranchId={branchId}
        hideInitialStock
        onCreated={(created) => {
          if (created.branchId === branchId) void handleCode(created.sku);
        }}
      />
    </div>
  );
}

type ItemCardProps = {
  item: ScannedInventoryItem;
  qty: string;
  cost: string;
  alreadyOnList?: number;
  formatCurrency: (value: number) => string;
  onQtyChange: (value: string) => void;
  onCostChange: (value: string) => void;
  onAdd: () => void;
  onCancel: () => void;
};

function ItemCard({
  item,
  qty,
  cost,
  alreadyOnList,
  formatCurrency,
  onQtyChange,
  onCostChange,
  onAdd,
  onCancel,
}: ItemCardProps) {
  const qtyRef = useRef<HTMLInputElement>(null);
  const allowsDecimal = unitAllowsDecimal(item.unit);
  const qtyNumber = Number(qty);
  const incoming = Number.isFinite(qtyNumber) && qtyNumber > 0 ? qtyNumber : 0;
  const projected = item.currentStock + (alreadyOnList ?? 0) + incoming;
  const overMax = item.maxStock > 0 && projected > item.maxStock;
  const low = item.currentStock <= item.reorderPoint;

  useEffect(() => {
    const t = window.setTimeout(() => qtyRef.current?.focus(), 80);
    return () => window.clearTimeout(t);
  }, [item.id]);

  const step = (delta: number) => {
    const next = Math.max(0, (Number.isFinite(qtyNumber) ? qtyNumber : 0) + delta);
    onQtyChange(formatQty(next));
  };

  return (
    <div className="rounded-2xl border border-[#0066FF]/20 bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{item.name}</p>
          <p className="text-xs text-muted-foreground">
            {item.sku} · {item.category} · {unitLabel(item.unit)}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
          aria-label="Cancel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!item.isActive ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          This item is marked inactive.
        </p>
      ) : null}

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Stat
          label="In stock"
          value={`${formatQty(item.currentStock)}`}
          tone={item.currentStock <= item.minStock ? "danger" : low ? "warn" : "default"}
        />
        <Stat label="Reorder at" value={formatQty(item.reorderPoint)} />
        <Stat label="Min / Max" value={`${formatQty(item.minStock)} / ${formatQty(item.maxStock)}`} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Last cost {formatCurrency(item.unitCost)}
        {item.lastRestockDate
          ? ` · Last restock ${new Date(item.lastRestockDate).toLocaleDateString()}`
          : " · Never restocked"}
      </p>

      {alreadyOnList ? (
        <p className="mt-2 rounded-lg bg-[#0066FF]/8 px-3 py-2 text-xs font-medium text-[#0052CC]">
          Already on this receipt: {formatQty(alreadyOnList)}. Quantity entered here is added to it.
        </p>
      ) : null}

      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          onAdd();
        }}
      >
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="receive-qty">Quantity received</Label>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-12 w-12 shrink-0 rounded-xl"
                onClick={() => step(-1)}
                aria-label="Decrease"
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Input
                id="receive-qty"
                ref={qtyRef}
                value={qty}
                onChange={(e) => onQtyChange(e.target.value)}
                inputMode={allowsDecimal ? "decimal" : "numeric"}
                type="number"
                min={0}
                step={allowsDecimal ? "0.001" : "1"}
                placeholder="0"
                className="h-12 text-center text-lg font-semibold"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-12 w-12 shrink-0 rounded-xl"
                onClick={() => step(1)}
                aria-label="Increase"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="receive-cost">Unit cost</Label>
            <Input
              id="receive-cost"
              value={cost}
              onChange={(e) => onCostChange(e.target.value)}
              inputMode="decimal"
              type="number"
              min={0}
              step="0.01"
              className="h-12"
            />
          </div>
        </div>

        {incoming > 0 ? (
          <p
            className={cn(
              "flex items-center gap-1.5 text-sm",
              overMax ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
            )}
          >
            {overMax ? <AlertTriangle className="h-4 w-4" /> : null}
            New stock will be <span className="font-semibold text-foreground">{formatQty(projected)}</span>
            {overMax ? ` (above max ${formatQty(item.maxStock)})` : ""}
          </p>
        ) : null}

        <Button type="submit" className={cn(dashboardPrimaryButtonClass, "h-12 w-full text-base")}>
          Add to receipt
        </Button>
      </form>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "warn" | "danger";
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-2 py-2",
        tone === "danger" && "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/40",
        tone === "warn" && "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/40",
      )}
    >
      <p className="text-base font-bold tabular-nums">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
    </div>
  );
}

function NotFoundCard({
  code,
  onCreate,
  onDismiss,
}: {
  code: string;
  onCreate: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">No item with this barcode</p>
          <p className="mt-0.5 break-all font-mono text-sm text-muted-foreground">{code}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Create it now, or check that the SKU on the item matches the barcode.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button className={cn(dashboardPrimaryButtonClass, "h-11 flex-1")} onClick={onCreate}>
          <PackagePlus className="mr-2 h-4 w-4" />
          Create item with this barcode
        </Button>
        <Button variant="outline" className="h-11 rounded-xl" onClick={onDismiss}>
          Scan again
        </Button>
      </div>
    </div>
  );
}

function ReceiptLineRow({
  line,
  invalid,
  formatCurrency,
  onChange,
  onRemove,
}: {
  line: ReceiptLine;
  invalid: boolean;
  formatCurrency: (value: number) => string;
  onChange: (patch: Partial<Pick<ReceiptLine, "quantity" | "unitCost">>) => void;
  onRemove: () => void;
}) {
  const allowsDecimal = unitAllowsDecimal(line.unit);
  // Parent keys this row by quantity + cost, so these reset when the line changes elsewhere.
  const [qtyText, setQtyText] = useState(formatQty(line.quantity));
  const [costText, setCostText] = useState(String(line.unitCost));

  const projected = line.currentStock + line.quantity;
  const overMax = line.maxStock > 0 && projected > line.maxStock;

  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{line.name}</p>
        <p className="text-xs text-muted-foreground">
          {line.sku} · {formatQty(line.currentStock)} → {" "}
          <span className={cn("font-semibold", overMax ? "text-amber-600" : "text-foreground")}>
            {formatQty(projected)}
          </span>{" "}
          {unitLabel(line.unit)}
          {overMax ? " · above max" : ""}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <div className="grid gap-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Qty</span>
          <Input
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            onBlur={() => {
              const n = Number(qtyText);
              if (Number.isFinite(n) && n > 0) onChange({ quantity: Math.round(n * 1000) / 1000 });
              else setQtyText(formatQty(line.quantity));
            }}
            inputMode={allowsDecimal ? "decimal" : "numeric"}
            type="number"
            min={0}
            step={allowsDecimal ? "0.001" : "1"}
            className={cn("h-10 w-24 text-center", invalid && "border-destructive")}
            aria-label={`Quantity for ${line.name}`}
          />
        </div>
        <div className="grid gap-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Unit cost
          </span>
          <Input
            value={costText}
            onChange={(e) => setCostText(e.target.value)}
            onBlur={() => {
              const n = Number(costText);
              if (Number.isFinite(n) && n >= 0) onChange({ unitCost: n });
              else setCostText(String(line.unitCost));
            }}
            inputMode="decimal"
            type="number"
            min={0}
            step="0.01"
            className="h-10 w-24"
            aria-label={`Unit cost for ${line.name}`}
          />
        </div>
        <div className="hidden w-24 text-right text-sm font-semibold tabular-nums sm:block">
          {formatCurrency(line.quantity * line.unitCost)}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="mt-4 h-10 w-10 shrink-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remove ${line.name}`}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}
