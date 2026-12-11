"use server";

import { syncOrgPrintHubsSafely } from "@/lib/print-hub/sync";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { baseDb } from "@/lib/db-base";
import { auth } from "@/lib/auth";
import {
  BusinessMode,
  SubscriptionStatus,
  SubscriptionTier,
} from "@/lib/generated/prisma/client";
import { encodeCredentialPassword } from "@/lib/auth/credential-password";
import { normalizeBusinessMode } from "@/lib/business-mode";
import { getRequestSession } from "@/lib/permissions/require";
import { seedOrgRolePermissions } from "@/lib/permissions/seed";
import { createAuditLog } from "@/lib/services/audit";
import { runAsSystem } from "@/lib/tenant/context";
import { isValidStoreSlug } from "@/lib/tenant/host";
import { requirePlatformAdmin } from "@/lib/tenant/platform-auth";
import { ORG_OWNER_ROLE, PLATFORM_ROLE } from "@/lib/tenant/roles";
import { getTierLimits } from "@/lib/tier-config";
import { parseBillingPeriod } from "@/lib/platform-fees/billable";
import { settlePlatformFeePeriod } from "@/lib/platform-fees/settle";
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

type ActionResult<T = undefined> =
  | ({ success: true } & (T extends undefined ? object : { data: T }))
  | { success: false; error: string };

export type PlatformOrganizationRow = {
  id: string;
  name: string;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  businessMode: BusinessMode;
  storeSlug: string | null;
  customDomain: string | null;
  customDomainVerified: boolean;
  storefrontPlatformEnabled: boolean;
  suspended: boolean;
  suspendedReason: string | null;
  maxBranches: number;
  maxUsers: number;
  userCount: number;
  branchCount: number;
  ownerEmails: string[];
  createdAt: string;
};

export type PlatformOrganizationDetail = PlatformOrganizationRow & {
  maxMenuItems: number | null;
  onlineOrderingEnabled: boolean;
  trialEndsAt: string | null;
  subscriptionEndsAt: string | null;
  branches: { id: string; name: string; code: string; city: string; isActive: boolean }[];
  owners: { id: string; name: string; email: string; isActive: boolean }[];
};

const orgRowSelect = {
  id: true,
  name: true,
  tier: true,
  status: true,
  businessMode: true,
  storeSlug: true,
  customDomain: true,
  customDomainVerifiedAt: true,
  storefrontPlatformEnabled: true,
  suspendedAt: true,
  suspendedReason: true,
  maxBranches: true,
  maxUsers: true,
  createdAt: true,
  users: {
    where: { role: ORG_OWNER_ROLE, deletedAt: null },
    select: { email: true },
    take: 3,
  },
  _count: {
    select: {
      users: { where: { deletedAt: null, role: { not: PLATFORM_ROLE } } },
      branches: { where: { deletedAt: null } },
    },
  },
} as const;

type OrgRowRecord = {
  id: string;
  name: string;
  tier: SubscriptionTier;
  status: SubscriptionStatus;
  businessMode: BusinessMode;
  storeSlug: string | null;
  customDomain: string | null;
  customDomainVerifiedAt: Date | null;
  storefrontPlatformEnabled: boolean;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  maxBranches: number;
  maxUsers: number;
  createdAt: Date;
  users: { email: string }[];
  _count: { users: number; branches: number };
};

function toRow(org: OrgRowRecord): PlatformOrganizationRow {
  return {
    id: org.id,
    name: org.name,
    tier: org.tier,
    status: org.status,
    businessMode: org.businessMode,
    storeSlug: org.storeSlug,
    customDomain: org.customDomain,
    customDomainVerified: Boolean(org.customDomainVerifiedAt),
    storefrontPlatformEnabled: org.storefrontPlatformEnabled,
    suspended: Boolean(org.suspendedAt),
    suspendedReason: org.suspendedReason,
    maxBranches: org.maxBranches,
    maxUsers: org.maxUsers,
    userCount: org._count.users,
    branchCount: org._count.branches,
    ownerEmails: org.users.map((u) => u.email),
    createdAt: org.createdAt.toISOString(),
  };
}

async function auditPlatform(
  actorId: string,
  organizationId: string,
  action: "CREATE" | "UPDATE",
  newValues: Record<string, unknown>,
  oldValues?: Record<string, unknown>,
) {
  await runAsSystem(() =>
    createAuditLog({
      action,
      entityType: "Organization",
      entityId: organizationId,
      organizationId,
      userId: actorId,
      oldValues,
      newValues: { ...newValues, actorIsPlatform: true },
    }),
  );
}

