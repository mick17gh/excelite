"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  assertBranchInOrg,
  getPermissionContext,
  requirePermission,
} from "@/lib/permissions/require";
import { hasAnyPermissionInList, hasPermissionInList } from "@/lib/permissions/check-list";
import {
  JOB_MAX_BYTES,
  JOB_TTL_MS,
  clampCopies,
  isHubOnline,
} from "@/lib/print-hub/rules";
import { generateHubToken, hashHubToken, hubTokenPrefix } from "@/lib/print-hub/token";

type ActionResult<T = undefined> =
  | ({ success: true } & (T extends undefined ? object : { data: T }))
  | { success: false; error: string };

const PRINT_PERMISSIONS = ["pos:access", "orders:view", "menu:view", "branches:view"] as const;

export type PrintHubSummary = {
  id: string;
  name: string;
  tokenPrefix: string;
  isActive: boolean;
  online: boolean;
  lastSeenAt: string | null;
  lastSeenVersion: string | null;
  createdAt: string;
};

export type PrintJobKindInput = "RECEIPT" | "LABEL" | "TEST";

export type PrintJobStatusResult = {
  status: "PENDING" | "CLAIMED" | "PRINTED" | "FAILED";
  error: string | null;
};

const hubSelect = {
  id: true,
  name: true,
  tokenPrefix: true,
  isActive: true,
  lastSeenAt: true,
  lastSeenVersion: true,
  createdAt: true,
} as const;

function toSummary(h: {
  id: string;
  name: string;
  tokenPrefix: string;
  isActive: boolean;
  lastSeenAt: Date | null;
  lastSeenVersion: string | null;
  createdAt: Date;
}): PrintHubSummary {
  return {
    id: h.id,
    name: h.name,
    tokenPrefix: h.tokenPrefix,
    isActive: h.isActive,
    online: h.isActive && isHubOnline(h.lastSeenAt),
    lastSeenAt: h.lastSeenAt?.toISOString() ?? null,
    lastSeenVersion: h.lastSeenVersion,
    createdAt: h.createdAt.toISOString(),
  };
}

export async function listPrintHubs(
  branchId: string,
): Promise<ActionResult<{ hubs: PrintHubSummary[]; canEdit: boolean }>> {
  const access = await requirePermission("branches:view");
  if (!access.ok) return { success: false, error: access.error };
  const branchError = await assertBranchInOrg(access.ctx, branchId);
  if (branchError) return { success: false, error: branchError };

  const hubs = await db.printHub.findMany({
    where: { branchId },
    orderBy: { createdAt: "asc" },
    select: hubSelect,
  });
  return {
    success: true,
    data: {
      hubs: hubs.map(toSummary),
      canEdit: hasPermissionInList(access.ctx.permissions, "branches:edit"),
    },
  };
}

/** Creates a hub and returns its token. The token is not stored and cannot be shown again. */
export async function createPrintHub(
  branchId: string,
  name: string,
): Promise<ActionResult<{ hub: PrintHubSummary; token: string }>> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };
  const branchError = await assertBranchInOrg(access.ctx, branchId);
  if (branchError) return { success: false, error: branchError };

  const label = name.trim().slice(0, 60);
  if (!label) return { success: false, error: "Give the print hub a name" };

  const token = generateHubToken();
  const hub = await db.printHub.create({
    data: {
      branchId,
      name: label,
      tokenHash: hashHubToken(token),
      tokenPrefix: hubTokenPrefix(token),
      createdById: access.ctx.user.id,
    },
    select: hubSelect,
  });
  revalidatePath(`/dashboard/branches/${branchId}`);
  return { success: true, data: { hub: toSummary(hub), token } };
}

export async function deletePrintHub(hubId: string): Promise<ActionResult> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };

  const hub = await db.printHub.findUnique({ where: { id: hubId }, select: { branchId: true } });
  if (!hub) return { success: false, error: "Print hub not found" };

  await db.printHub.delete({ where: { id: hubId } });
  revalidatePath(`/dashboard/branches/${hub.branchId}`);
  return { success: true };
}

/**
 * Queue ESC/POS bytes for a network printer; the branch print hub sends them.
 * The destination comes from the saved printer, never from the client.
 */
export async function enqueuePrintJob(input: {
  printerId: string;
  dataBase64: string;
  copies?: number;
  kind: PrintJobKindInput;
}): Promise<ActionResult<{ jobId: string }>> {
  const ctx = await getPermissionContext();
  if (!ctx) return { success: false, error: "Unauthorized" };
  if (!hasAnyPermissionInList(ctx.permissions, [...PRINT_PERMISSIONS])) {
    return { success: false, error: "You do not have permission to print" };
  }
  if (!["RECEIPT", "LABEL", "TEST"].includes(input.kind)) {
    return { success: false, error: "Invalid print job type" };
  }

  const printer = await db.branchPrinter.findUnique({
    where: { id: input.printerId },
    select: { branchId: true, label: true, connection: true, host: true, port: true, isActive: true },
  });
  if (!printer || !printer.isActive) return { success: false, error: "Printer not found" };
  if (printer.connection !== "NETWORK" || !printer.host) {
    return { success: false, error: `${printer.label} is not a network printer` };
  }
  const branchError = await assertBranchInOrg(ctx, printer.branchId);
  if (branchError) return { success: false, error: branchError };

  if (typeof input.dataBase64 !== "string" || !input.dataBase64) {
    return { success: false, error: "Print job is empty" };
  }
  const data = Buffer.from(input.dataBase64, "base64");
  if (data.length === 0) return { success: false, error: "Print job is empty" };
  if (data.length > JOB_MAX_BYTES) return { success: false, error: "Print job is too large" };

  const hubs = await db.printHub.findMany({
    where: { branchId: printer.branchId, isActive: true },
    select: { lastSeenAt: true },
  });
  if (hubs.length === 0) {
    return { success: false, error: "This branch has no print hub set up" };
  }
  if (!hubs.some((h) => isHubOnline(h.lastSeenAt))) {
    return { success: false, error: "The branch print hub is offline. Check the hub computer is on." };
  }

  const job = await db.printJob.create({
    data: {
      branchId: printer.branchId,
      printerId: input.printerId,
      kind: input.kind,
      host: printer.host,
      port: printer.port ?? 9100,
      copies: clampCopies(input.copies ?? 1),
      data: new Uint8Array(data),
      createdById: ctx.user.id,
      expiresAt: new Date(Date.now() + JOB_TTL_MS),
    },
    select: { id: true },
  });
  return { success: true, data: { jobId: job.id } };
}

export async function getPrintJobStatus(jobId: string): Promise<ActionResult<PrintJobStatusResult>> {
  const ctx = await getPermissionContext();
  if (!ctx) return { success: false, error: "Unauthorized" };
  if (!hasAnyPermissionInList(ctx.permissions, [...PRINT_PERMISSIONS])) {
    return { success: false, error: "You do not have permission to print" };
  }
  const job = await db.printJob.findUnique({
    where: { id: jobId },
    select: { status: true, error: true },
  });
  if (!job) return { success: false, error: "Print job not found" };
  return { success: true, data: { status: job.status, error: job.error } };
}
