"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { UnitType, StockMovementType, TransferStatus, type Prisma } from "@/lib/generated/prisma/client";
import { logTransfer } from "@/lib/services/audit";
import { requirePermission, type PermissionContext } from "@/lib/permissions/require";
import { ROLE_PERMISSIONS } from "@/lib/auth";
import {
  mergeReceiveLines,
  normalizeScannedCode,
  type ReceiveStockLineInput,
} from "@/lib/inventory/receive-stock";

export interface CreateInventoryItemInput {
  name: string;
  sku: string;
  categoryId: string;
  unit: UnitType;
  unitCost: number;
  currentStock?: number;
  minStock: number;
  maxStock: number;
  reorderPoint: number;
  branchId: string;
}

export interface UpdateInventoryItemInput {
  id: string;
  name?: string;
  categoryId?: string;
  unit?: UnitType;
  unitCost?: number;
  minStock?: number;
  maxStock?: number;
  reorderPoint?: number;
  isActive?: boolean;
}

export async function createInventoryItem(input: CreateInventoryItemInput) {
  try {
    const item = await db.inventoryItem.create({
      data: {
        name: input.name,
        sku: input.sku,
        categoryId: input.categoryId,
        unit: input.unit,
        unitCost: input.unitCost,
        minStock: input.minStock,
        maxStock: input.maxStock,
        reorderPoint: input.reorderPoint,
        branchId: input.branchId,
        currentStock: input.currentStock ?? 0,
        isActive: true,
      },
    });

    revalidatePath("/dashboard/inventory");
    return { 
      success: true, 
      data: {
        ...item,
        unitCost: Number(item.unitCost),
        currentStock: Number(item.currentStock),
        minStock: Number(item.minStock),
        maxStock: Number(item.maxStock),
        reorderPoint: Number(item.reorderPoint)
      }
    };
  } catch (error) {
    console.error("[createInventoryItem] Error:", error);
    return { success: false, error: "Failed to create inventory item" };
  }
}

export async function updateInventoryItem(input: UpdateInventoryItemInput) {
  try {
    const { id, ...data } = input;
    const item = await db.inventoryItem.update({
      where: { id },
      data,
    });

    revalidatePath("/dashboard/inventory");
    return { 
      success: true, 
      data: {
        ...item,
        unitCost: Number(item.unitCost),
        currentStock: Number(item.currentStock),
        minStock: Number(item.minStock),
        maxStock: Number(item.maxStock),
        reorderPoint: Number(item.reorderPoint)
      }
    };
  } catch (error) {
    console.error("[updateInventoryItem] Error:", error);
    return { success: false, error: "Failed to update inventory item" };
  }
}

export async function deleteInventoryItem(id: string) {
  try {
    await db.inventoryItem.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    revalidatePath("/dashboard/inventory");
    return { success: true };
  } catch (error) {
    console.error("[deleteInventoryItem] Error:", error);
    return { success: false, error: "Failed to delete inventory item" };
  }
}

export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  success: boolean;
  data: T[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  error?: string;
}

export async function getInventoryItems(
  branchId?: string,
  pagination?: PaginationParams
): Promise<PaginatedResult<Record<string, unknown>>> {
  try {
    const page = pagination?.page || 1;
    const pageSize = pagination?.pageSize || 10;
    const skip = (page - 1) * pageSize;

    const where = {
      deletedAt: null,
      ...(branchId && { branchId }),
    };

    const [items, totalItems] = await Promise.all([
      db.inventoryItem.findMany({
        where,
        include: {
          branch: true,
          category: true,
        },
        orderBy: { name: "asc" },
        skip,
        take: pageSize,
      }),
      db.inventoryItem.count({ where }),
    ]);

    // Convert Decimal fields to plain numbers
    const convertedItems = items.map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      categoryId: item.categoryId,
      category: item.category.name,
      unit: item.unit,
      unitCost: Number(item.unitCost),
      currentStock: Number(item.currentStock),
      minStock: Number(item.minStock),
      maxStock: Number(item.maxStock),
      reorderPoint: Number(item.reorderPoint),
      branchId: item.branchId,
      isActive: item.isActive,
      lastRestockDate: item.lastRestockDate,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      deletedAt: item.deletedAt,
      branch: item.branch,
    }));

    return {
      success: true,
      data: convertedItems,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize),
      },
    };
  } catch (error) {
    console.error("[getInventoryItems] Error:", error);
    return {
      success: false,
      error: "Failed to fetch inventory items",
      data: [],
      pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
    };
  }
}

export type ScannedInventoryItem = {
  id: string;
  name: string;
  sku: string;
  unit: UnitType;
  category: string;
  currentStock: number;
  minStock: number;
  maxStock: number;
  reorderPoint: number;
  unitCost: number;
  lastRestockDate: string | null;
  isActive: boolean;
};

