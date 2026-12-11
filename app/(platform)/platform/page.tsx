import { listPlatformOrganizations } from "@/lib/actions/platform";
import { PlatformOrgList } from "@/components/platform/platform-org-list";

export default async function PlatformHomePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const result = await listPlatformOrganizations({ search: q });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Organizations</h1>
        <p className="text-sm text-muted-foreground">
          Every client business on ServGo. Enter an organization to work inside it as support.
        </p>
      </div>
      {result.success ? (
        <PlatformOrgList organizations={result.data} initialQuery={q ?? ""} />
      ) : (
        <p className="text-sm text-destructive">{result.error}</p>
      )}
    </div>
  );
}