function revalidatePlatform(organizationId?: string) {
  revalidatePath("/platform");
  if (organizationId) revalidatePath(`/platform/orgs/${organizationId}`);
}

export async function listPlatformOrganizations(input?: {
  search?: string;
}): Promise<ActionResult<PlatformOrganizationRow[]>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const term = input?.search?.trim();
  const orgs = await runAsSystem(() =>
    db.organization.findMany({
      where: term
        ? {
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { storeSlug: { contains: term, mode: "insensitive" } },
              { customDomain: { contains: term, mode: "insensitive" } },
              { users: { some: { email: { contains: term, mode: "insensitive" } } } },
            ],
          }
        : undefined,
      select: orgRowSelect,
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  );

  return { success: true, data: orgs.map(toRow) };
}

export async function getPlatformOrganization(
  id: string,
): Promise<ActionResult<PlatformOrganizationDetail>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const org = await runAsSystem(() =>
    db.organization.findUnique({
      where: { id },
      select: {
        ...orgRowSelect,
        maxMenuItems: true,
        onlineOrderingEnabled: true,
        trialEndsAt: true,
        subscriptionEndsAt: true,
        branches: {
          where: { deletedAt: null },
          select: { id: true, name: true, code: true, city: true, isActive: true },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
  );
  if (!org) return { success: false, error: "Organization not found" };

  const owners = await db.user.findMany({
    where: { organizationId: id, role: ORG_OWNER_ROLE, deletedAt: null },
    select: { id: true, name: true, email: true, isActive: true },
    orderBy: { createdAt: "asc" },
  });

  return {
    success: true,
    data: {
      ...toRow(org),
      maxMenuItems: org.maxMenuItems,
      onlineOrderingEnabled: org.onlineOrderingEnabled,
      trialEndsAt: org.trialEndsAt?.toISOString() ?? null,
      subscriptionEndsAt: org.subscriptionEndsAt?.toISOString() ?? null,
      branches: org.branches,
      owners,
    },
  };
}

export interface CreatePlatformOrganizationInput {
  name: string;
  tier?: SubscriptionTier;
  businessMode?: BusinessMode | string;
  storeSlug?: string;
  branch: { name: string; code: string; address: string; city: string; phone?: string };
  owner: { name: string; email: string };
}

function appBaseUrl(): string {
  return (
    process.env.BETTER_AUTH_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
}

export async function createPlatformOrganization(
  input: CreatePlatformOrganizationInput,
): Promise<ActionResult<{ id: string; inviteSent: boolean }>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const name = input.name?.trim();
  const ownerEmail = input.owner?.email?.trim().toLowerCase();
  const ownerName = input.owner?.name?.trim();
  if (!name) return { success: false, error: "Organization name is required" };
  if (!ownerEmail || !ownerName) return { success: false, error: "Owner name and email are required" };
  if (!input.branch?.name?.trim() || !input.branch?.code?.trim()) {
    return { success: false, error: "First branch name and code are required" };
  }

  const storeSlug = input.storeSlug?.trim().toLowerCase() || null;
  if (storeSlug && !isValidStoreSlug(storeSlug)) {
    return { success: false, error: "Store slug must be 3-40 lowercase letters, numbers or hyphens" };
  }

  const existingUser = await db.user.findUnique({ where: { email: ownerEmail }, select: { id: true } });
  if (existingUser) return { success: false, error: "A user with that email already exists" };

  if (storeSlug) {
    const slugTaken = await db.organization.findUnique({ where: { storeSlug }, select: { id: true } });
    if (slugTaken) return { success: false, error: "That store slug is already taken" };
  }

  const tier = input.tier ?? "FREE";
  const limits = getTierLimits(tier);
  const finite = (n: number, fallback: number) => (Number.isFinite(n) ? n : fallback);

  // Random password the owner never sees; they set their own via the invite (reset) link.
  const placeholderHash = await bcrypt.hash(randomBytes(24).toString("hex"), 10);

  const created = await runAsSystem(() =>
    db.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          name,
          tier,
          status: "ACTIVE",
          businessMode: normalizeBusinessMode(input.businessMode),
          storeSlug,
          storeName: name,
          maxBranches: finite(limits.maxBranches, 1000),
          maxUsers: finite(limits.maxUsers, 1000),
          maxMenuItems: limits.maxMenuItems,
        },
      });

      const branch = await tx.branch.create({
        data: {
          name: input.branch.name.trim(),
          code: input.branch.code.trim().toUpperCase(),
          address: input.branch.address?.trim() || "",
          city: input.branch.city?.trim() || "",
          phone: input.branch.phone?.trim() || null,
          isActive: true,
          organizationId: organization.id,
        },
      });

      const owner = await tx.user.create({
        data: {
          name: ownerName,
          email: ownerEmail,
          role: ORG_OWNER_ROLE,
          organizationId: organization.id,
          branchId: branch.id,
          isActive: true,
          emailVerified: false,
        },
      });

      await tx.account.create({
        data: {
          accountId: owner.id,
          providerId: "credential",
          userId: owner.id,
          password: encodeCredentialPassword({ passwordHash: placeholderHash, pinHash: null }),
        },
      });

      await seedOrgRolePermissions(tx, organization.id);

      return { organizationId: organization.id, ownerId: owner.id };
    }),
  );

  let inviteSent = false;
  try {
    await auth.api.requestPasswordReset({
      body: { email: ownerEmail, redirectTo: `${appBaseUrl()}/auth/reset-password?invite=1` },
    });
    inviteSent = true;
  } catch (error) {
    console.error("[createPlatformOrganization] Owner invite email failed:", error);
  }

  await auditPlatform(platform.actor.id, created.organizationId, "CREATE", {
    name,
    tier,
    storeSlug,
    ownerEmail,
    inviteSent,
  });

  revalidatePlatform();
  return { success: true, data: { id: created.organizationId, inviteSent } };
}