const scannedInventorySelect = {
  id: true,
  name: true,
  sku: true,
  unit: true,
  currentStock: true,
  minStock: true,
  maxStock: true,
  reorderPoint: true,
  unitCost: true,
  lastRestockDate: true,
  isActive: true,
  category: { select: { name: true } },
} satisfies Prisma.InventoryItemSelect;

function toScannedInventoryItem(
  item: Prisma.InventoryItemGetPayload<{ select: typeof scannedInventorySelect }>,
): ScannedInventoryItem {
  return {
    id: item.id,
    name: item.name,
    sku: item.sku,
    unit: item.unit,
    category: item.category.name,
    currentStock: Number(item.currentStock),
    minStock: Number(item.minStock),
    maxStock: Number(item.maxStock),
    reorderPoint: Number(item.reorderPoint),
    unitCost: Number(item.unitCost),
    lastRestockDate: item.lastRestockDate ? item.lastRestockDate.toISOString() : null,
    isActive: item.isActive,
  };
}

async function assertBranchReceiveAccess(
  ctx: PermissionContext,
  branchId: string,
): Promise<string | null> {
  const [branch, user] = await Promise.all([
    db.branch.findUnique({
      where: { id: branchId },
      select: { id: true, organizationId: true },
    }),
    db.user.findUnique({
      where: { id: ctx.user.id },
      select: { branchId: true },
    }),
  ]);
  if (!branch) return "Branch not found";
  if (branch.organizationId && branch.organizationId !== ctx.organizationId) {
    return "Branch not found";
  }
  const roleRules = ROLE_PERMISSIONS[ctx.user.role as keyof typeof ROLE_PERMISSIONS];
  if (!roleRules?.canViewAllBranches && user?.branchId !== branchId) {
    return "You can only receive stock for your own branch";
  }
  return null;
}

/** Find a branch inventory item by its barcode (stored in SKU). */
export async function lookupInventoryByBarcode(
  branchId: string,
  rawCode: string,
): Promise<
  | { success: true; data: ScannedInventoryItem | null }
  | { success: false; error: string }
