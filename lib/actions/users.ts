"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { Role } from "@/lib/generated/prisma/client";
import bcrypt from "bcryptjs";
import {
  assertBranchInOrg,
  requirePermission,
  type PermissionContext,
} from "@/lib/permissions/require";
import {
  decodeCredentialPassword,
  encodeCredentialPassword,
  isValidFourDigitPin,
} from "@/lib/auth/credential-password";
import { canAssignRole, canEditUserWithRole, PLATFORM_ROLE } from "@/lib/tenant/roles";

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

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: Role;
  branchId?: string;
  assignedWarehouseId?: string;
  phoneNumber?: string;
  pin?: string;
  isActive: boolean;
}

export interface UpdateUserInput {
  id: string;
  name?: string;
  email?: string;
  role?: Role;
  branchId?: string;
  assignedWarehouseId?: string | null;
  phoneNumber?: string;
  pin?: string;
  clearPin?: boolean;
  isActive?: boolean;
}

const ROLE_ASSIGN_ERROR = "You can't assign that role";
const ROLE_EDIT_ERROR = "You can't edit a user with that role";

async function assertWarehouseInOrg(
  ctx: Pick<PermissionContext, "organizationId">,
  warehouseId: string | null | undefined,
): Promise<string | null> {
  if (!warehouseId) return null;
  const warehouse = await db.warehouse.findFirst({
    where: { id: warehouseId, organizationId: ctx.organizationId },
    select: { id: true },
  });
  return warehouse ? null : "Warehouse not found";
}

/** User in the caller's organization (platform staff are never returned). */
async function findOrgUser(ctx: PermissionContext, id: string) {
  return db.user.findFirst({
    where: { id, organizationId: ctx.organizationId, role: { not: PLATFORM_ROLE } },
    select: { id: true, role: true, pinHash: true, branchId: true, assignedWarehouseId: true },
  });
}