export async function resendOwnerInvite(organizationId: string, userId: string): Promise<ActionResult> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const owner = await db.user.findFirst({
    where: { id: userId, organizationId, role: ORG_OWNER_ROLE, deletedAt: null },
    select: { email: true },
  });
  if (!owner) return { success: false, error: "Owner not found" };

  try {
    await auth.api.requestPasswordReset({
      body: { email: owner.email, redirectTo: `${appBaseUrl()}/auth/reset-password?invite=1` },
    });
  } catch (error) {
    console.error("[resendOwnerInvite] Error:", error);
    return { success: false, error: "Failed to send invite email" };
  }
  return { success: true };
}

export interface UpdatePlatformOrganizationInput {
  id: string;
  name?: string;
  tier?: SubscriptionTier;
  status?: SubscriptionStatus;
  businessMode?: BusinessMode;
  maxBranches?: number;
  maxUsers?: number;
  maxMenuItems?: number | null;
  storefrontPlatformEnabled?: boolean;
  storeSlug?: string | null;
  trialEndsAt?: string | null;
  subscriptionEndsAt?: string | null;
}

export async function updatePlatformOrganization(
  input: UpdatePlatformOrganizationInput,
): Promise<ActionResult> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const existing = await db.organization.findUnique({
    where: { id: input.id },
    select: {
      name: true,
      tier: true,
      status: true,
      businessMode: true,
      maxBranches: true,
      maxUsers: true,
      maxMenuItems: true,
      storefrontPlatformEnabled: true,
      storeSlug: true,
    },
  });
  if (!existing) return { success: false, error: "Organization not found" };

  const data: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) return { success: false, error: "Name is required" };
    data.name = name;
  }
  if (input.tier !== undefined) data.tier = input.tier;
  if (input.status !== undefined) data.status = input.status;
  if (input.businessMode !== undefined) data.businessMode = input.businessMode;
  for (const key of ["maxBranches", "maxUsers"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 1) {
      return { success: false, error: `${key} must be a positive whole number` };
    }
    data[key] = value;
  }
  if (input.maxMenuItems !== undefined) {
    if (input.maxMenuItems !== null && (!Number.isInteger(input.maxMenuItems) || input.maxMenuItems < 1)) {
      return { success: false, error: "maxMenuItems must be a positive whole number or empty" };
    }
    data.maxMenuItems = input.maxMenuItems;
  }
  if (input.storefrontPlatformEnabled !== undefined) {
    data.storefrontPlatformEnabled = input.storefrontPlatformEnabled;
    if (!input.storefrontPlatformEnabled) data.onlineOrderingEnabled = false;
  }
  if (input.storeSlug !== undefined) {
    const slug = input.storeSlug?.trim().toLowerCase() || null;
    if (slug && !isValidStoreSlug(slug)) {
      return { success: false, error: "Store slug must be 3-40 lowercase letters, numbers or hyphens" };
    }
    if (slug && slug !== existing.storeSlug) {
      const taken = await db.organization.findUnique({ where: { storeSlug: slug }, select: { id: true } });
      if (taken && taken.id !== input.id) return { success: false, error: "That store slug is already taken" };
    }
    data.storeSlug = slug;
  }
  for (const key of ["trialEndsAt", "subscriptionEndsAt"] as const) {
    const value = input[key];
    if (value === undefined) continue;
    data[key] = value ? new Date(value) : null;
  }

  if (Object.keys(data).length === 0) return { success: true };

  await db.organization.update({ where: { id: input.id }, data });
  await auditPlatform(platform.actor.id, input.id, "UPDATE", data, existing);

  revalidatePlatform(input.id);
  revalidatePath("/", "layout");
  return { success: true };
}