> {
  try {
    const auth = await requirePermission("inventory:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const code = normalizeScannedCode(rawCode);
    if (!branchId || !code) return { success: true, data: null };

    const accessError = await assertBranchReceiveAccess(auth.ctx, branchId);
    if (accessError) return { success: false, error: accessError };

    const item = await db.inventoryItem.findFirst({
      where: {
        branchId,
        deletedAt: null,
        sku: { equals: code, mode: "insensitive" },
      },
      select: scannedInventorySelect,
    });

    if (!item) return { success: true, data: null };

    return { success: true, data: toScannedInventoryItem(item) };
  } catch (error) {
    console.error("[lookupInventoryByBarcode] Error:", error);
    return { success: false, error: "Failed to look up barcode" };
  }
}

/** Search branch inventory by name or SKU for the receive-stock picker. */
export async function searchInventoryForReceive(
  branchId: string,
  rawQuery: string,
): Promise<
  | { success: true; data: ScannedInventoryItem[] }
  | { success: false; error: string }
> {
  try {
    const auth = await requirePermission("inventory:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const query = rawQuery.trim().slice(0, 100);
    if (!branchId || query.length < 2) return { success: true, data: [] };

    const accessError = await assertBranchReceiveAccess(auth.ctx, branchId);
    if (accessError) return { success: false, error: accessError };

    const items = await db.inventoryItem.findMany({
      where: {
        branchId,
        deletedAt: null,
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { sku: { contains: query, mode: "insensitive" } },
        ],
      },
      select: scannedInventorySelect,
      orderBy: { name: "asc" },
      take: 8,
    });

    return { success: true, data: items.map(toScannedInventoryItem) };
  } catch (error) {
    console.error("[searchInventoryForReceive] Error:", error);
    return { success: false, error: "Failed to search inventory" };
  }
}

export interface ReceiveStockInput {
  branchId: string;
  supplierId?: string | null;
  invoiceNumber?: string | null;
  deliveryDate?: string | Date | null;
  notes?: string | null;
  lines: ReceiveStockLineInput[];
}

/** Record a delivery: one InboundStock row per item and increment branch stock atomically. */
export async function receiveStock(input: ReceiveStockInput): Promise<
  | {
      success: true;
      data: { lines: number; totalUnits: number; totalCost: number };
    }
  | { success: false; error: string }
> {
  try {
    const auth = await requirePermission("inventory:edit");
    if (!auth.ok) return { success: false, error: auth.error };

    if (!input.branchId) return { success: false, error: "Select a branch" };
    const accessError = await assertBranchReceiveAccess(auth.ctx, input.branchId);
    if (accessError) return { success: false, error: accessError };

    const merged = mergeReceiveLines(input.lines);
    if (!merged.ok) return { success: false, error: merged.error };

    const supplierId = input.supplierId?.trim() || null;
    if (supplierId) {
      const supplier = await db.supplier.findFirst({
        where: { id: supplierId, deletedAt: null },
        select: { id: true },
      });
      if (!supplier) return { success: false, error: "Supplier not found" };
    }

    const itemIds = merged.lines.map((l) => l.itemId);
    const items = await db.inventoryItem.findMany({
      where: { id: { in: itemIds }, branchId: input.branchId, deletedAt: null },
      select: { id: true, unitCost: true },
    });
    if (items.length !== itemIds.length) {
      return { success: false, error: "Some items don't belong to this branch or were removed" };
    }
    const itemCost = new Map(items.map((i) => [i.id, Number(i.unitCost)]));

    const deliveryDate = input.deliveryDate ? new Date(input.deliveryDate) : new Date();
    if (Number.isNaN(deliveryDate.getTime())) {
      return { success: false, error: "Invalid delivery date" };
    }
    const now = new Date();
    const invoiceNumber = input.invoiceNumber?.trim() || null;
    const notes = input.notes?.trim() || null;

    let totalUnits = 0;
    let totalCost = 0;

    await db.$transaction(async (tx) => {
      for (const line of merged.lines) {
        const previousCost = itemCost.get(line.itemId) ?? 0;
        const unitCost = line.unitCost ?? previousCost;
        const lineTotal = Math.round(line.quantity * unitCost * 100) / 100;
        totalUnits += line.quantity;
        totalCost += lineTotal;

        await tx.inboundStock.create({
          data: {
            branchId: input.branchId,
            itemId: line.itemId,
            supplierId,
            quantity: line.quantity,
            unitCost,
            totalCost: lineTotal,
            invoiceNumber,
            deliveryDate,
            receivedBy: auth.ctx.user.id,
            notes,
          },
        });

        await tx.inventoryItem.update({
          where: { id: line.itemId },
          data: {
            currentStock: { increment: line.quantity },
            lastRestockDate: now,
            ...(line.unitCost !== null && line.unitCost !== previousCost
              ? { unitCost: line.unitCost }
              : {}),
          },
        });
      }
    }, { timeout: 30_000 });

    revalidatePath("/dashboard/inventory");
    return {
      success: true,
      data: {
        lines: merged.lines.length,
        totalUnits: Math.round(totalUnits * 1000) / 1000,
        totalCost: Math.round(totalCost * 100) / 100,
      },
    };
  } catch (error) {
    console.error("[receiveStock] Error:", error);
    return { success: false, error: "Failed to save receipt" };
  }
}

export interface RecordOutboundInput {
  branchId: string;
  itemId: string;
  quantity: number;
  movementType: StockMovementType;
  reason?: string;
  reference?: string;
  createdBy?: string;
}

export async function recordOutbound(input: RecordOutboundInput) {
  try {
    // Create outbound record
    const outbound = await db.outboundStock.create({
      data: {
        branchId: input.branchId,
        itemId: input.itemId,
        quantity: input.quantity,
        movementType: input.movementType,
        reason: input.reason,
        reference: input.reference,
        createdBy: input.createdBy,
      },
    });

    // Update inventory stock
    await db.inventoryItem.update({
      where: { id: input.itemId },
      data: {
        currentStock: { decrement: input.quantity },
      },
    });

    revalidatePath("/dashboard/inventory");
    return { 
      success: true, 
      data: {
        ...outbound,
        quantity: Number(outbound.quantity),
      }
    };
  } catch (error) {
    console.error("[recordOutbound] Error:", error);
    return { success: false, error: "Failed to record outbound stock" };
  }
}

export interface RecordStockCorrectionInput {
  branchId: string;
  itemId: string;
  quantity: number;
  direction: "shortage" | "overage";
  movementType?: StockMovementType;
  reason?: string;
  reference?: string;
  createdBy?: string;
}

/** Apply a reconciliation or manual stock correction with ledger entry. */
export async function recordStockCorrection(input: RecordStockCorrectionInput) {
  try {
    const movementType =
      input.movementType ??
      (input.direction === "overage" ? "ADJUSTMENT_CORRECTION" : "ADJUSTMENT_LOSS");

    if (input.direction === "shortage") {
      await db.outboundStock.create({
        data: {
          branchId: input.branchId,
          itemId: input.itemId,
          quantity: input.quantity,
          movementType,
          reason: input.reason,
          reference: input.reference,
          createdBy: input.createdBy,
        },
      });
      await db.inventoryItem.update({
        where: { id: input.itemId },
        data: { currentStock: { decrement: input.quantity } },
      });
    } else {
      await db.outboundStock.create({
        data: {
          branchId: input.branchId,
          itemId: input.itemId,
          quantity: input.quantity,
          movementType,
          reason: input.reason,
          reference: input.reference,
          createdBy: input.createdBy,
        },
      });
      await db.inventoryItem.update({
        where: { id: input.itemId },
        data: { currentStock: { increment: input.quantity } },
      });
    }

    revalidatePath("/dashboard/inventory");
    return { success: true };
  } catch (error) {
    console.error("[recordStockCorrection] Error:", error);
    return { success: false, error: "Failed to record stock correction" };
  }
}

export interface RecordWasteInput {
  branchId: string;
  itemId: string;
  quantity: number;
  reason: string;
  notes?: string;
  recordedBy?: string;
}

export async function recordWaste(input: RecordWasteInput) {
  try {
    // Get item to calculate cost
    const item = await db.inventoryItem.findUnique({
      where: { id: input.itemId },
    });

    if (!item) {
      return { success: false, error: "Item not found" };
    }

    const totalCost = input.quantity * Number(item.unitCost);

    // Create waste log
    const wasteLog = await db.wasteLog.create({
      data: {
        branchId: input.branchId,
        itemId: input.itemId,
        quantity: input.quantity,
        unitCost: item.unitCost,
        totalCost,
        reason: input.reason,
        notes: input.notes,
        recordedBy: input.recordedBy,
        wasteDate: new Date(),
      },
    });

    // Update inventory stock
    await db.inventoryItem.update({
      where: { id: input.itemId },
      data: {
        currentStock: { decrement: input.quantity },
      },
    });

    // Create outbound record for waste
    await db.outboundStock.create({
      data: {
        branchId: input.branchId,
        itemId: input.itemId,
        quantity: input.quantity,
        movementType: "OUTBOUND_WASTE",
        reason: input.reason,
        reference: wasteLog.id,
      },
    });

    revalidatePath("/dashboard/inventory");
    return { 
      success: true, 
      data: {
        ...wasteLog,
        quantity: Number(wasteLog.quantity),
        unitCost: Number(wasteLog.unitCost),
        totalCost: Number(wasteLog.totalCost),
      }
    };
  } catch (error) {
    console.error("[recordWaste] Error:", error);
    return { success: false, error: "Failed to record waste" };
  }
}

export interface TransferStockInput {
  fromBranchId: string;
  toBranchId: string;
  itemId: string;
  quantity: number;
  notes?: string;
}

// Create a branch-to-branch transfer request (starts as PENDING)
export async function transferStock(input: TransferStockInput) {
  try {
    const item = await db.inventoryItem.findUnique({
      where: { id: input.itemId },
    });

    if (!item) {
      return { success: false, error: "Item not found" };
    }

    if (Number(item.currentStock) < input.quantity) {
      return { success: false, error: `Insufficient stock. Available: ${Number(item.currentStock)} ${item.unit}` };
    }

    if (input.fromBranchId === input.toBranchId) {
      return { success: false, error: "Source and destination branches must be different" };
    }

    const totalCost = input.quantity * Number(item.unitCost);

    const transfer = await db.transferLog.create({
      data: {
        fromBranchId: input.fromBranchId,
        toBranchId: input.toBranchId,
        itemId: input.itemId,
        quantity: input.quantity,
        unitCost: item.unitCost,
        totalCost,
        transferDate: new Date(),
        notes: input.notes,
        status: TransferStatus.PENDING,
      },
    });

    revalidatePath("/dashboard/inventory");
    return {
      success: true,
      data: {
        ...transfer,
        quantity: Number(transfer.quantity),
        unitCost: Number(transfer.unitCost),
        totalCost: Number(transfer.totalCost),
      },
    };
  } catch (error) {
    console.error("[transferStock] Error:", error);
    return { success: false, error: "Failed to create transfer request" };
  }
}

// Update branch transfer status (PENDING → IN_TRANSIT → COMPLETED / CANCELLED)
export async function updateBranchTransferStatus(
  transferId: string,
  status: TransferStatus,
  userId?: string
) {
  try {
    const transfer = await db.transferLog.findUnique({
      where: { id: transferId },
      include: { item: true },
    });

    if (!transfer) {
      return { success: false, error: "Transfer not found" };
    }

    const data: Record<string, unknown> = { status };

    if (status === "IN_TRANSIT") {
      data.approvedBy = userId || null;
    }

    if (status === "COMPLETED") {
      data.receivedBy = userId || null;

      const qty = Number(transfer.quantity);
      const item = transfer.item;

      // 1. Deduct from source branch
      await db.inventoryItem.update({
        where: { id: item.id },
        data: { currentStock: { decrement: qty } },
      });

      // 2. Find or create item in destination branch (use same SKU!)
      const destItem = await db.inventoryItem.findFirst({
        where: { sku: item.sku, branchId: transfer.toBranchId, deletedAt: null },
      });

      if (destItem) {
        await db.inventoryItem.update({
          where: { id: destItem.id },
          data: { currentStock: { increment: qty }, lastRestockDate: new Date() },
        });
      } else {
        await db.inventoryItem.create({
          data: {
            name: item.name,
            sku: item.sku,
            categoryId: item.categoryId,
            unit: item.unit,
            unitCost: item.unitCost,
            currentStock: qty,
            minStock: item.minStock,
            maxStock: item.maxStock,
            reorderPoint: item.reorderPoint,
            branchId: transfer.toBranchId,
            lastRestockDate: new Date(),
          },
        });
      }

      // 3. Audit log
      await logTransfer(
        "InventoryItem",
        item.id,
        {
          fromBranchId: transfer.fromBranchId,
          toBranchId: transfer.toBranchId,
          quantity: qty,
          totalCost: Number(transfer.totalCost),
          transferId: transfer.id,
        }
      );
    }

    await db.transferLog.update({ where: { id: transferId }, data });

    revalidatePath("/dashboard/inventory");
    revalidatePath("/dashboard/warehouse");
    return { success: true };
  } catch (error) {
    console.error("[updateBranchTransferStatus] Error:", error);
    return { success: false, error: "Failed to update transfer status" };
  }
}

export async function getSuppliers() {
  try {
    const auth = await requirePermission("suppliers:view");
    if (!auth.ok) {
      const warehouseAuth = await requirePermission("warehouse:view");
      if (!warehouseAuth.ok) {
        return { success: false, error: auth.error, data: [] };
      }
    }

    const suppliers = await db.supplier.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: { name: "asc" },
      include: {
        warehouseInbound: {
          select: { totalCost: true },
        },
      },
    });
    return {
      success: true,
      data: suppliers.map((supplier) => ({
        ...supplier,
        lifetimePayments: supplier.warehouseInbound.reduce(
          (sum, row) => sum + Number(row.totalCost),
          0,
        ),
      })),
    };
  } catch (error) {
    console.error("[getSuppliers] Error:", error);
    return { success: false, error: "Failed to fetch suppliers", data: [] };
  }
}

