export type PlatformFeeModeValue = "PERCENT" | "FLAT";
export type PlatformFeeBaseValue = "AFTER_TAX" | "BEFORE_TAX";

export type PlatformFeeRules = {
  mode: PlatformFeeModeValue;
  base: PlatformFeeBaseValue;
  percent: number;
  flatAmount: number;
};

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Fee for one paid order, or null when no fee applies. */
export function computePlatformFee(
  rules: PlatformFeeRules,
  amounts: { subtotal: number; total: number },
): { basis: number; fee: number } | null {
  const basis = roundMoney(rules.base === "BEFORE_TAX" ? amounts.subtotal : amounts.total);

  let fee: number;
  if (rules.mode === "FLAT") {
    if (!(rules.flatAmount > 0)) return null;
    fee = roundMoney(rules.flatAmount);
  } else {
    if (!(rules.percent > 0) || !(basis > 0)) return null;
    fee = roundMoney((basis * rules.percent) / 100);
  }

  return fee > 0 ? { basis, fee } : null;
}
