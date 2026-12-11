/** Build Paystack return URL from the current browser/deployment origin (+ "/s/{slug}" store base, if any). */
export function buildPaystackCallbackUrl(origin: string, orderNumber: string, storeBase = ""): string {
  const base = origin.replace(/\/$/, "");
  const prefix = storeBase === "/" ? "" : storeBase.replace(/\/$/, "");
  return `${base}${prefix}/order/${encodeURIComponent(orderNumber)}?paystack=1`;
}
