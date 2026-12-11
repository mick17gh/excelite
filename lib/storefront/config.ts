import { db } from "@/lib/db";
import { isSuperAdmin } from "@/lib/tier-config";
import { normalizeTemplateId, STOREFRONT_TEMPLATES, type StorefrontTemplateId } from "@/lib/storefront/templates";
import { isPaystackStorefrontEnabledForOrg } from "@/lib/paystack/credentials";
import { branchHasPaystackSettlement } from "@/lib/paystack/initialize";
import { getStoreAvailabilityByHours, type BusinessHours } from "@/lib/storefront/hours";
import { getPrimaryBannerUrl, resolveStoreBanners, type StoreBanner } from "@/lib/storefront/banners";
import {
  normalizeDiscountMode,
  storefrontDiscountLabel,
  type DiscountMode,
} from "@/lib/services/auto-discount";

export type { StoreBanner };

export type PublicStoreBranch = {
  id: string;
  name: string;
  code: string;
  currency: "GHS" | "NGN";
  /** Decimal rate (e.g. 0.125 for 12.5%). Zero when tax is disabled for the branch. */
  taxRate: number;
  taxInclusive: boolean;
  /** True when org Paystack is on and this branch has a linked subaccount. */
  paystackConfigured: boolean;
  /** Branch online-store discount taken off the items total before tax; null when off. */
  onlineDiscount: { mode: DiscountMode; value: number; name: string } | null;
};

export type PublicStoreConfig = {
  organizationId: string;
  store: {
    name: string;
    slug: string;
    /** Verified custom domain (host only), if any. */
    customDomain?: string | null;
    description: string | null;
    logoUrl: string | null;
    /** @deprecated Use banners[0]?.url */
    bannerUrl: string | null;
    banners: StoreBanner[];
  };
  template: {
    id: StorefrontTemplateId;
    available: readonly string[];
  };
  status: {
    enabled: boolean;
    isOpenNow: boolean;
    closedReason: string | null;
  };
  checkout: {
    currency: "GHS" | "NGN";
    minimumOrderAmount: number;
    deliveryFee: number;
    /** @deprecated Use the selected branch's `taxRate` from `branches`. Kept for backward compatibility (first branch). */
    taxRate: number;
    /** @deprecated Use the selected branch's `taxInclusive` from `branches`. Kept for backward compatibility (first branch). */
    taxInclusive: boolean;
  };
  features: {
    deliveryEnabled: boolean;
    pickupEnabled: boolean;
    cashEnabled: boolean;
    whatsappOrderingEnabled: boolean;
    paystackEnabled: boolean;
  };
  operations: {
    deliveryRadiusKm: number;
    estimatedPrepTimeMinutes: number;
  };
  contact: {
    email: string | null;
    phone: string | null;
    whatsapp: string | null;
    address: string | null;
  };
  social: {
    facebook: string | null;
    instagram: string | null;
  };
  hours: {
    timezone: string;
    description: string;
    weekly: BusinessHours;
  };
  theme: Record<string, unknown> | null;
  branches: PublicStoreBranch[];
};

type StorefrontBranchRow = {
  id: string;
  name: string;
  code: string;
  currency: string | null;
  taxEnabled: boolean;
  taxRate: unknown;
  taxInclusive: boolean;
  paystackSubaccountCode?: string | null;
  paystackSubaccountActive?: boolean | null;
  storefrontDiscountEnabled?: boolean | null;
  storefrontDiscountMode?: string | null;
  storefrontDiscountValue?: unknown;
  storefrontDiscountName?: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
};

export function branchTaxRateDecimal(branch: Pick<StorefrontBranchRow, "taxEnabled" | "taxRate">): number {
  return branch.taxEnabled ? Number(branch.taxRate || 0) / 100 : 0;
}

