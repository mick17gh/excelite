"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  assertBranchInOrg,
  getPermissionContext,
  requirePermission,
} from "@/lib/permissions/require";
import { hasAnyPermissionInList, hasPermissionInList } from "@/lib/permissions/check-list";
import { PRINT_HUB_NOT_CONFIGURED, isPrintHubQueueConfigured } from "@/lib/print-hub/redis";
import { JOB_MAX_BYTES, clampCopies, isHubOnline } from "@/lib/print-hub/rules";
import { enqueueJob, getHubsSeen, getJobStatus, revokeHubAuth } from "@/lib/print-hub/store";
import { syncOrgPrintHubs } from "@/lib/print-hub/sync";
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
  createdAt: true,
} as const;

type HubRow = { id: string; name: string; tokenPrefix: string; isActive: boolean; createdAt: Date };

async function summarize(hubs: HubRow[]): Promise<PrintHubSummary[]> {
  const seen = isPrintHubQueueConfigured()
    ? await getHubsSeen(hubs.map((h) => h.id)).catch(() => new Map<string, { at: number; version: string | null }>())
    : new Map<string, { at: number; version: string | null }>();
  return hubs.map((h) => {
    const s = seen.get(h.id);
    return {
      id: h.id,
      name: h.name,
      tokenPrefix: h.tokenPrefix,
      isActive: h.isActive,
      online: h.isActive && isHubOnline(s?.at),
      lastSeenAt: s ? new Date(s.at).toISOString() : null,
      lastSeenVersion: s?.version ?? null,
      createdAt: h.createdAt.toISOString(),
    };
  });
}

export async function listPrintHubs(
  branchId: string,
): Promise<ActionResult<{ hubs: PrintHubSummary[]; canEdit: boolean; configured: boolean }>> {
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
      hubs: await summarize(hubs),
      canEdit: hasPermissionInList(access.ctx.permissions, "branches:edit"),
      configured: isPrintHubQueueConfigured(),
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
  if (!isPrintHubQueueConfigured()) return { success: false, error: PRINT_HUB_NOT_CONFIGURED };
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

  try {
    await syncOrgPrintHubs(access.ctx.organizationId);
  } catch (error) {
    console.error("[print-hub] sync after create failed", error);
    await db.printHub.delete({ where: { id: hub.id } });
    return { success: false, error: "Could not reach the print queue. Try again." };
  }

  revalidatePath(`/dashboard/branches/${branchId}`);
  const [summary] = await summarize([hub]);
  return { success: true, data: { hub: summary, token } };
}

export async function deletePrintHub(hubId: string): Promise<ActionResult> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };

  const hub = await db.printHub.findUnique({
    where: { id: hubId },
    select: { branchId: true, tokenHash: true },
  });
  if (!hub) return { success: false, error: "Print hub not found" };

  if (isPrintHubQueueConfigured()) {
    try {
      await revokeHubAuth(hub.tokenHash, hubId);
    } catch (error) {
      console.error("[print-hub] revoke failed", error);
      return { success: false, error: "Could not reach the print queue. Try again." };
    }
  }
  await db.printHub.delete({ where: { id: hubId } });
  revalidatePath(`/dashboard/branches/${hub.branchId}`);
  return { success: true };
}

/**
 * Queue ESC/POS bytes for a branch printer; the print hub sends them.
 * NETWORK → TCP host:port on the LAN. USB → device path on the hub computer.
 * Destination comes from the saved printer, never from the client.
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
  if (!isPrintHubQueueConfigured()) return { success: false, error: PRINT_HUB_NOT_CONFIGURED };
  if (!["RECEIPT", "LABEL", "TEST"].includes(input.kind)) {
    return { success: false, error: "Invalid print job type" };
  }

  const printer = await db.branchPrinter.findUnique({
    where: { id: input.printerId },
    select: {
      branchId: true,
      label: true,
      connection: true,
      host: true,
      port: true,
      usbPath: true,
      isActive: true,
    },
  });
  if (!printer || !printer.isActive) return { success: false, error: "Printer not found" };

  const connection = printer.connection === "USB" ? "USB" : "NETWORK";
  if (connection === "NETWORK" && !printer.host) {
    return { success: false, error: `${printer.label} has no IP address` };
  }
  if (connection === "USB" && !printer.usbPath?.trim()) {
    return {
      success: false,
      error: `${printer.label} needs a hub USB device path (e.g. COM3 or /dev/usb/lp0) to print from phones`,
    };
  }

  const branchError = await assertBranchInOrg(ctx, printer.branchId);
  if (branchError) return { success: false, error: branchError };

  if (typeof input.dataBase64 !== "string" || !input.dataBase64) {
    return { success: false, error: "Print job is empty" };
  }
  const size = Buffer.from(input.dataBase64, "base64").length;
  if (size === 0) return { success: false, error: "Print job is empty" };
  if (size > JOB_MAX_BYTES) return { success: false, error: "Print job is too large" };

  const hubs = await db.printHub.findMany({
    where: { branchId: printer.branchId, isActive: true },
    select: { id: true },
  });
  if (hubs.length === 0) {
    return { success: false, error: "This branch has no print hub set up" };
  }
  const seen = await getHubsSeen(hubs.map((h) => h.id));
  if (![...seen.values()].some((s) => isHubOnline(s.at))) {
    return { success: false, error: "The branch print hub is offline. Check the hub computer is on." };
  }

  const jobId = await enqueueJob({
    branchId: printer.branchId,
    printerId: input.printerId,
    kind: input.kind,
    connection,
    host: connection === "NETWORK" ? printer.host : null,
    port: connection === "NETWORK" ? (printer.port ?? 9100) : null,
    usbPath: connection === "USB" ? printer.usbPath!.trim() : null,
    copies: clampCopies(input.copies ?? 1),
    dataBase64: Buffer.from(input.dataBase64, "base64").toString("base64"),
    createdById: ctx.user.id,
  });
  return { success: true, data: { jobId } };
}

export async function getPrintJobStatus(jobId: string): Promise<ActionResult<PrintJobStatusResult>> {
  const ctx = await getPermissionContext();
  if (!ctx) return { success: false, error: "Unauthorized" };
  if (!hasAnyPermissionInList(ctx.permissions, [...PRINT_PERMISSIONS])) {
    return { success: false, error: "You do not have permission to print" };
  }
  if (!isPrintHubQueueConfigured()) return { success: false, error: PRINT_HUB_NOT_CONFIGURED };

  const job = await getJobStatus(jobId);
  if (!job) return { success: false, error: "Print job not found" };
  const branchError = await assertBranchInOrg(ctx, job.branchId);
  if (branchError) return { success: false, error: "Print job not found" };
  return {
    success: true,
    data: { status: job.status as PrintJobStatusResult["status"], error: job.error },
  };
}
