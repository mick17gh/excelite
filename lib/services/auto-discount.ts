import { roundMoney } from "@/lib/services/tax-calculation";

export type DiscountMode = "PERCENT" | "AMOUNT";

type NumericLike = number | string | { toString(): string } | null | undefined;

export interface DiscountRule {
  enabled?: boolean | null;
  mode?: string | null;
  value?: NumericLike;
}

/** Branch fields used by the automatic and storefront discounts (client or Prisma shape). */
export interface BranchDiscountSettings {
  autoDiscountEnabled?: boolean | null;
  autoDiscountMode?: string | null;
  autoDiscountValue?: NumericLike;
  autoDiscountName?: string | null;
  storefrontDiscountEnabled?: boolean | null;
  storefrontDiscountMode?: string | null;
  storefrontDiscountValue?: NumericLike;
  storefrontDiscountName?: string | null;
}

export const DEFAULT_AUTO_DISCOUNT_NAME = "Discount";
export const DEFAULT_STOREFRONT_DISCOUNT_NAME = "Online discount";

export function resolveDiscountAmount(rule: DiscountRule | null | undefined, lineTotal: number): number {
  if (!rule?.enabled) return 0;
  const value = Number(rule.value ?? 0);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const line = roundMoney(Math.max(0, Number(lineTotal) || 0));
  if (line <= 0) return 0;
  if ((rule.mode || "PERCENT").toUpperCase() === "AMOUNT") {
    return roundMoney(Math.min(value, line));
  }
  const percent = Math.min(100, value);
  return roundMoney(Math.min(line, line * (percent / 100)));
}

export function resolveAutoDiscountAmount(
  branch: BranchDiscountSettings | null | undefined,
  lineTotal: number
): number {
  return resolveDiscountAmount(
    {
      enabled: branch?.autoDiscountEnabled,
      mode: branch?.autoDiscountMode,
      value: branch?.autoDiscountValue,
    },
    lineTotal
  );
}

export function resolveStorefrontDiscountAmount(
  branch: BranchDiscountSettings | null | undefined,
  lineTotal: number
): number {
  return resolveDiscountAmount(
    {
      enabled: branch?.storefrontDiscountEnabled,
      mode: branch?.storefrontDiscountMode,
      value: branch?.storefrontDiscountValue,
    },
    lineTotal
  );
}

export function autoDiscountLabel(branch: BranchDiscountSettings | null | undefined): string {
  return branch?.autoDiscountName?.trim() || DEFAULT_AUTO_DISCOUNT_NAME;
}

export function storefrontDiscountLabel(branch: BranchDiscountSettings | null | undefined): string {
  return branch?.storefrontDiscountName?.trim() || DEFAULT_STOREFRONT_DISCOUNT_NAME;
}

/** ONLINE orders use the storefront discount; every other source uses the automatic discount. */
export function resolveChannelDiscountAmount(
  branch: BranchDiscountSettings | null | undefined,
  lineTotal: number,
  source?: string | null
): { amount: number; label: string | null } {
  if (source === "ONLINE") {
    const amount = resolveStorefrontDiscountAmount(branch, lineTotal);
    return { amount, label: amount > 0 ? storefrontDiscountLabel(branch) : null };
  }
  const amount = resolveAutoDiscountAmount(branch, lineTotal);
  return { amount, label: amount > 0 ? autoDiscountLabel(branch) : null };
}

export interface ComputeOrderDiscountInput {
  branch: BranchDiscountSettings | null | undefined;
  lineTotal: number;
  source?: string | null;
  manualDiscount?: number | null;
  manualReason?: string | null;
}

export interface ComputeOrderDiscountResult {
  autoAmount: number;
  autoLabel: string | null;
  manualAmount: number;
  manualReason: string | null;
  /** Total discount taken off the line subtotal (never more than the subtotal). */
  total: number;
}

export function computeOrderDiscount(input: ComputeOrderDiscountInput): ComputeOrderDiscountResult {
  const line = roundMoney(Math.max(0, Number(input.lineTotal) || 0));
  const { amount: autoAmount, label: autoLabel } = resolveChannelDiscountAmount(
    input.branch,
    line,
    input.source
  );
  const requestedManual = Number(input.manualDiscount ?? 0);
  const manualAmount =
    Number.isFinite(requestedManual) && requestedManual > 0
      ? roundMoney(Math.min(requestedManual, Math.max(0, line - autoAmount)))
      : 0;
  const manualReason = manualAmount > 0 ? input.manualReason?.trim() || "Manual discount" : null;
  return {
    autoAmount,
    autoLabel,
    manualAmount,
    manualReason,
    total: roundMoney(autoAmount + manualAmount),
  };
}

export type DiscountValidation = { ok: true; value: number } | { ok: false; error: string };

export function validateDiscountValue(mode: string, value: number): DiscountValidation {
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) {
    return { ok: false, error: "Discount value must be zero or more" };
  }
  if (mode === "PERCENT" && v > 100) {
    return { ok: false, error: "Discount percent must be between 0 and 100" };
  }
  return { ok: true, value: roundMoney(v) };
}

export function normalizeDiscountMode(mode: string | null | undefined): DiscountMode {
  return (mode || "").toUpperCase() === "AMOUNT" ? "AMOUNT" : "PERCENT";
}
