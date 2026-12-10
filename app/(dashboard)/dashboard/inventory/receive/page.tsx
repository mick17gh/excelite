import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DashboardPageSkeleton } from "@/components/dashboard/page-loading-skeleton";
import { ReceiveStockContent } from "@/components/inventory/receive-stock-content";
import { getBranches } from "@/lib/actions/branches";
import { getSuppliers } from "@/lib/actions/inventory";
import { listInventoryCategories } from "@/lib/actions/inventory-categories";
import { getCurrentUser } from "@/lib/actions/settings";
import { actorHasPermission } from "@/lib/permissions/require";
import { ROLE_PERMISSIONS } from "@/lib/auth";

export const metadata = {
  title: "Receive stock",
  description: "Scan incoming products and add stock to inventory",
};

export default function ReceiveStockPage() {
  return (
    <Suspense fallback={<DashboardPageSkeleton kpiCount={0} />}>
      <ReceiveStockData />
    </Suspense>
  );
}

async function ReceiveStockData() {
  const [canReceive, userResult, branchesResult, suppliersResult, categoriesResult] =
    await Promise.all([
      actorHasPermission("inventory:edit"),
      getCurrentUser(),
      getBranches(),
      getSuppliers(),
      listInventoryCategories({ activeOnly: true }),
    ]);

  if (!canReceive) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border bg-card p-8 text-center">
        <p className="text-lg font-semibold">You can&apos;t receive stock</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Ask an admin for the &quot;Edit inventory&quot; permission.
        </p>
        <Link
          href="/dashboard/inventory"
          className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#0052CC]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to inventory
        </Link>
      </div>
    );
  }

  const user = userResult.success ? userResult.data : null;
  const role = (user?.role ?? "STAFF") as keyof typeof ROLE_PERMISSIONS;
  const canSeeAllBranches = Boolean(ROLE_PERMISSIONS[role]?.canViewAllBranches);

  const allBranches = (branchesResult.data || []).map((b: { id: string; name: string; code: string }) => ({
    id: b.id,
    name: b.name,
    code: b.code,
  }));
  const branches = canSeeAllBranches
    ? allBranches
    : allBranches.filter((b) => b.id === user?.branchId);

  const suppliers = (suppliersResult.data || []).map((s: { id: string; name: string; code: string }) => ({
    id: s.id,
    name: s.name,
    code: s.code,
  }));

  const categories = categoriesResult.success
    ? categoriesResult.data.map((c: { id: string; name: string; code: string }) => ({
        id: c.id,
        name: c.name,
        code: c.code,
      }))
    : [];

  const defaultBranchId =
    (user?.branchId && branches.some((b) => b.id === user.branchId) ? user.branchId : null) ??
    branches[0]?.id ??
    "";

  return (
    <ReceiveStockContent
      branches={branches}
      suppliers={suppliers}
      categories={categories}
      defaultBranchId={defaultBranchId}
    />
  );
}
