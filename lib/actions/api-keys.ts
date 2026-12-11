"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { randomBytes } from "crypto";
import { assertBranchInOrg, requirePermission } from "@/lib/permissions/require";

export type ApiScope = 
  | "menu:read"
  | "menu:write"
  | "branches:read"
  | "categories:read"
  | "inventory:read"
  | "sales:read";

export interface CreateApiKeyInput {
  name: string;
  scopes: ApiScope[];
  branchId?: string;
}

export interface UpdateApiKeyInput {
  id: string;
  name?: string;
  scopes?: ApiScope[];
  isActive?: boolean;
}

/**
 * Generate a secure API key
 */
function generateApiKey(): string {
  const prefix = "dtx_";
  const randomPart = randomBytes(32).toString("base64url");
  return `${prefix}${randomPart}`;
}

export async function createApiKey(input: CreateApiKeyInput) {
  try {
    const auth = await requirePermission("api-keys:manage");
    if (!auth.ok) return { success: false, error: auth.error };

    const branchError = await assertBranchInOrg(auth.ctx, input.branchId);
    if (branchError) return { success: false, error: branchError };

    const key = generateApiKey();
    const scopesString = input.scopes.join(",");

    const apiKey = await db.apiKey.create({
      data: {
        key,
        name: input.name,
        scopes: scopesString,
        organizationId: auth.ctx.organizationId,
        branchId: input.branchId || null,
        isActive: true,
        createdBy: auth.ctx.user.id,
      },
    });

    revalidatePath("/dashboard/api-keys");
    return { success: true, data: apiKey };
  } catch (error) {
    console.error("[createApiKey] Error:", error);
    return { success: false, error: "Failed to create API key" };
  }
}

export async function updateApiKey(input: UpdateApiKeyInput) {
  try {
    const auth = await requirePermission("api-keys:manage");
    if (!auth.ok) return { success: false, error: auth.error };

    const updateData: {
      name?: string;
      scopes?: string;
      isActive?: boolean;
    } = {};
    if (input.name) updateData.name = input.name;
    if (input.scopes) updateData.scopes = input.scopes.join(",");
    if (input.isActive !== undefined) updateData.isActive = input.isActive;

    const result = await db.apiKey.updateMany({
      where: { id: input.id, organizationId: auth.ctx.organizationId },
      data: updateData,
    });
    if (result.count === 0) return { success: false, error: "API key not found" };
    const apiKey = await db.apiKey.findUnique({ where: { id: input.id } });

    revalidatePath("/dashboard/api-keys");
    return { success: true, data: apiKey };
  } catch (error) {
    console.error("[updateApiKey] Error:", error);
    return { success: false, error: "Failed to update API key" };
  }
}

export async function deleteApiKey(id: string) {
  try {
    const auth = await requirePermission("api-keys:manage");
    if (!auth.ok) return { success: false, error: auth.error };

    const result = await db.apiKey.deleteMany({
      where: { id, organizationId: auth.ctx.organizationId },
    });
    if (result.count === 0) return { success: false, error: "API key not found" };

    revalidatePath("/dashboard/api-keys");
    return { success: true };
  } catch (error) {
    console.error("[deleteApiKey] Error:", error);
    return { success: false, error: "Failed to delete API key" };
  }
}

export async function getApiKeys(branchId?: string) {
  try {
    const auth = await requirePermission("api-keys:view");
    if (!auth.ok) return { success: false, error: auth.error, data: [] };

    const apiKeys = await db.apiKey.findMany({
      where: {
        organizationId: auth.ctx.organizationId,
        ...(branchId && { branchId }),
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
      orderBy: { createdAt: "desc" },
    });

    return {
      success: true,
      data: apiKeys.map((key) => ({
        ...key,
        scopes: key.scopes.split(",").filter(Boolean),
      })),
    };
  } catch (error) {
    console.error("[getApiKeys] Error:", error);
    return { success: false, error: "Failed to fetch API keys", data: [] };
  }
}

export async function getApiKeyById(id: string) {
  try {
    const auth = await requirePermission("api-keys:view");
    if (!auth.ok) return { success: false, error: auth.error };

    const apiKey = await db.apiKey.findFirst({
      where: { id, organizationId: auth.ctx.organizationId },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    if (!apiKey) {
      return { success: false, error: "API key not found" };
    }

    return {
      success: true,
      data: {
        ...apiKey,
        scopes: apiKey.scopes.split(",").filter(Boolean),
      },
    };
  } catch (error) {
    console.error("[getApiKeyById] Error:", error);
    return { success: false, error: "Failed to fetch API key" };
  }
}
