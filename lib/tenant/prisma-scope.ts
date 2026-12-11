import type { PrismaClient } from "@/lib/generated/prisma";
import { baseDb } from "@/lib/db-base";
import { getTenantState } from "@/lib/tenant/context";

type Where = Record<string, unknown>;

type ModelScope = {
  /** Filter that limits rows to one organization. */
  where: (organizationId: string) => Where;
  /** Model has its own `organizationId` column (validated and auto-filled on create). */
  orgColumn?: boolean;
  /** Scalar FK columns pointing at Branch that must belong to the organization. */
  branchFields?: string[];
  /** Scalar FK columns pointing at Warehouse that must belong to the organization. */
  warehouseFields?: string[];
};

/** Matches no organization. Used when a request has no resolvable tenant. */
export const DENY_ORGANIZATION_ID = "__no_tenant__";

const byOrg = (o: string): Where => ({ organizationId: o });
const byBranch = (o: string): Where => ({ branch: { organizationId: o } });
const byWarehouse = (o: string): Where => ({ warehouse: { organizationId: o } });
const byOrder = (o: string): Where => ({ order: { branch: { organizationId: o } } });
const byMenuItem = (o: string): Where => ({ menuItem: { organizationId: o } });

const orgModel: ModelScope = { where: byOrg, orgColumn: true };
const branchModel: ModelScope = { where: byBranch, branchFields: ["branchId"] };
const warehouseModel: ModelScope = { where: byWarehouse, warehouseFields: ["warehouseId"] };

/**
 * Organization-owned models and how to scope them. Models not listed here
 * (User, Session, Account, Verification, Organization, chat, WhatsApp,
 * SubscriptionPayment, PosOfflineMutation) are global or scoped explicitly.
 */
export const TENANT_SCOPES: Record<string, ModelScope> = {
  Branch: orgModel,
  StaffJobRole: orgModel,
  MenuItem: orgModel,
  Category: orgModel,
  Supplier: orgModel,
  Customer: orgModel,
  ApiKey: { ...orgModel, branchFields: ["branchId"] },
  Alert: { ...orgModel, branchFields: ["branchId"] },
  AuditLog: orgModel,
  OrgRolePermission: orgModel,
  InventoryCategoryMaster: orgModel,
  Subscription: orgModel,
  Warehouse: orgModel,
  PlatformFeeEntry: { ...orgModel, branchFields: ["branchId"] },
  PlatformFeeSettlement: orgModel,

  TaxConfig: branchModel,
  BranchPrinter: branchModel,
  PrintHub: branchModel,
  PrintJob: branchModel,
  Staff: branchModel,
  StaffSchedule: branchModel,
  MenuItemBranch: branchModel,
  Sale: branchModel,
  Transaction: branchModel,
  PosTerminal: branchModel,
  OperatingExpense: branchModel,
  InventoryStockCount: branchModel,
  StockReconciliationSession: branchModel,
  InventoryItem: branchModel,
  InboundStock: branchModel,
  OutboundStock: branchModel,
  WasteLog: branchModel,
  PosOrder: branchModel,
  KitchenStation: branchModel,
  ManualEntryBatch: branchModel,
  Target: branchModel,
  Order: branchModel,
  DiningSection: branchModel,
  DiningTable: branchModel,
  TableSession: branchModel,
  TransferLog: {
    where: (o) => ({ fromBranch: { organizationId: o } }),
    branchFields: ["fromBranchId", "toBranchId"],
  },
  BranchWarehouseTransfer: {
    where: (o) => ({ fromBranch: { organizationId: o } }),
    branchFields: ["fromBranchId"],
    warehouseFields: ["toWarehouseId"],
  },

  WarehouseInventoryItem: warehouseModel,
  ProductionRecipe: warehouseModel,
  ProductionBatch: warehouseModel,
  WarehouseWasteLog: warehouseModel,
  WarehouseOutboundLog: warehouseModel,
  WarehouseInbound: warehouseModel,
  WarehouseBranchTransfer: { ...warehouseModel, branchFields: ["toBranchId"] },
  WarehouseTransfer: { where: (o) => ({ warehouseItem: { warehouse: { organizationId: o } } }) },
  ProductionRecipeLine: { where: (o) => ({ recipe: { warehouse: { organizationId: o } } }) },
  ProductionBatchConsumption: { where: (o) => ({ batch: { warehouse: { organizationId: o } } }) },

  SaleItem: { where: (o) => ({ sale: { branch: { organizationId: o } } }) },
  SaleItemSelection: { where: (o) => ({ saleItem: { sale: { branch: { organizationId: o } } } }) },
  PosOrderItem: { where: byOrder },
  KitchenTicket: { where: byOrder },
  KitchenItem: { where: (o) => ({ ticket: { order: { branch: { organizationId: o } } } }) },
  ManualEntryLine: { where: (o) => ({ batch: { branch: { organizationId: o } } }) },
  OrderItem: { where: byOrder },
  OrderItemSelection: { where: (o) => ({ orderItem: { order: { branch: { organizationId: o } } } }) },
  DeliveryRequest: { where: byOrder },
  Payment: { where: byOrder },
  OrderNotification: { where: byOrder },
  Receipt: { where: byOrder },

  MenuItemOptionGroup: { where: byMenuItem },
  MenuItemIngredient: { where: byMenuItem },
  MenuItemOption: { where: (o) => ({ group: { menuItem: { organizationId: o } } }) },
  MenuItemOptionIngredient: {
    where: (o) => ({ menuItemOption: { group: { menuItem: { organizationId: o } } } }),
  },
};

