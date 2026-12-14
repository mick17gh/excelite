"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  assertBranchInOrg,
  getPermissionContext,
  requirePermission,
} from "@/lib/permissions/require";
import { hasAnyPermissionInList, hasPermissionInList } from "@/lib/permissions/check-list";
import { isPrintHubQueueConfigured } from "@/lib/print-hub/redis";
import type {
  BranchPrintSetup,
  PaperWidth,
  PrinterConnection,
  PrinterRole,
  ThermalPrinterTarget,
} from "@/lib/printing/types";

type ActionResult<T = undefined> =
  | ({ success: true } & (T extends undefined ? object : { data: T }))
  | { success: false; error: string };

export type BranchPrinterInput = {
  label: string;
  role: PrinterRole;
  connection: PrinterConnection;
  paperWidth: PaperWidth;
  host?: string | null;
  port?: number | null;
  /** Device path on the print-hub PC for USB printers (COM3, /dev/usb/lp0). */
  usbPath?: string | null;
  printCopies?: number;
  isDefaultReceipt?: boolean;
  isActive?: boolean;
  sortOrder?: number;
};

const ROLES: PrinterRole[] = ["RECEIPT", "KITCHEN", "LABEL", "BOTH"];
const CONNECTIONS: PrinterConnection[] = ["USB", "NETWORK"];
const WIDTHS: PaperWidth[] = ["MM_58", "MM_76", "MM_80"];

const PRIVATE_HOST =
  /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)$/i;

const printerSelect = {
  id: true,
  label: true,
  role: true,
  connection: true,
  paperWidth: true,
  host: true,
  port: true,
  usbPath: true,
  printCopies: true,
  isDefaultReceipt: true,
  isActive: true,
  sortOrder: true,
} as const;

/** COM3, \\.\COM3, or a /dev path on the hub computer. */
function isPlausibleUsbPath(path: string): boolean {
  if (/^COM\d{1,3}$/i.test(path)) return true;
  if (/^\\\\\.\\COM\d{1,3}$/i.test(path)) return true;
  if (path.startsWith("/dev/") && /^\/dev\/[\w./-]+$/.test(path)) return true;
  return false;
}

function toTarget(p: {
  id: string;
  label: string;
  role: PrinterRole;
  connection: PrinterConnection;
  paperWidth: PaperWidth;
  host: string | null;
  port: number | null;
  usbPath: string | null;
  printCopies: number;
  isDefaultReceipt: boolean;
  isActive: boolean;
  sortOrder: number;
}): ThermalPrinterTarget {
  return { ...p, port: p.port ?? 9100 };
}

function validate(input: BranchPrinterInput): { error: string } | { data: Omit<BranchPrinterInput, never> } {
  const label = input.label?.trim();
  if (!label) return { error: "Give the printer a name" };
  if (!ROLES.includes(input.role)) return { error: "Invalid printer role" };
  if (!CONNECTIONS.includes(input.connection)) return { error: "Invalid connection type" };
  if (!WIDTHS.includes(input.paperWidth)) return { error: "Invalid paper width" };

  const copies = input.printCopies ?? 1;
  if (!Number.isInteger(copies) || copies < 1 || copies > 5) {
    return { error: "Copies must be between 1 and 5" };
  }

  let host: string | null = null;
  let port: number | null = null;
  let usbPath: string | null = null;
  if (input.connection === "NETWORK") {
    host = input.host?.trim().toLowerCase() || null;
    if (!host || !PRIVATE_HOST.test(host)) {
      return { error: "Enter the printer's local IP address, e.g. 192.168.1.50" };
    }
    port = input.port ?? 9100;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { error: "Port must be between 1 and 65535" };
    }
  } else {
    const raw = input.usbPath?.trim() || null;
    if (raw) {
      if (raw.length > 200 || raw.includes("..") || raw.includes("\0")) {
        return { error: "USB device path looks invalid" };
      }
      if (!isPlausibleUsbPath(raw)) {
        return {
          error: "Use a hub device path like COM3 or /dev/usb/lp0 (required for phone printing)",
        };
      }
      usbPath = raw;
    }
  }

  const canBeDefault = input.role === "RECEIPT" || input.role === "BOTH";
  return {
    data: {
      label,
      role: input.role,
      connection: input.connection,
      paperWidth: input.paperWidth,
      host,
      port,
      usbPath,
      printCopies: copies,
      isDefaultReceipt: canBeDefault && Boolean(input.isDefaultReceipt),
      isActive: input.isActive ?? true,
      sortOrder: Number.isInteger(input.sortOrder) ? input.sortOrder : 0,
    },
  };
}

