import type { Prisma } from "@/lib/generated/prisma";

export type BillingPeriod = { start: Date; end: Date };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Inclusive UTC range from two YYYY-MM-DD strings, or null when invalid. */
export function parseBillingPeriod(start: string, end: string): BillingPeriod | null {
  if (!DATE_PATTERN.test(start) || !DATE_PATTERN.test(end)) return null;
  const from = new Date(`${start}T00:00:00.000Z`);
  const to = new Date(`${end}T23:59:59.999Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return null;
  return { start: from, end: to };
}

function inPeriod(period?: BillingPeriod): Prisma.PlatformFeeEntryWhereInput {
  return period ? { createdAt: { gte: period.start, lte: period.end } } : {};
}

/** OPEN entries whose order is still paid and not cancelled. */
export function billableWhere(
  organizationId: string,
  period?: BillingPeriod,
): Prisma.PlatformFeeEntryWhereInput {
  return {
    organizationId,
    status: "OPEN",
    order: { paymentStatus: "PAID", status: { not: "CANCELLED" } },
    ...inPeriod(period),
  };
}

/** OPEN entries whose order was refunded or cancelled after the fee accrued. */
export function excludedWhere(
  organizationId: string,
  period: BillingPeriod,
): Prisma.PlatformFeeEntryWhereInput {
  return {
    organizationId,
    status: "OPEN",
    OR: [{ order: { paymentStatus: { not: "PAID" } } }, { order: { status: "CANCELLED" } }],
    ...inPeriod(period),
  };
}