export async function createUser(input: CreateUserInput) {
  try {
    const auth = await requirePermission("users:create");
    if (!auth.ok) return { success: false, error: auth.error };

    if (!canAssignRole(auth.ctx.user.role, input.role)) {
      return { success: false, error: ROLE_ASSIGN_ERROR };
    }

    const [org, seatsUsed] = await Promise.all([
      db.organization.findUnique({
        where: { id: auth.ctx.organizationId },
        select: { maxUsers: true },
      }),
      db.user.count({
        where: {
          organizationId: auth.ctx.organizationId,
          deletedAt: null,
          role: { not: PLATFORM_ROLE },
        },
      }),
    ]);
    if (org && seatsUsed >= org.maxUsers) {
      return { success: false, error: `User limit reached (${seatsUsed}/${org.maxUsers})` };
    }

    const branchError = await assertBranchInOrg(auth.ctx, input.branchId);
    if (branchError) return { success: false, error: branchError };
    const warehouseError = await assertWarehouseInOrg(auth.ctx, input.assignedWarehouseId);
    if (warehouseError) return { success: false, error: warehouseError };

    // Check if email already exists
    const existing = await db.user.findUnique({
      where: { email: input.email },
    });

    if (existing) {
      return { success: false, error: "Email already in use" };
    }

    const pin = input.pin?.trim();
    if (pin && !isValidFourDigitPin(pin)) {
      return { success: false, error: "PIN must be exactly 4 digits" };
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(input.password, 10);
    const pinHash = pin ? await bcrypt.hash(pin, 10) : null;

    // Create user
    const user = await db.user.create({
      data: {
        name: input.name,
        email: input.email,
        role: input.role,
        branchId: input.branchId,
        assignedWarehouseId: input.assignedWarehouseId,
        organizationId: auth.ctx.organizationId,
        phoneNumber: input.phoneNumber,
        pinHash,
        isActive: input.isActive,
        emailVerified: false,
      },
    });

    // Create account with password
    await db.account.create({
      data: {
        accountId: user.id,
        providerId: "credential",
        userId: user.id,
        password: encodeCredentialPassword({ passwordHash: hashedPassword, pinHash }),
      },
    });

    revalidatePath("/dashboard/users");
    return { success: true, data: user };
  } catch (error) {
    console.error("[createUser] Error:", error);
    return { success: false, error: "Failed to create user" };
  }
}

export async function updateUser(input: UpdateUserInput) {
  try {
    const auth = await requirePermission("users:edit");
    if (!auth.ok) return { success: false, error: auth.error };

    const existingUser = await findOrgUser(auth.ctx, input.id);
    if (!existingUser) {
      return { success: false, error: "User not found" };
    }

    if (!canEditUserWithRole(auth.ctx.user.role, existingUser.role)) {
      return { success: false, error: ROLE_EDIT_ERROR };
    }
    if (input.role !== undefined && !canAssignRole(auth.ctx.user.role, input.role)) {
      return { success: false, error: ROLE_ASSIGN_ERROR };
    }

    const { id, branchId, assignedWarehouseId, pin, clearPin, ...rest } = input;
    const data: Record<string, unknown> = { ...rest };

    if (branchId !== undefined) {
      const branchError = await assertBranchInOrg(auth.ctx, branchId);
      if (branchError) return { success: false, error: branchError };
      data.branchId = branchId;
    }
    if (assignedWarehouseId !== undefined) {
      const warehouseError = await assertWarehouseInOrg(auth.ctx, assignedWarehouseId);
      if (warehouseError) return { success: false, error: warehouseError };
      data.assignedWarehouseId = assignedWarehouseId;
    }

    if (pin !== undefined && clearPin) {
      return { success: false, error: "Provide a PIN or clear PIN, not both" };
    }

    const trimmedPin = pin?.trim();
    if (trimmedPin && !isValidFourDigitPin(trimmedPin)) {
      return { success: false, error: "PIN must be exactly 4 digits" };
    }

    if (trimmedPin !== undefined || clearPin) {
      const nextPinHash = trimmedPin ? await bcrypt.hash(trimmedPin, 10) : null;
      data.pinHash = clearPin ? null : nextPinHash;

      const account = await db.account.findFirst({
        where: { userId: id, providerId: "credential" },
        select: { id: true, password: true },
      });
      if (account?.password) {
        const parsed = decodeCredentialPassword(account.password);
        const passwordHash = parsed?.passwordHash ?? account.password;
        await db.account.update({
          where: { id: account.id },
          data: {
            password: encodeCredentialPassword({
              passwordHash,
              pinHash: clearPin ? null : nextPinHash,
            }),
          },
        });
      }
    }

    const user = await db.user.update({
      where: { id },
      data: data as Parameters<typeof db.user.update>[0]["data"],
    });

    revalidatePath("/dashboard/users");
    return { success: true, data: user };
  } catch (error) {
    console.error("[updateUser] Error:", error);
    return { success: false, error: "Failed to update user" };
  }
}

export async function deleteUser(id: string) {
  try {
    const auth = await requirePermission("users:delete");
    if (!auth.ok) return { success: false, error: auth.error };

    const existingUser = await findOrgUser(auth.ctx, id);
    if (!existingUser) return { success: false, error: "User not found" };
    if (!canEditUserWithRole(auth.ctx.user.role, existingUser.role)) {
      return { success: false, error: ROLE_EDIT_ERROR };
    }
    if (existingUser.id === auth.ctx.user.id) {
      return { success: false, error: "You can't delete your own account" };
    }

    await db.user.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    revalidatePath("/dashboard/users");
    return { success: true };
  } catch (error) {
    console.error("[deleteUser] Error:", error);
    return { success: false, error: "Failed to delete user" };
  }
}

export async function getUsers(
  pagination?: PaginationParams & {
    search?: string;
    role?: string;
    isActive?: boolean;
  }
): Promise<PaginatedResult<any>> {
  try {
    const auth = await requirePermission("users:view");
    if (!auth.ok) {
      return {
        success: false,
        error: auth.error,
        data: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      };
    }

    const page = pagination?.page || 1;
    const pageSize = pagination?.pageSize || 20;
    const skip = (page - 1) * pageSize;

    const where: Record<string, unknown> = {
      deletedAt: null,
      organizationId: auth.ctx.organizationId,
      role: { not: PLATFORM_ROLE },
    };

    if (pagination?.search?.trim()) {
      const term = pagination.search.trim();
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { email: { contains: term, mode: "insensitive" } },
      ];
    }
    if (pagination?.role && pagination.role !== PLATFORM_ROLE) {
      where.role = pagination.role;
    }
    if (pagination?.isActive !== undefined) {
      where.isActive = pagination.isActive;
    }

    const [users, totalItems] = await Promise.all([
      db.user.findMany({
        where,
        include: {
          branch: true,
        },
        orderBy: { name: "asc" },
        skip,
        take: pageSize,
      }),
      db.user.count({ where }),
    ]);

    const formattedUsers = users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      branchName: user.branch?.name || null,
      assignedWarehouseId: user.assignedWarehouseId,
      isActive: user.isActive,
      createdAt: user.createdAt,
    }));

    return {
      success: true,
      data: formattedUsers,
      pagination: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) },
    };
  } catch (error) {
    console.error("[getUsers] Error:", error);
    return {
      success: false,
      error: "Failed to fetch users",
      data: [],
      pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
    };
  }
}

