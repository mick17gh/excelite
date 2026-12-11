import { Prisma } from "@/lib/generated/prisma";
import { baseDb } from "@/lib/db-base";
import { computePlatformFee } from "@/lib/platform-fees/calculate";

export type AccrueResult = "created" | "exists" | "skipped";

/**
 * Write the platform fee row for an order that has become PAID. Safe to call
 * from every payment path and on retries: `orderId` is unique, so a second
 * call is a no-op.
 */
export async function accruePlatformFee(orderId: string): Promise<AccrueResult> {
  const order = await baseDb.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      branchId: true,
      paymentStatus: true,
      isComplimentary: true,
      subtotal: true,
      total: true,
      source: true,
      branch: {
        select: {
          currency: true,
          organization: {
            select: {
              id: true,
              platformFeeEnabled: true,
              platformFeeMode: true,
              platformFeePercent: true,
              platformFeeFlatAmount: true,
              platformFeeBase: true,
            },
          },
        },
      },
    },
  });

  const org = order?.branch.organization;
  if (!order || !org || !org.platformFeeEnabled) return "skipped";
  if (order.paymentStatus !== "PAID" || order.isComplimentary) return "skipped";

  const percent = Number(org.platformFeePercent);
  const flatAmount = Number(org.platformFeeFlatAmount);
  const result = computePlatformFee(
    { mode: org.platformFeeMode, base: org.platformFeeBase, percent, flatAmount },
    { subtotal: Number(order.subtotal), total: Number(order.total) },
  );
  if (!result) return "skipped";

  try {
    await baseDb.platformFeeEntry.create({
      data: {
        organizationId: org.id,
        orderId: order.id,
        branchId: order.branchId,
        basisAmount: result.basis,
        feeMode: org.platformFeeMode,
        feeBase: org.platformFeeBase,
        feePercent: percent,
        feeFlatAmount: flatAmount,
        feeAmount: result.fee,
        currency: order.branch.currency || "GHS",
        source: order.source,
      },
    });
    return "created";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return "exists";
    }
    throw error;
  }
}

/** Accrue without ever failing the caller's payment flow. */
export async function accruePlatformFeeSafely(orderId: string): Promise<void> {
  try {
    await accruePlatformFee(orderId);
  } catch (error) {
    console.error("[platform-fees] accrue failed for order", orderId, error);
  }
}
