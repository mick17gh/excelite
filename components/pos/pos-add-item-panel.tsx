"use client";

import { Loader2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type ClientMenuOptionGroup,
  applyDefaultSelections,
  buildLinePreview,
  formatOptionGroupRangeHint,
} from "@/lib/menu-option-client";
import { POS_MAX_LINE_QTY, POS_QUICK_QUANTITIES, parsePosQuantity, stepPosQuantity } from "@/lib/pos/quantity";
import { cn } from "@/lib/utils";

export type PosAddItemSheet = {
  item: { id: string; name: string; price: number; optionGroups?: ClientMenuOptionGroup[] };
  /** Picked option ids per group id. */
  selections: Record<string, string[]>;
  /** Text so the field can be cleared while typing. */
  quantity: string;
};

export function flattenSelections(groups: ClientMenuOptionGroup[] | undefined, rec: Record<string, string[]>) {
  return (groups ?? []).flatMap((g) => rec[g.id] || []);
}

export function selectionsFromIds(groups: ClientMenuOptionGroup[] | undefined, ids: string[]) {
  const set = new Set(ids);
  const rec: Record<string, string[]> = {};
  for (const g of groups ?? []) {
    const picked = g.options.filter((o) => set.has(o.id)).map((o) => o.id);
    rec[g.id] = picked.slice(0, Math.max(1, g.maxSelections));
  }
  return rec;
}

export function toggleSelection(
  rec: Record<string, string[]>,
  group: ClientMenuOptionGroup,
  optionId: string,
): Record<string, string[]> {
  const cur = rec[group.id] || [];
  if (group.maxSelections <= 1) {
    return { ...rec, [group.id]: cur[0] === optionId ? [] : [optionId] };
  }
  const set = new Set(cur);
  if (set.has(optionId)) set.delete(optionId);
  else if (set.size < group.maxSelections) set.add(optionId);
  return { ...rec, [group.id]: [...set] };
}

type Props = {
  sheet: PosAddItemSheet;
  onChange: (sheet: PosAddItemSheet) => void;
  onAdd: () => void;
  onCancel: () => void;
  formatCurrency: (value: number) => string;
  busy?: boolean;
  /** Bigger touch targets for the phone camera sheet. */
  touch?: boolean;
};

export function PosAddItemPanel({ sheet, onChange, onAdd, onCancel, formatCurrency, busy, touch }: Props) {
  const groups = sheet.item.optionGroups ?? [];
  const preview = buildLinePreview(
    sheet.item.price,
    groups,
    applyDefaultSelections(groups, flattenSelections(groups, sheet.selections)),
  );
  const qty = parsePosQuantity(sheet.quantity);
  const setQuantity = (quantity: string) => onChange({ ...sheet, quantity });

  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const picked = sheet.selections[g.id] || [];
        return (
          <div key={g.id} className="space-y-2">
            <p className="text-sm font-medium">
              {g.name}
              <span className="font-normal text-muted-foreground"> ({formatOptionGroupRangeHint(g)})</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {g.options.map((o) => {
                const active = picked.includes(o.id);
                const delta =
                  o.priceDelta !== 0 ? ` (${o.priceDelta > 0 ? "+" : ""}${formatCurrency(o.priceDelta)})` : "";
                return (
                  <Button
                    key={o.id}
                    type="button"
                    variant={active ? "default" : "outline"}
                    size="sm"
                    className={cn(
                      "h-auto whitespace-normal rounded-lg text-left",
                      touch ? "min-h-11 px-4 text-sm" : "min-h-9",
                      active && "border-transparent bg-[#0066FF] text-white hover:bg-[#0052CC]",
                    )}
                    onClick={() => onChange({ ...sheet, selections: toggleSelection(sheet.selections, g, o.id) })}
                  >
                    {o.name}
                    {delta}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="space-y-2">
        <p className="text-sm font-medium">Quantity</p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={cn("shrink-0 rounded-full", touch ? "h-11 w-11" : "h-9 w-9")}
            onClick={() => setQuantity(stepPosQuantity(sheet.quantity, -1))}
            disabled={qty !== null && qty <= 1}
            aria-label="Decrease quantity"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <Input
            value={sheet.quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/\D/g, "").slice(0, 3))}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onAdd();
              }
            }}
            inputMode="numeric"
            aria-label="Quantity"
            className={cn("w-20 text-center text-base font-semibold", touch ? "h-11" : "h-9")}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={cn("shrink-0 rounded-full", touch ? "h-11 w-11" : "h-9 w-9")}
            onClick={() => setQuantity(stepPosQuantity(sheet.quantity, 1))}
            disabled={qty !== null && qty >= POS_MAX_LINE_QTY}
            aria-label="Increase quantity"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {POS_QUICK_QUANTITIES.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setQuantity(String(n))}
              className={cn(
                "rounded-full border px-3 text-xs font-semibold transition-colors",
                touch ? "h-9" : "h-7",
                qty === n
                  ? "border-[#0066FF] bg-[#0066FF]/10 text-[#0052CC]"
                  : "border-border text-muted-foreground hover:border-[#0066FF]/40",
              )}
            >
              ×{n}
            </button>
          ))}
        </div>
        {qty === null ? (
          <p className="text-xs text-destructive">Enter a quantity from 1 to {POS_MAX_LINE_QTY}</p>
        ) : null}
      </div>

      <div className="flex items-center justify-between border-t pt-3 text-sm">
        <span className="text-muted-foreground">
          {qty ?? 0} × {formatCurrency(preview.unitPrice)}
        </span>
        <span className="text-base font-bold text-[#001F5C]">
          {formatCurrency(Math.round(preview.unitPrice * (qty ?? 0) * 100) / 100)}
        </span>
      </div>

      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className={cn("flex-1 rounded-xl", touch && "h-12")}
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </Button>
        <Button
          type="button"
          className={cn("flex-[2] rounded-xl bg-[#0066FF] text-white hover:bg-[#0052CC]", touch && "h-12 text-base")}
          onClick={onAdd}
          disabled={busy || qty === null}
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Add {qty && qty > 1 ? `${qty} ` : ""}to order
        </Button>
      </div>
    </div>
  );
}
