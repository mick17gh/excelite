import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/lib/generated/prisma";

const { findUnique, create } = vi.hoisted(() => ({ findUnique: vi.fn(), create: vi.fn() }));

vi.mock("@/lib/db-base", () => ({
  baseDb: { order: { findUnique }, platformFeeEntry: { create } },
}));

import { accruePlatformFee } from "@/lib/platform-fees/accrue";

function paidOrder(overrides: Record<string, unknown> = {}, orgOverrides: Record<string, unknown> = {}) {
  return {
    id: "order1",
    branchId: "branch1",
    paymentStatus: "PAID",
    isComplimentary: false,
    subtotal: new Prisma.Decimal(100),
    total: new Prisma.Decimal(115),
    source: "POS",
    ...overrides,
    branch: {
      currency: "GHS",
      organization: {
        id: "org1",
        platformFeeEnabled: true,
        platformFeeMode: "PERCENT",
        platformFeePercent: new Prisma.Decimal(2),
        platformFeeFlatAmount: new Prisma.Decimal(0),
        platformFeeBase: "AFTER_TAX",
        ...orgOverrides,
      },
    },
  };
}

describe("accruePlatformFee", () => {
  beforeEach(() => {
    findUnique.mockReset();
    create.mockReset();
  });

  it("writes one entry with the org's rules snapshotted", async () => {
    findUnique.mockResolvedValue(paidOrder());
    create.mockResolvedValue({});

    await expect(accruePlatformFee("order1")).resolves.toBe("created");
    expect(create).toHaveBeenCalledWith({
      data: {
        organizationId: "org1",
        orderId: "order1",
        branchId: "branch1",
        basisAmount: 115,
        feeMode: "PERCENT",
        feeBase: "AFTER_TAX",
        feePercent: 2,
        feeFlatAmount: 0,
        feeAmount: 2.3,
        currency: "GHS",
        source: "POS",
      },
    });
  });

  it.each([
    ["fees disabled", paidOrder({}, { platformFeeEnabled: false })],
    ["complimentary order", paidOrder({ isComplimentary: true })],
    ["unpaid order", paidOrder({ paymentStatus: "PENDING" })],
    ["zero rate", paidOrder({}, { platformFeePercent: new Prisma.Decimal(0) })],
  ])("writes nothing for %s", async (_label, order) => {
    findUnique.mockResolvedValue(order);
    await expect(accruePlatformFee("order1")).resolves.toBe("skipped");
    expect(create).not.toHaveBeenCalled();
  });

  it("treats a duplicate order as already accrued", async () => {
    findUnique.mockResolvedValue(paidOrder());
    create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
        code: "P2002",
        clientVersion: "test",
      }),
    );
    await expect(accruePlatformFee("order1")).resolves.toBe("exists");
  });

  it("rethrows other database errors", async () => {
    findUnique.mockResolvedValue(paidOrder());
    create.mockRejectedValue(new Error("connection lost"));
    await expect(accruePlatformFee("order1")).rejects.toThrow("connection lost");
  });
});