const FILTER_OPERATIONS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "updateMany",
  "updateManyAndReturn",
  "deleteMany",
]);

const UNIQUE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "update",
  "delete",
  "upsert",
]);

const CREATE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn"]);

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantScopeError";
  }
}

function toArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** AND the scope into a where clause, keeping unique fields at the top level. */
export function mergeWhere(where: Where | undefined, scope: Where): Where {
  if (!where) return { AND: [scope] };
  return { ...where, AND: [...toArray(where.AND), scope] };
}

async function branchIdsBelongToOrg(organizationId: string, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  const count = await baseDb.branch.count({ where: { id: { in: ids }, organizationId } });
  return count === ids.length;
}

async function warehouseIdsBelongToOrg(organizationId: string, ids: string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  const count = await baseDb.warehouse.count({ where: { id: { in: ids }, organizationId } });
  return count === ids.length;
}

function collectStrings(rows: Where[], fields: string[] | undefined): string[] {
  if (!fields) return [];
  const out = new Set<string>();
  for (const row of rows) {
    for (const field of fields) {
      const value = row[field];
      if (typeof value === "string" && value) out.add(value);
    }
  }
  return [...out];
}

/**
 * Validate (and for org-column models, fill) write payloads so rows can't be
 * written into another organization.
 */
async function guardWriteData(
  model: string,
  scope: ModelScope,
  organizationId: string,
  data: unknown,
  { fillOrg }: { fillOrg: boolean },
): Promise<unknown> {
  const rows = toArray(data).filter((r): r is Where => Boolean(r) && typeof r === "object");
  if (rows.length === 0) return data;

  if (scope.orgColumn) {
    for (const row of rows) {
      const value = row.organizationId;
      if (value !== undefined && value !== organizationId) {
        throw new TenantScopeError(`${model}: organization mismatch`);
      }
      if (fillOrg && value === undefined && row.organization === undefined) {
        row.organizationId = organizationId;
      }
    }
  }

  const branchIds = collectStrings(rows, scope.branchFields);
  if (!(await branchIdsBelongToOrg(organizationId, branchIds))) {
    throw new TenantScopeError(`${model}: branch not found`);
  }
  const warehouseIds = collectStrings(rows, scope.warehouseFields);
  if (!(await warehouseIdsBelongToOrg(organizationId, warehouseIds))) {
    throw new TenantScopeError(`${model}: warehouse not found`);
  }

  return data;
}

/** System-mode creates: fill organizationId from the row's branch when omitted. */
async function fillOrgFromBranch(scope: ModelScope, data: unknown): Promise<void> {
  if (!scope.orgColumn || !scope.branchFields?.length) return;
  const rows = toArray(data).filter((r): r is Where => Boolean(r) && typeof r === "object");
  for (const row of rows) {
    if (row.organizationId !== undefined || row.organization !== undefined) continue;
    const branchId = scope.branchFields.map((f) => row[f]).find((v): v is string => typeof v === "string");
    if (!branchId) continue;
    const branch = await baseDb.branch.findUnique({
      where: { id: branchId },
      select: { organizationId: true },
    });
    if (branch?.organizationId) row.organizationId = branch.organizationId;
  }
}

type QueryArgs = Record<string, unknown> & { where?: Where; data?: unknown; create?: unknown; update?: unknown };

/** Prisma client that filters organization-owned tables by the current tenant. */
export function withTenantScope(client: PrismaClient) {
  return client.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scope = TENANT_SCOPES[model];
          if (!scope) return query(args);

          const state = await getTenantState();
          if (state.mode === "system") {
            if (CREATE_OPERATIONS.has(operation)) {
              await fillOrgFromBranch(scope, (args as QueryArgs).data);
            } else if (operation === "upsert") {
              await fillOrgFromBranch(scope, (args as QueryArgs).create);
            }
            return query(args);
          }

          const isWrite =
            CREATE_OPERATIONS.has(operation) ||
            operation === "update" ||
            operation === "updateMany" ||
            operation === "updateManyAndReturn" ||
            operation === "upsert" ||
            operation === "delete" ||
            operation === "deleteMany";

          if (state.mode === "deny" && isWrite) {
            throw new TenantScopeError(`${model}.${operation}: no organization for this request`);
          }

          const organizationId =
            state.mode === "tenant" ? state.organizationId : DENY_ORGANIZATION_ID;
          const filter = scope.where(organizationId);
          const next = { ...(args as QueryArgs) };

          if (FILTER_OPERATIONS.has(operation)) {
            next.where = mergeWhere(next.where, filter);
          } else if (UNIQUE_OPERATIONS.has(operation)) {
            next.where = mergeWhere(next.where, filter);
          }

          if (CREATE_OPERATIONS.has(operation)) {
            next.data = await guardWriteData(model, scope, organizationId, next.data, { fillOrg: true });
          } else if (operation === "update" || operation === "updateMany" || operation === "updateManyAndReturn") {
            next.data = await guardWriteData(model, scope, organizationId, next.data, { fillOrg: false });
          } else if (operation === "upsert") {
            next.create = await guardWriteData(model, scope, organizationId, next.create, { fillOrg: true });
            next.update = await guardWriteData(model, scope, organizationId, next.update, { fillOrg: false });
          }

          return query(next as typeof args);
        },
      },
    },
  });
}

export type TenantScopedClient = ReturnType<typeof withTenantScope>;
