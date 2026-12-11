"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { BusinessMode, SubscriptionTier } from "@/lib/generated/prisma/client";
import { seedOrgRolePermissions } from "@/lib/permissions/seed";
import { serializeBranchScalarsForClient } from "@/lib/branches/serialize-client";
import { normalizeBusinessMode } from "@/lib/business-mode";
import { getRequestSession, resolveOrganizationIdForSession } from "@/lib/permissions/require";
import { isPlatformAdminRole, ORG_OWNER_ROLE } from "@/lib/tenant/roles";
import { runAsSystem } from "@/lib/tenant/context";

interface OnboardingInput {
  organization: {
    name: string;
    businessMode?: BusinessMode | string;
    tableManagementEnabled?: boolean;
    storeLogoUrl?: string;
  };
  branch: {
    name: string;
    code: string;
    address: string;
    city: string;
    phone?: string;
    email?: string;
  };
}

export async function completeOnboarding(input: OnboardingInput) {
  try {
    const session = await getRequestSession();
    if (!session?.user?.id) {
      return { success: false, error: "Unauthorized" };
    }
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, role: true, organizationId: true },
    });
    if (!user) {
      return { success: false, error: "Unauthorized" };
    }
    if (isPlatformAdminRole(user.role)) {
      return { success: false, error: "Platform admins create organizations from the platform console" };
    }
    if (user.organizationId) {
      return { success: false, error: "Organization already exists" };
    }

    const businessMode = normalizeBusinessMode(input.organization.businessMode);
    const tableManagementEnabled =
      businessMode === "RESTAURANT"
        ? (input.organization.tableManagementEnabled ?? false)
        : false;

    // Create organization and first branch in a transaction
    const result = await runAsSystem(() => db.$transaction(async (tx) => {
      // Create organization
      const organization = await tx.organization.create({
        data: {
          name: input.organization.name,
          tier: "FREE" as SubscriptionTier,
          status: "ACTIVE",
          businessMode,
          maxBranches: 1,
          maxUsers: 2,
          maxMenuItems: 50,
          tableManagementEnabled,
          storeLogoUrl: input.organization.storeLogoUrl || null,
        },
      });

      // Create first branch
      const branch = await tx.branch.create({
        data: {
          name: input.branch.name,
          code: input.branch.code,
          address: input.branch.address,
          city: input.branch.city,
          phone: input.branch.phone || null,
          email: input.branch.email || null,
          isActive: true,
          tableServiceEnabled: false,
          taxRate: 12.5, // Default tax rate
          organizationId: organization.id, // Link to organization
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { organizationId: organization.id, role: ORG_OWNER_ROLE, branchId: branch.id },
      });

      await seedOrgRolePermissions(tx, organization.id);

      return { organization, branch };
    }));

    revalidatePath("/dashboard");
    revalidatePath("/onboarding");

    // Serialize Decimal fields for client components
    return {
      success: true,
      data: {
        organization: result.organization,
        branch: serializeBranchScalarsForClient(result.branch),
      },
    };
  } catch (error) {
    console.error("[completeOnboarding] Error:", error);
    return {
      success: false,
      error: "Failed to complete onboarding. Please try again.",
    };
  }
}

export async function checkOnboardingStatus() {
  try {
    const session = await getRequestSession();
    if (!session?.user?.id) {
      return { success: false, error: "Unauthorized" };
    }
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { role: true, organizationId: true },
    });
    const isPlatformAdmin = isPlatformAdminRole(user?.role);
    const organizationId = await resolveOrganizationIdForSession(session.user.id);
    return {
      success: true,
      data: {
        completed: Boolean(organizationId),
        organizationId: organizationId ?? undefined,
        isPlatformAdmin,
      },
    };
  } catch (error) {
    console.error("[checkOnboardingStatus] Error:", error);
    return {
      success: false,
      error: "Failed to check onboarding status",
    };
  }
}
