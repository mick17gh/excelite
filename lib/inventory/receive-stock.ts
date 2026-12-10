export type ReceiveStockLineInput = {
  itemId: string;
  quantity: number;
  unitCost?: number | null;
};

export type MergedReceiveLine = {
  itemId: string;
  quantity: number;
  unitCost: number | null;
};

const MAX_RECEIVE_LINES = 500;
const QTY_DECIMALS = 3;

/** Trim scanner/typed input. Codes stay strings so leading zeros survive. */
export function normalizeScannedCode(raw: string): string {
  return raw.replace(/[\r\n\t]/g, "").trim();
}

function roundQty(value: number): number {
  const factor = 10 ** QTY_DECIMALS;
  return Math.round(value * factor) / factor;
}

/**
 * Validate and merge receipt lines (same item scanned twice becomes one line).
 * The last provided unit cost for an item wins.
 */
export function mergeReceiveLines(
  lines: ReceiveStockLineInput[],
): { ok: true; lines: MergedReceiveLine[] } | { ok: false; error: string } {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { ok: false, error: "Add at least one item to receive" };
  }
  if (lines.length > MAX_RECEIVE_LINES) {
    return { ok: false, error: `A receipt can have at most ${MAX_RECEIVE_LINES} lines` };
  }

  const merged = new Map<string, MergedReceiveLine>();
  for (const line of lines) {
    if (!line?.itemId || typeof line.itemId !== "string") {
      return { ok: false, error: "Invalid item on receipt" };
    }
    const qty = Number(line.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      return { ok: false, error: "Each quantity must be greater than 0" };
    }
    let cost: number | null = null;
    if (line.unitCost !== undefined && line.unitCost !== null) {
      cost = Number(line.unitCost);
      if (!Number.isFinite(cost) || cost < 0) {
        return { ok: false, error: "Unit cost cannot be negative" };
      }
    }

    const existing = merged.get(line.itemId);
    if (existing) {
      existing.quantity = roundQty(existing.quantity + qty);
      if (cost !== null) existing.unitCost = cost;
    } else {
      merged.set(line.itemId, { itemId: line.itemId, quantity: roundQty(qty), unitCost: cost });
    }
  }

  return { ok: true, lines: [...merged.values()] };
}

const DECIMAL_UNITS = new Set(["KG", "GRAM", "MG", "TON", "LITER", "ML", "CL", "GALLON"]);

/** Units measured by weight/volume accept fractional quantities; count units do not. */
export function unitAllowsDecimal(unit: string): boolean {
  return DECIMAL_UNITS.has(unit.toUpperCase());
}
