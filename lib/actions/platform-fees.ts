"use server";

import { requirePermission } from "@/lib/permissions/require";
import { parseBillingPeriod } from "@/lib/platform-fees/billable";
import {
  getPlatformFeeConfig,
  getPlatformFeeOpenBalanceFor,
  listPlatformFeeSettlementsFor,
  previewPlatformFeeBillFor,
  type PlatformFeeBalance,
  type PlatformFeeBillPreview,
  type PlatformFeeConfig,
  type PlatformFeeSettlementRow,
} from "@/lib/platform-fees/queries";

type ActionResult<T> = { success: true; data: T } | { success: false; error: string };

/** Unsettled, still-billable platform fees for the current organization. */
export async function getPlatformFeeOpenBalance(): Promise<
  ActionResult<PlatformFeeBalance & { config: PlatformFeeConfig | null }>
> {
  const access = await requirePermission("billing:view");
  if (!access.ok) return { success: false, error: access.error };
  const orgId = access.ctx.organizationId;
  const [balance, config] = await Promise.all([
    getPlatformFeeOpenBalanceFor(orgId),
    getPlatformFeeConfig(orgId),
  ]);
  return { success: true, data: { ...balance, config } };
}

export async function previewPlatformFeeBill(input: {
  periodStart: string;
  periodEnd: string;
  page?: number;
  pageSize?: number;
}): Promise<ActionResult<PlatformFeeBillPreview>> {
  const access = await requirePermission("billing:view");
  if (!access.ok) return { success: false, error: access.error };
  const period = parseBillingPeriod(input.periodStart, input.periodEnd);
  if (!period) return { success: false, error: "Choose a valid date range" };
  const data = await previewPlatformFeeBillFor(
    access.ctx.organizationId,
    period,
    input.page ?? 1,
    input.pageSize ?? 25,
  );
  return { success: true, data };
}

export async function listPlatformFeeSettlements(input?: {
  page?: number;
  pageSize?: number;
}): Promise<
  ActionResult<{ rows: PlatformFeeSettlementRow[]; total: number; page: number; pageSize: number }>
> {
  const access = await requirePermission("billing:view");
  if (!access.ok) return { success: false, error: access.error };
  const data = await listPlatformFeeSettlementsFor(
    access.ctx.organizationId,
    input?.page ?? 1,
    input?.pageSize ?? 10,
  );
  return { success: true, data };
}