export async function getUsersByBranch(branchId: string) {
  try {
    const auth = await requirePermission("users:view");
    if (!auth.ok) return { success: false, error: auth.error, data: [] };

    const users = await db.user.findMany({
      where: {
        deletedAt: null,
        branchId: branchId,
        organizationId: auth.ctx.organizationId,
        role: { not: PLATFORM_ROLE },
        isActive: true
      },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const formattedUsers = users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      branchName: user.branch?.name || null,
      isActive: user.isActive,
      createdAt: user.createdAt,
    }));

    return { success: true, data: formattedUsers };
  } catch (error) {
    console.error("[getUsersByBranch] Error:", error);
    return { success: false, error: "Failed to fetch users for branch", data: [] };
  }
}

export async function getUserById(id: string) {
  try {
    const auth = await requirePermission("users:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const user = await db.user.findFirst({
      where: { id, organizationId: auth.ctx.organizationId, role: { not: PLATFORM_ROLE } },
      include: {
        branch: true,
      },
    });
    return { success: true, data: user };
  } catch (error) {
    console.error("[getUserById] Error:", error);
    return { success: false, error: "Failed to fetch user" };
  }
}

export async function toggleUserActive(id: string) {
  try {
    const auth = await requirePermission("users:edit");
    if (!auth.ok) return { success: false, error: auth.error };

    const user = await db.user.findFirst({
      where: { id, organizationId: auth.ctx.organizationId, role: { not: PLATFORM_ROLE } },
    });
    if (!user) {
      return { success: false, error: "User not found" };
    }
    if (!canEditUserWithRole(auth.ctx.user.role, user.role)) {
      return { success: false, error: ROLE_EDIT_ERROR };
    }

    const updated = await db.user.update({
      where: { id },
      data: { isActive: !user.isActive },
    });

    revalidatePath("/dashboard/users");
    return { success: true, data: updated };
  } catch (error) {
    console.error("[toggleUserActive] Error:", error);
    return { success: false, error: "Failed to toggle user status" };
  }
}

export async function resetUserPassword(id: string, newPassword: string) {
  try {
    const auth = await requirePermission("users:edit");
    if (!auth.ok) return { success: false, error: auth.error };

    const user = await findOrgUser(auth.ctx, id);
    if (!user) return { success: false, error: "User not found" };
    if (!canEditUserWithRole(auth.ctx.user.role, user.role)) {
      return { success: false, error: ROLE_EDIT_ERROR };
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await db.account.updateMany({
      where: { userId: id, providerId: "credential" },
      data: {
        password: encodeCredentialPassword({
          passwordHash: hashedPassword,
          pinHash: user.pinHash ?? null,
        }),
      },
    });

    return { success: true };
  } catch (error) {
    console.error("[resetUserPassword] Error:", error);
    return { success: false, error: "Failed to reset password" };
  }
}
