import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getOrganizationPlatformFees, getPlatformOrganization } from "@/lib/actions/platform";
import { getCustomDomainStatus } from "@/lib/tenant/custom-domains";
import { getStorePublicUrls } from "@/lib/tenant/store-urls";
import { PlatformOrgDetail } from "@/components/platform/platform-org-detail";

export default async function PlatformOrganizationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getPlatformOrganization(id);
  if (!result.success) notFound();
  const org = result.data;

  const [domainStatus, feesResult] = await Promise.all([
    getCustomDomainStatus(id),
    getOrganizationPlatformFees(id),
  ]);
  const urls = getStorePublicUrls({
    storeSlug: org.storeSlug,
    customDomain: org.customDomain,
    customDomainVerified: org.customDomainVerified,
  });

  return (
    <div className="space-y-4">
      <Link href="/platform" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden />
        All organizations
      </Link>
      <PlatformOrgDetail
        org={org}
        urls={urls}
        domainStatus={domainStatus}
        fees={feesResult.success ? feesResult.data : null}
      />
    </div>
  );
}
