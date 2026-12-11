import "server-only";

import { baseDb } from "@/lib/db-base";
import { billableWhere, type BillingPeriod } from "@/lib/platform-fees/billable";
import { roundMoney } from "@/lib/platform-fees/calculate";
import type {
  PlatformFeeBase,
  PlatformFeeEntryStatus,
  PlatformFeeMode,
} from "@/lib/generated/prisma/client";

export type PlatformFeeConfig = {
  enabled: boolean;
  mode: PlatformFeeMode;
  percent: number;
  flatAmount: number;
  base: PlatformFeeBase;
  enabledAt: string | null;
};

export type PlatformFeeBalance = {
  feeTotal: number;
  entryCount: number;
  currency: string;
};

export type PlatformFeeEntryRow = {
  id: string;
  orderNumber: string;
  branchName: string;
  source: string;
  basisAmount: number;
  feeAmount: number;
  currency: string;
  status: PlatformFeeEntryStatus;
  createdAt: string;
};

export type PlatformFeeBillPreview = PlatformFeeBalance & {
  rows: PlatformFeeEntryRow[];
  page: number;
  pageSize: number;
};

export type PlatformFeeSettlementRow = {
  id: string;
  periodStart: string;
  periodEnd: string;
  amount: number;
  currency: string;
  entryCount: number;
  paymentReference: string | null;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
};

export async function getPlatformFeeConfig(organizationId: string): Promise<PlatformFeeConfig | null> {
  const org = await baseDb.organization.findUnique({
    where: { id: organizationId },
    select: {
      platformFeeEnabled: true,
      platformFeeMode: true,
      platformFeePercent: true,
      platformFeeFlatAmount: true,
      platformFeeBase: true,
      platformFeeEnabledAt: true,
    },
  });
  if (!org) return null;
  return {
    enabled: org.platformFeeEnabled,
    mode: org.platformFeeMode,
    percent: Number(org.platformFeePercent),
    flatAmount: Number(org.platformFeeFlatAmount),
    base: org.platformFeeBase,
    enabledAt: org.platformFeeEnabledAt?.toISOString() ?? null,
  };
}

async function sumBillable(organizationId: string, period?: BillingPeriod): Promise<PlatformFeeBalance> {
  const where = billableWhere(organizationId, period);
  const [agg, first] = await Promise.all([
    baseDb.platformFeeEntry.aggregate({ where, _sum: { feeAmount: true }, _count: { _all: true } }),
    baseDb.platformFeeEntry.findFirst({ where, select: { currency: true } }),
  ]);
  return {
    feeTotal: roundMoney(Number(agg._sum.feeAmount ?? 0)),
    entryCount: agg._count._all,
    currency: first?.currency || "GHS",
  };
}

export function getPlatformFeeOpenBalanceFor(organizationId: string): Promise<PlatformFeeBalance> {
  return sumBillable(organizationId);
}

export async function previewPlatformFeeBillFor(
  organizationId: string,
  period: BillingPeriod,
  page: number,
  pageSize: number,
): Promise<PlatformFeeBillPreview> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Math.floor(pageSize) || 25));
  const [totals, rows] = await Promise.all([
    sumBillable(organizationId, period),
    baseDb.platformFeeEntry.findMany({
      where: billableWhere(organizationId, period),
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeSize,
      take: safeSize,
      select: {
        id: true,
        source: true,
        basisAmount: true,
        feeAmount: true,
        currency: true,
        status: true,
        createdAt: true,
        order: { select: { orderNumber: true, branch: { select: { name: true } } } },
      },
    }),
  ]);
  return {
    ...totals,
    page: safePage,
    pageSize: safeSize,
    rows: rows.map((r) => ({
      id: r.id,
      orderNumber: r.order.orderNumber,
      branchName: r.order.branch.name,
      source: r.source,
      basisAmount: Number(r.basisAmount),
      feeAmount: Number(r.feeAmount),
      currency: r.currency,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function listPlatformFeeSettlementsFor(
  organizationId: string,
  page: number,
  pageSize: number,
): Promise<{ rows: PlatformFeeSettlementRow[]; total: number; page: number; pageSize: number }> {
  const safePage = Math.max(1, Math.floor(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Math.floor(pageSize) || 10));
  const [total, rows] = await Promise.all([
    baseDb.platformFeeSettlement.count({ where: { organizationId } }),
    baseDb.platformFeeSettlement.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safeSize,
      take: safeSize,
      include: { createdBy: { select: { name: true } } },
    }),
  ]);
  return {
    total,
    page: safePage,
    pageSize: safeSize,
    rows: rows.map((s) => ({
      id: s.id,
      periodStart: s.periodStart.toISOString(),
      periodEnd: s.periodEnd.toISOString(),
      amount: Number(s.amount),
      currency: s.currency,
      entryCount: s.entryCount,
      paymentReference: s.paymentReference,
      note: s.note,
      createdByName: s.createdBy?.name ?? null,
      createdAt: s.createdAt.toISOString(),
    })),
  };
}
