/** Largest quantity a single POS line accepts, to catch typos like 2000 for 20. */
export const POS_MAX_LINE_QTY = 999;

/** Quick-pick quantities in the add-item sheet. */
export const POS_QUICK_QUANTITIES = [1, 2, 5, 10, 20] as const;

/** Whole number from 1 to POS_MAX_LINE_QTY, or null. */
export function parsePosQuantity(value: string | number): number | null {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= POS_MAX_LINE_QTY ? n : null;
}

/** Step a quantity text field up or down, staying within 1..max. */
export function stepPosQuantity(value: string, delta: number): string {
  const current = parsePosQuantity(value) ?? (delta > 0 ? 0 : 1);
  return String(Math.min(POS_MAX_LINE_QTY, Math.max(1, current + delta)));
}