export async function setOrganizationSuspended(input: {
  id: string;
  suspended: boolean;
  reason?: string;
}): Promise<ActionResult> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const org = await db.organization.findUnique({
    where: { id: input.id },
    select: { suspendedAt: true, suspendedReason: true },
  });
  if (!org) return { success: false, error: "Organization not found" };

  const data = input.suspended
    ? { suspendedAt: new Date(), suspendedReason: input.reason?.trim() || null }
    : { suspendedAt: null, suspendedReason: null };

  await db.organization.update({ where: { id: input.id }, data });

  let signedOut = 0;
  if (input.suspended) {
    const deleted = await baseDb.session.deleteMany({
      where: { user: { organizationId: input.id, role: { not: PLATFORM_ROLE } } },
    });
    signedOut = deleted.count;
  }
  await syncOrgPrintHubsSafely(input.id);

  await auditPlatform(
    platform.actor.id,
    input.id,
    "UPDATE",
    { suspended: input.suspended, reason: data.suspendedReason, sessionsRevoked: signedOut },
    { suspended: Boolean(org.suspendedAt), reason: org.suspendedReason },
  );

  revalidatePlatform(input.id);
  revalidatePath("/", "layout");
  return { success: true };
}

/** Set the custom domain (unverified until DNS checks pass). Pass null to remove it. */
export async function setOrganizationCustomDomain(input: {
  id: string;
  domain: string | null;
}): Promise<ActionResult<{ domain: string | null }>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const { applyCustomDomainChange } = await import("@/lib/tenant/custom-domains");
  const result = await applyCustomDomainChange(input.id, input.domain);
  if (!result.success) return result;

  await auditPlatform(platform.actor.id, input.id, "UPDATE", { customDomain: result.data.domain });
  revalidatePlatform(input.id);
  return result;
}

export async function verifyOrganizationCustomDomain(
  id: string,
): Promise<ActionResult<{ verified: boolean; message?: string }>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const { verifyCustomDomain } = await import("@/lib/tenant/custom-domains");
  const result = await verifyCustomDomain(id, { allowManual: true });
  revalidatePlatform(id);
  return result;
}

// ---------------------------------------------------------------------------
// Entering / leaving a client organization
// ---------------------------------------------------------------------------

async function setActiveOrganization(organizationId: string | null): Promise<ActionResult> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const session = await getRequestSession();
  if (!session?.session?.id) return { success: false, error: "Unauthorized" };

  if (organizationId) {
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
    if (!org) return { success: false, error: "Organization not found" };
  }

  await baseDb.session.update({
    where: { id: session.session.id },
    data: { activeOrganizationId: organizationId },
  });

  if (organizationId) {
    await auditPlatform(platform.actor.id, organizationId, "UPDATE", { enteredOrganization: true });
  }

  revalidatePath("/", "layout");
  return { success: true };
}

export async function enterOrganization(organizationId: string): Promise<ActionResult> {
  return setActiveOrganization(organizationId);
}

export async function exitOrganization(): Promise<ActionResult> {
  return setActiveOrganization(null);
}

/** Lightweight list for the header org switcher. */
export async function listOrganizationsForSwitcher(): Promise<
  ActionResult<{ id: string; name: string; suspended: boolean }[]>
> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const orgs = await db.organization.findMany({
    select: { id: true, name: true, suspendedAt: true },
    orderBy: { name: "asc" },
    take: 500,
  });
  return {
    success: true,
    data: orgs.map((o) => ({ id: o.id, name: o.name, suspended: Boolean(o.suspendedAt) })),
  };
}

export type { ActionResult as PlatformActionResult };

// ---------------------------------------------------------------------------
// Per-transaction platform fees
// ---------------------------------------------------------------------------