function toOnlineDiscount(branch: StorefrontBranchRow): PublicStoreBranch["onlineDiscount"] {
  const value = Number(branch.storefrontDiscountValue ?? 0);
  if (!branch.storefrontDiscountEnabled || !Number.isFinite(value) || value <= 0) return null;
  return {
    mode: normalizeDiscountMode(branch.storefrontDiscountMode),
    value,
    name: storefrontDiscountLabel({ storefrontDiscountName: branch.storefrontDiscountName }),
  };
}

export function toPublicStoreBranch(
  branch: StorefrontBranchRow,
  options?: { includePaystackStatus?: boolean },
): PublicStoreBranch {
  return {
    id: branch.id,
    name: branch.name,
    code: branch.code,
    currency: branch.currency === "NGN" ? "NGN" : "GHS",
    taxRate: branchTaxRateDecimal(branch),
    taxInclusive: branch.taxInclusive ?? false,
    paystackConfigured: options?.includePaystackStatus
      ? branchHasPaystackSettlement(branch)
      : false,
    onlineDiscount: toOnlineDiscount(branch),
  };
}

export function findPublicStoreBranch(
  config: Pick<PublicStoreConfig, "branches">,
  branchId: string
): PublicStoreBranch | undefined {
  return config.branches.find((branch) => branch.id === branchId);
}

/** Org for public store APIs; suspended organizations are treated as not found. */
export async function getOrganizationForStorefront(organizationId: string) {
  const org = await db.organization.findUnique({
    where: { id: organizationId },
    include: {
      branches: {
        where: { deletedAt: null, isActive: true, onlineStoreVisible: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          code: true,
          currency: true,
          taxEnabled: true,
          taxRate: true,
          taxInclusive: true,
          paystackSubaccountCode: true,
          paystackSubaccountActive: true,
          storefrontDiscountEnabled: true,
          storefrontDiscountMode: true,
          storefrontDiscountValue: true,
          storefrontDiscountName: true,
          address: true,
          city: true,
          country: true,
        },
      },
    },
  });
  return org && !org.suspendedAt ? org : null;
}

export function isStorefrontEnabledForOrg(
  org: Awaited<ReturnType<typeof getOrganizationForStorefront>>,
  role?: string | null
): boolean {
  if (!org) return false;
  if (isSuperAdmin(role as never)) return true;
  // Platform admin entitlement replaces tier gate for serving.
  if (!org.storefrontPlatformEnabled) return false;
  return org.onlineOrderingEnabled;
}