function revalidateBranch(branchId: string) {
  revalidatePath(`/dashboard/branches/${branchId}`);
}

/** All printers for a branch (admin panel). */
export async function listBranchPrinters(
  branchId: string,
): Promise<ActionResult<{ printers: ThermalPrinterTarget[]; canEdit: boolean }>> {
  const access = await requirePermission("branches:view");
  if (!access.ok) return { success: false, error: access.error };
  const branchError = await assertBranchInOrg(access.ctx, branchId);
  if (branchError) return { success: false, error: branchError };

  const printers = await db.branchPrinter.findMany({
    where: { branchId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: printerSelect,
  });
  return {
    success: true,
    data: {
      printers: printers.map(toTarget),
      canEdit: hasPermissionInList(access.ctx.permissions, "branches:edit"),
    },
  };
}

/** Active printers (and whether a print hub exists) for the POS, orders and menu screens. */
export async function getBranchPrinterTargets(
  branchId: string,
): Promise<ActionResult<BranchPrintSetup>> {
  const ctx = await getPermissionContext();
  if (!ctx) return { success: false, error: "Unauthorized" };
  if (!hasAnyPermissionInList(ctx.permissions, ["pos:access", "orders:view", "menu:view", "branches:view"])) {
    return { success: false, error: "You do not have permission to print" };
  }
  const branchError = await assertBranchInOrg(ctx, branchId);
  if (branchError) return { success: false, error: branchError };

  const [printers, hubCount] = await Promise.all([
    db.branchPrinter.findMany({
      where: { branchId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: printerSelect,
    }),
    db.printHub.count({ where: { branchId, isActive: true } }),
  ]);
  return {
    success: true,
    data: { printers: printers.map(toTarget), hasPrintHub: hubCount > 0 && isPrintHubQueueConfigured() },
  };
}

async function clearOtherDefaults(branchId: string, keepId: string) {
  await db.branchPrinter.updateMany({
    where: { branchId, isDefaultReceipt: true, NOT: { id: keepId } },
    data: { isDefaultReceipt: false },
  });
}

export async function createBranchPrinter(
  branchId: string,
  input: BranchPrinterInput,
): Promise<ActionResult<ThermalPrinterTarget>> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };
  const branchError = await assertBranchInOrg(access.ctx, branchId);
  if (branchError) return { success: false, error: branchError };

  const parsed = validate(input);
  if ("error" in parsed) return { success: false, error: parsed.error };

  const created = await db.branchPrinter.create({
    data: { ...parsed.data, label: parsed.data.label, branchId },
    select: printerSelect,
  });
  if (created.isDefaultReceipt) await clearOtherDefaults(branchId, created.id);

  revalidateBranch(branchId);
  return { success: true, data: toTarget(created) };
}

export async function updateBranchPrinter(
  printerId: string,
  input: BranchPrinterInput,
): Promise<ActionResult<ThermalPrinterTarget>> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };

  const existing = await db.branchPrinter.findUnique({
    where: { id: printerId },
    select: { branchId: true },
  });
  if (!existing) return { success: false, error: "Printer not found" };

  const parsed = validate(input);
  if ("error" in parsed) return { success: false, error: parsed.error };

  const updated = await db.branchPrinter.update({
    where: { id: printerId },
    data: parsed.data,
    select: printerSelect,
  });
  if (updated.isDefaultReceipt) await clearOtherDefaults(existing.branchId, updated.id);

  revalidateBranch(existing.branchId);
  return { success: true, data: toTarget(updated) };
}

export async function deleteBranchPrinter(printerId: string): Promise<ActionResult> {
  const access = await requirePermission("branches:edit");
  if (!access.ok) return { success: false, error: access.error };

  const existing = await db.branchPrinter.findUnique({
    where: { id: printerId },
    select: { branchId: true },
  });
  if (!existing) return { success: false, error: "Printer not found" };

  await db.branchPrinter.delete({ where: { id: printerId } });
  revalidateBranch(existing.branchId);
  return { success: true };
}
