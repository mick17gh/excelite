import { baseDb } from "@/lib/db-base";
import {
  billableWhere,
  excludedWhere,
  type BillingPeriod,
} from "@/lib/platform-fees/billable";
import { roundMoney } from "@/lib/platform-fees/calculate";

export type SettlePeriodInput = {
  period: BillingPeriod;
  paymentReference?: string | null;
  note?: string | null;
};

export type SettlePeriodResult =
  | {
      ok: true;
      settlementId: string;
      amount: number;
      currency: string;
      entryCount: number;
      excludedCount: number;
    }
  | { ok: false; error: string };

/**
 * Record an off-platform payment for an organization's billable fees in a
 * period: billable rows become PAID, refunded or cancelled rows become EXCLUDED.
 */
export async function settlePlatformFeePeriod(
  organizationId: string,
  input: SettlePeriodInput,
  createdByUserId: string | null,
): Promise<SettlePeriodResult> {
  return baseDb.$transaction(async (tx) => {
    const rows = await tx.platformFeeEntry.findMany({
      where: billableWhere(organizationId, input.period),
      select: { id: true, feeAmount: true, currency: true },
    });
    if (rows.length === 0) {
      return { ok: false as const, error: "Nothing to bill for this period" };
    }

    const amount = roundMoney(rows.reduce((sum, r) => sum + Number(r.feeAmount), 0));
    const currency = rows[0]?.currency || "GHS";
    const now = new Date();

    const settlement = await tx.platformFeeSettlement.create({
      data: {
        organizationId,
        periodStart: input.period.start,
        periodEnd: input.period.end,
        amount,
        currency,
        entryCount: rows.length,
        paymentReference: input.paymentReference?.trim() || null,
        note: input.note?.trim() || null,
        createdByUserId,
      },
      select: { id: true },
    });

    await tx.platformFeeEntry.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, status: "OPEN" },
      data: { status: "PAID", settlementId: settlement.id, paidAt: now },
    });

    const excluded = await tx.platformFeeEntry.updateMany({
      where: excludedWhere(organizationId, input.period),
      data: { status: "EXCLUDED" },
    });

    return {
      ok: true as const,
      settlementId: settlement.id,
      amount,
      currency,
      entryCount: rows.length,
      excludedCount: excluded.count,
    };
  });
}