export function buildPublicStoreConfig(
  org: NonNullable<Awaited<ReturnType<typeof getOrganizationForStorefront>>>
): PublicStoreConfig {
  const envOverride = process.env.NEXT_PUBLIC_STOREFRONT_TEMPLATE_OVERRIDE;
  const templateId = normalizeTemplateId(envOverride || org.storefrontTemplateId || "classic");

  const businessHours = (org.businessHours as BusinessHours | null) ?? null;
  const timeZone = org.storeTimezone || "Africa/Accra";
  const availability = getStoreAvailabilityByHours(businessHours, timeZone);
  const orgPaystackOn = isPaystackStorefrontEnabledForOrg(org);
  const publicBranches = org.branches.map((branch) =>
    toPublicStoreBranch(branch, { includePaystackStatus: orgPaystackOn }),
  );
  const firstBranch = publicBranches[0];
  const currency = firstBranch?.currency ?? "GHS";
  const taxRate = firstBranch?.taxRate ?? 0;
  const hoursDescription = Object.keys(businessHours || {}).length > 0
    ? "See weekly schedule"
    : "Always open";
  const rawTheme = (org.storeTheme as Record<string, unknown> | null) ?? {};
  const contactBranch = org.branches[0];
  const contactAddress = contactBranch
    ? [contactBranch.address, contactBranch.city, contactBranch.country].filter(Boolean).join(", ")
    : null;
  const banners = resolveStoreBanners(org.storeBanners, org.storeBannerUrl);

  return {
    organizationId: org.id,
    store: {
      name: org.storeName || org.name,
      slug: org.storeSlug || "",
      customDomain: org.customDomainVerifiedAt ? org.customDomain : null,
      description: org.storeDescription,
      logoUrl: org.storeLogoUrl,
      bannerUrl: getPrimaryBannerUrl(banners),
      banners,
    },
    template: {
      id: templateId,
      available: STOREFRONT_TEMPLATES,
    },
    status: {
      enabled: Boolean(org.storefrontPlatformEnabled && org.onlineOrderingEnabled),
      isOpenNow: availability.isOpenNow,
      closedReason:
        org.storefrontPlatformEnabled && org.onlineOrderingEnabled
          ? availability.isOpenNow
            ? null
            : availability.nextOpenAt ||
              org.closureMessage ||
              "We're outside business hours right now"
          : org.closureMessage || "Online ordering is paused",
    },
    checkout: {
      currency,
      minimumOrderAmount: org.minOrderAmount ? Number(org.minOrderAmount) : 0,
      deliveryFee: org.deliveryFeeFlat ? Number(org.deliveryFeeFlat) : 0,
      taxRate,
      taxInclusive: firstBranch?.taxInclusive ?? false,
    },
    features: {
      deliveryEnabled: org.deliveryEnabled,
      pickupEnabled: org.pickupEnabled,
      cashEnabled: org.cashCheckoutEnabled !== false,
      whatsappOrderingEnabled: Boolean(org.whatsappOrderingEnabled && org.whatsappNumber?.trim()),
      paystackEnabled: isPaystackStorefrontEnabledForOrg(org),
    },
    operations: {
      deliveryRadiusKm: org.deliveryRadius ? Number(org.deliveryRadius) : 0,
      estimatedPrepTimeMinutes: org.estimatedPrepTime || 0,
    },
    contact: {
      email: org.contactEmail,
      phone: org.contactPhone,
      whatsapp: org.whatsappNumber,
      address: contactAddress,
    },
    social: {
      facebook: org.facebookUrl,
      instagram: org.instagramUrl,
    },
    hours: {
      timezone: timeZone,
      description: hoursDescription,
      weekly: businessHours || {},
    },
    theme: {
      primary: rawTheme.primary || "#0066FF",
      secondary: rawTheme.secondary || "#00D2FF",
      accent: rawTheme.accent || "#0052CC",
      background: rawTheme.background || "#ffffff",
      foreground: rawTheme.foreground || "#001F5C",
      radius: rawTheme.radius || "0.75rem",
      fontFamily: rawTheme.fontFamily || "Inter, sans-serif",
    },
    branches: publicBranches,
  };
}

export function getStorefrontAvailability(org: NonNullable<Awaited<ReturnType<typeof getOrganizationForStorefront>>>) {
  const businessHours = (org.businessHours as BusinessHours | null) ?? null;
  const timeZone = org.storeTimezone || "Africa/Accra";
  const availability = getStoreAvailabilityByHours(businessHours, timeZone);
  return {
    isOpenNow: availability.isOpenNow,
    nextOpenAt: availability.nextOpenAt,
    closedReason: org.closureMessage || "Store is currently outside business hours",
  };
}

export function resolveAllowedStorefrontOrigins(orgConfig: PublicStoreConfig): string[] {
  const env = process.env.STOREFRONT_ALLOWED_ORIGINS;
  if (env) {
    return env.split(",").map((part) => part.trim()).filter(Boolean);
  }
  const origins: string[] = [];
  const slug = orgConfig.store.slug?.trim();
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || "servgo.app").trim().toLowerCase();
  if (slug) origins.push(`https://${slug}.${root}`);
  const customDomain = orgConfig.store.customDomain?.trim();
  if (customDomain) origins.push(`https://${customDomain}`);
  return origins;
}

export { getPaystackSecretForOrganization } from "@/lib/paystack/credentials";
