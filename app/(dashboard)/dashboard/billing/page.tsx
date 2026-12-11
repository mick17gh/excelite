import { Suspense } from "react";
import { DashboardPageSkeleton } from "@/components/dashboard/page-loading-skeleton";
import { BillingContent } from "@/components/billing/billing-content";
import {
  getPlatformFeeOpenBalance,
  listPlatformFeeSettlements,
} from "@/lib/actions/platform-fees";

export const metadata = {
  title: "Billing",
  description: "Platform fees for paid orders",
};

export default function BillingPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight md:text-2xl">Billing</h1>
        <p className="text-muted-foreground">
          Platform fees recorded on your paid orders, and the bills you have paid.
        </p>
      </div>

      <Suspense fallback={<DashboardPageSkeleton kpiCount={1} />}>
        <BillingPageData />
      </Suspense>
    </div>
  );
}

async function BillingPageData() {
  const [balance, settlements] = await Promise.all([
    getPlatformFeeOpenBalance(),
    listPlatformFeeSettlements({ page: 1, pageSize: 20 }),
  ]);

  if (!balance.success) {
    return <p className="text-sm text-muted-foreground">{balance.error}</p>;
  }

  return (
    <BillingContent
      balance={balance.data}
      settlements={settlements.success ? settlements.data.rows : []}
    />
  );
}