export type OrganizationPlatformFees = {
  config: PlatformFeeConfig;
  openBalance: PlatformFeeBalance;
  settlements: PlatformFeeSettlementRow[];
};

export async function getOrganizationPlatformFees(
  organizationId: string,
): Promise<ActionResult<OrganizationPlatformFees>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  const [config, openBalance, settlements] = await Promise.all([
    getPlatformFeeConfig(organizationId),
    getPlatformFeeOpenBalanceFor(organizationId),
    listPlatformFeeSettlementsFor(organizationId, 1, 20),
  ]);
  if (!config) return { success: false, error: "Organization not found" };
  return { success: true, data: { config, openBalance, settlements: settlements.rows } };
}

export async function updateOrganizationPlatformFee(input: {
  id: string;
  enabled: boolean;
  mode: "PERCENT" | "FLAT";
  percent: number;
  flatAmount: number;
  base: "AFTER_TAX" | "BEFORE_TAX";
}): Promise<ActionResult> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };

  if (input.mode !== "PERCENT" && input.mode !== "FLAT") {
    return { success: false, error: "Invalid fee mode" };
  }
  if (input.base !== "AFTER_TAX" && input.base !== "BEFORE_TAX") {
    return { success: false, error: "Invalid fee basis" };
  }
  if (!Number.isFinite(input.percent) || input.percent < 0 || input.percent > 100) {
    return { success: false, error: "Percent must be between 0 and 100" };
  }
  if (!Number.isFinite(input.flatAmount) || input.flatAmount < 0) {
    return { success: false, error: "Flat amount must be 0 or more" };
  }

  const existing = await getPlatformFeeConfig(input.id);
  if (!existing) return { success: false, error: "Organization not found" };

  const data = {
    platformFeeEnabled: input.enabled,
    platformFeeMode: input.mode,
    platformFeePercent: Math.round(input.percent * 100) / 100,
    platformFeeFlatAmount: Math.round(input.flatAmount * 100) / 100,
    platformFeeBase: input.base,
    ...(input.enabled && !existing.enabledAt ? { platformFeeEnabledAt: new Date() } : {}),
  };
  await baseDb.organization.update({ where: { id: input.id }, data });
  await auditPlatform(platform.actor.id, input.id, "UPDATE", { platformFee: data }, {
    platformFee: existing,
  });

  revalidatePlatform(input.id);
  revalidatePath("/dashboard/billing");
  return { success: true };
}

export async function previewOrganizationFeeBill(input: {
  organizationId: string;
  periodStart: string;
  periodEnd: string;
  page?: number;
  pageSize?: number;
}): Promise<ActionResult<PlatformFeeBillPreview>> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };
  const period = parseBillingPeriod(input.periodStart, input.periodEnd);
  if (!period) return { success: false, error: "Choose a valid date range" };
  const data = await previewPlatformFeeBillFor(
    input.organizationId,
    period,
    input.page ?? 1,
    input.pageSize ?? 25,
  );
  return { success: true, data };
}

export async function settleOrganizationFeePeriod(input: {
  organizationId: string;
  periodStart: string;
  periodEnd: string;
  paymentReference?: string;
  note?: string;
}): Promise<
  ActionResult<{ amount: number; currency: string; entryCount: number; excludedCount: number }>
> {
  const platform = await requirePlatformAdmin();
  if (!platform.ok) return { success: false, error: platform.error };
  const period = parseBillingPeriod(input.periodStart, input.periodEnd);
  if (!period) return { success: false, error: "Choose a valid date range" };

  const result = await settlePlatformFeePeriod(
    input.organizationId,
    { period, paymentReference: input.paymentReference, note: input.note },
    platform.actor.id,
  );
  if (!result.ok) return { success: false, error: result.error };

  await runAsSystem(() =>
    createAuditLog({
      action: "CREATE",
      entityType: "PlatformFeeSettlement",
      entityId: result.settlementId,
      organizationId: input.organizationId,
      userId: platform.actor.id,
      newValues: {
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        amount: result.amount,
        currency: result.currency,
        entryCount: result.entryCount,
        excludedCount: result.excludedCount,
        paymentReference: input.paymentReference?.trim() || null,
        actorIsPlatform: true,
      },
    }),
  );

  revalidatePlatform(input.organizationId);
  revalidatePath("/dashboard/billing");
  return {
    success: true,
    data: {
      amount: result.amount,
      currency: result.currency,
      entryCount: result.entryCount,
      excludedCount: result.excludedCount,
    },
  };
}