export interface CreateSupplierInput {
  name: string;
  code: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
  leadTime?: "SAME_DAY" | "NEXT_DAY" | "THREE_TO_SEVEN_DAYS" | "THIRTY_DAYS";
  consistency?: "HIGHLY_RELIABLE" | "HIT_OR_MISS" | "BACKUP_ONLY";
  coreCategory?: "PERISHABLES" | "DRY_GOODS" | "BEVERAGES" | "PACKAGING" | "CLEANING_SUPPLIES";
  specialization?: string;
  paymentMethod?: "MOMO_PREFERRED" | "BANK_TRANSFER" | "CASH_ONLY";
  qualityRating?: "GRADE_A" | "STANDARD" | "BARGAIN_GRADE";
  specialNotes?: string;
  tags?: string[];
}

export async function createSupplier(input: CreateSupplierInput) {
  try {
    const auth = await requirePermission("suppliers:create");
    if (!auth.ok) return { success: false, error: auth.error };

    const supplier = await db.supplier.create({
      data: {
        organizationId: auth.ctx.organizationId,
        name: input.name,
        code: input.code,
        contactName: input.contactName,
        email: input.email,
        phone: input.phone,
        address: input.address,
        leadTime: input.leadTime,
        consistency: input.consistency,
        coreCategory: input.coreCategory,
        specialization: input.specialization,
        paymentMethod: input.paymentMethod,
        qualityRating: input.qualityRating,
        specialNotes: input.specialNotes,
        tags: input.tags || [],
        isActive: true,
      },
    });

    revalidatePath("/dashboard/inventory");
    revalidatePath("/dashboard/suppliers");
    return { success: true, data: supplier };
  } catch (error) {
    console.error("[createSupplier] Error:", error);
    return { success: false, error: "Failed to create supplier" };
  }
}

export interface UpdateSupplierInput {
  id: string;
  name?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
  leadTime?: "SAME_DAY" | "NEXT_DAY" | "THREE_TO_SEVEN_DAYS" | "THIRTY_DAYS" | null;
  consistency?: "HIGHLY_RELIABLE" | "HIT_OR_MISS" | "BACKUP_ONLY" | null;
  coreCategory?: "PERISHABLES" | "DRY_GOODS" | "BEVERAGES" | "PACKAGING" | "CLEANING_SUPPLIES" | null;
  specialization?: string;
  paymentMethod?: "MOMO_PREFERRED" | "BANK_TRANSFER" | "CASH_ONLY" | null;
  qualityRating?: "GRADE_A" | "STANDARD" | "BARGAIN_GRADE" | null;
  specialNotes?: string;
  tags?: string[];
  isActive?: boolean;
}

export interface SupplierManagementFilters {
  search?: string;
  isActive?: boolean;
  leadTime?: "SAME_DAY" | "NEXT_DAY" | "THREE_TO_SEVEN_DAYS" | "THIRTY_DAYS";
  paymentMethod?: "MOMO_PREFERRED" | "BANK_TRANSFER" | "CASH_ONLY";
  from?: string;
  to?: string;
}

export async function getSuppliersForManagement(
  filters?: string | SupplierManagementFilters,
) {
  try {
    const auth = await requirePermission("suppliers:view");
    if (!auth.ok) return { success: false, error: auth.error, data: [] };

    const normalized: SupplierManagementFilters =
      typeof filters === "string" ? { search: filters } : (filters ?? {});
    const fromDate = normalized.from ? new Date(normalized.from) : undefined;
    const toDate = normalized.to ? new Date(normalized.to) : undefined;
    const inboundDateWhere =
      fromDate || toDate
        ? {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
          }
        : undefined;

    const suppliers = await db.supplier.findMany({
      where: {
        deletedAt: null,
        ...(typeof normalized.isActive === "boolean"
          ? { isActive: normalized.isActive }
          : {}),
        ...(normalized.leadTime ? { leadTime: normalized.leadTime } : {}),
        ...(normalized.paymentMethod
          ? { paymentMethod: normalized.paymentMethod }
          : {}),
        ...(normalized.search
          ? {
              OR: [
                { name: { contains: normalized.search, mode: "insensitive" } },
                { code: { contains: normalized.search, mode: "insensitive" } },
                { contactName: { contains: normalized.search, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(inboundDateWhere
          ? { warehouseInbound: { some: { deliveryDate: inboundDateWhere } } }
          : {}),
      },
      include: {
        warehouseInbound: {
          select: { totalCost: true, deliveryDate: true },
        },
      },
      orderBy: { name: "asc" },
    });

    return {
      success: true,
      data: suppliers.map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        code: supplier.code,
        contactName: supplier.contactName,
        phone: supplier.phone,
        email: supplier.email,
        address: supplier.address,
        leadTime: supplier.leadTime,
        consistency: supplier.consistency,
        coreCategory: supplier.coreCategory,
        specialization: supplier.specialization,
        paymentMethod: supplier.paymentMethod,
        qualityRating: supplier.qualityRating,
        specialNotes: supplier.specialNotes,
        tags: supplier.tags,
        isActive: supplier.isActive,
        deliveriesCount: supplier.warehouseInbound.length,
        lastSuppliedAt:
          supplier.warehouseInbound.length > 0
            ? supplier.warehouseInbound.reduce((latest, row) =>
                row.deliveryDate > latest ? row.deliveryDate : latest,
              supplier.warehouseInbound[0].deliveryDate).toISOString()
            : null,
        lifetimePayments: supplier.warehouseInbound.reduce(
          (sum, row) => sum + Number(row.totalCost),
          0,
        ),
      })),
    };
  } catch (error) {
    console.error("[getSuppliersForManagement] Error:", error);
    return { success: false, error: "Failed to fetch suppliers", data: [] };
  }
}

export interface SupplierSupplyDetailsFilters {
  search?: string;
  warehouseId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export async function getSupplierSupplyDetails(
  supplierId: string,
  filters?: SupplierSupplyDetailsFilters,
) {
  try {
    const auth = await requirePermission("suppliers:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const page = filters?.page && filters.page > 0 ? filters.page : 1;
    const pageSize =
      filters?.pageSize && filters.pageSize > 0
        ? Math.min(filters.pageSize, 100)
        : 20;
    const skip = (page - 1) * pageSize;
    const fromDate = filters?.from ? new Date(filters.from) : undefined;
    const toDate = filters?.to ? new Date(filters.to) : undefined;

    const [supplier, rows, totalItems] = await Promise.all([
      db.supplier.findUnique({
        where: { id: supplierId },
        include: {
          warehouseInbound: {
            select: { totalCost: true, deliveryDate: true },
          },
        },
      }),
      db.warehouseInbound.findMany({
        where: {
          supplierId,
          ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(fromDate || toDate
            ? {
                deliveryDate: {
                  ...(fromDate ? { gte: fromDate } : {}),
                  ...(toDate ? { lte: toDate } : {}),
                },
              }
            : {}),
          ...(filters?.search
            ? {
                OR: [
                  {
                    warehouseItem: {
                      name: { contains: filters.search, mode: "insensitive" },
                    },
                  },
                  {
                    warehouseItem: {
                      sku: { contains: filters.search, mode: "insensitive" },
                    },
                  },
                  { invoiceNumber: { contains: filters.search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        include: {
          warehouse: { select: { id: true, name: true } },
          warehouseItem: {
            select: { id: true, name: true, sku: true, unit: true },
          },
        },
        orderBy: { deliveryDate: "desc" },
        skip,
        take: pageSize,
      }),
      db.warehouseInbound.count({
        where: {
          supplierId,
          ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
          ...(fromDate || toDate
            ? {
                deliveryDate: {
                  ...(fromDate ? { gte: fromDate } : {}),
                  ...(toDate ? { lte: toDate } : {}),
                },
              }
            : {}),
          ...(filters?.search
            ? {
                OR: [
                  {
                    warehouseItem: {
                      name: { contains: filters.search, mode: "insensitive" },
                    },
                  },
                  {
                    warehouseItem: {
                      sku: { contains: filters.search, mode: "insensitive" },
                    },
                  },
                  { invoiceNumber: { contains: filters.search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
      }),
    ]);

    if (!supplier || supplier.deletedAt) {
      return { success: false, error: "Supplier not found" };
    }

    const lifetimePayments = supplier.warehouseInbound.reduce(
      (sum, row) => sum + Number(row.totalCost),
      0,
    );
    const lastSuppliedAt =
      supplier.warehouseInbound.length > 0
        ? supplier.warehouseInbound.reduce((latest, row) =>
            row.deliveryDate > latest ? row.deliveryDate : latest,
          supplier.warehouseInbound[0].deliveryDate)
        : null;

    return {
      success: true,
      data: {
        supplier: {
          id: supplier.id,
          name: supplier.name,
          code: supplier.code,
          contactName: supplier.contactName,
          email: supplier.email,
          phone: supplier.phone,
          address: supplier.address,
          leadTime: supplier.leadTime,
          paymentMethod: supplier.paymentMethod,
          tags: supplier.tags,
          isActive: supplier.isActive,
          lifetimePayments,
          deliveriesCount: supplier.warehouseInbound.length,
          lastSuppliedAt: lastSuppliedAt ? lastSuppliedAt.toISOString() : null,
        },
        records: rows.map((row) => ({
          id: row.id,
          warehouseId: row.warehouseId,
          warehouseName: row.warehouse.name,
          itemId: row.warehouseItemId,
          itemName: row.warehouseItem.name,
          itemSku: row.warehouseItem.sku,
          unit: row.warehouseItem.unit,
          quantity: Number(row.quantity),
          unitCost: Number(row.unitCost),
          totalCost: Number(row.totalCost),
          invoiceNumber: row.invoiceNumber,
          notes: row.notes,
          deliveryDate: row.deliveryDate.toISOString(),
          createdAt: row.createdAt.toISOString(),
        })),
        pagination: {
          page,
          pageSize,
          totalItems,
          totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
        },
      },
    };
  } catch (error) {
    console.error("[getSupplierSupplyDetails] Error:", error);
    return { success: false, error: "Failed to fetch supplier details" };
  }
}

export async function getSupplierById(id: string) {
  try {
    const auth = await requirePermission("suppliers:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const supplier = await db.supplier.findUnique({
      where: { id },
      include: { warehouseInbound: true },
    });
    if (!supplier) return { success: false, error: "Supplier not found" };
    return {
      success: true,
      data: {
        ...supplier,
        lifetimePayments: supplier.warehouseInbound.reduce(
          (sum, row) => sum + Number(row.totalCost),
          0,
        ),
      },
    };
  } catch (error) {
    console.error("[getSupplierById] Error:", error);
    return { success: false, error: "Failed to fetch supplier" };
  }
}

export async function updateSupplier(input: UpdateSupplierInput) {
  try {
    const auth = await requirePermission("suppliers:edit");
    if (!auth.ok) return { success: false, error: auth.error };

    const { id, ...fields } = input;
    const supplier = await db.supplier.update({
      where: { id },
      data: {
        ...fields,
        specialization: fields.specialization || null,
        specialNotes: fields.specialNotes || null,
      },
    });
    revalidatePath("/dashboard/suppliers");
    revalidatePath("/dashboard/warehouse");
    return { success: true, data: supplier };
  } catch (error) {
    console.error("[updateSupplier] Error:", error);
    return { success: false, error: "Failed to update supplier" };
  }
}

export async function deleteSupplier(id: string) {
  try {
    const auth = await requirePermission("suppliers:delete");
    if (!auth.ok) return { success: false, error: auth.error };

    await db.supplier.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    revalidatePath("/dashboard/suppliers");
    return { success: true };
  } catch (error) {
    console.error("[deleteSupplier] Error:", error);
    return { success: false, error: "Failed to delete supplier" };
  }
}

// getInboundRecords removed - branches track warehouse transfers instead

export async function getOutboundRecords(
  branchId?: string,
  pagination?: PaginationParams
): Promise<PaginatedResult<Record<string, unknown>>> {
  try {
    const page = pagination?.page || 1;
    const pageSize = pagination?.pageSize || 20;
    const skip = (page - 1) * pageSize;
    const where = branchId ? { branchId } : {};

    const [records, totalItems] = await Promise.all([
      db.outboundStock.findMany({
        where,
        include: {
          item: { select: { name: true, sku: true } },
          branch: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
      }),
      db.outboundStock.count({ where }),
    ]);

    return {
      success: true,
      data: records.map(record => ({
        ...record,
        quantity: Number(record.quantity),
      })),
      pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    };
  } catch (error) {
    console.error("[getOutboundRecords] Error:", error);
    return { success: false, error: "Failed to fetch outbound records", data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } };
  }
}

export async function getTransferRecords(
  branchId?: string,
  pagination?: PaginationParams
): Promise<PaginatedResult<Record<string, unknown>>> {
  try {
    const page = pagination?.page || 1;
    const pageSize = pagination?.pageSize || 100;
    const skip = (page - 1) * pageSize;
    const where = branchId ? { 
      OR: [
        { fromBranchId: branchId },
        { toBranchId: branchId }
      ]
    } : {};

    const [records, totalItems] = await Promise.all([
      db.transferLog.findMany({
        where,
        include: {
          item: { select: { name: true, sku: true } },
          fromBranch: { select: { name: true } },
          toBranch: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: pageSize,
      }),
      db.transferLog.count({ where }),
    ]);

    return {
      success: true,
      data: records.map(record => ({
        ...record,
        quantity: Number(record.quantity),
        unitCost: Number(record.unitCost),
        totalCost: Number(record.totalCost),
      })),
      pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    };
  } catch (error) {
    console.error("[getTransferRecords] Error:", error);
    return { success: false, error: "Failed to fetch transfer records", data: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 } };
  }
}

export async function getDashboardLowStockItems(organizationId: string, limit = 20) {
  try {
    const rows = await db.$queryRaw<
      Array<{ name: string; currentStock: unknown; reorderPoint: unknown }>
    >`
      SELECT i.name, i."currentStock", i."reorderPoint"
      FROM inventory_item i
      INNER JOIN branch b ON b.id = i."branchId"
      WHERE b."organizationId" = ${organizationId}
        AND b."deletedAt" IS NULL
        AND i."deletedAt" IS NULL
        AND i."isActive" = true
        AND i."currentStock" <= i."reorderPoint"
      ORDER BY i."currentStock" ASC
      LIMIT ${limit}
    `;

    return {
      success: true,
      data: rows.map((item) => ({
        name: item.name,
        quantity: Number(item.currentStock),
        reorderLevel: Number(item.reorderPoint),
      })),
    };
  } catch (error) {
    console.error("[getDashboardLowStockItems] Error:", error);
    return { success: false, data: [] };
  }
}

export async function getLowStockItems() {
  try {
    const items = await db.inventoryItem.findMany({
      where: {
        deletedAt: null,
        isActive: true,
      },
      include: {
        branch: true,
        category: true,
      },
    });

    const lowStock = items.filter(
      (item) => Number(item.currentStock) <= Number(item.reorderPoint)
    );

    // Convert Decimal fields to plain numbers
    const convertedItems = lowStock.map((item) => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      categoryId: item.categoryId,
      category: item.category.name,
      unit: item.unit,
      unitCost: Number(item.unitCost),
      currentStock: Number(item.currentStock),
      minStock: Number(item.minStock),
      maxStock: Number(item.maxStock),
      reorderPoint: Number(item.reorderPoint),
      branchId: item.branchId,
      isActive: item.isActive,
      lastRestockDate: item.lastRestockDate,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      deletedAt: item.deletedAt,
      branch: item.branch,
    }));

    return { success: true, data: convertedItems };
  } catch (error) {
    console.error("[getLowStockItems] Error:", error);
    return { success: false, error: "Failed to fetch low stock items", data: [] };
  }
}
