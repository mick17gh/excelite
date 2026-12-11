import { Suspense } from "react";
import { StorefrontOrderPage } from "@/components/storefront/storefront-order-page";
import { getStoreRouteContext } from "../../store-context";

export const metadata = { title: "Your order" };

export default async function StoreOrderPage({
  params,
}: {
  params: Promise<{ slug: string; orderNumber: string }>;
}) {
  const { slug, orderNumber } = await params;
  const { org } = await getStoreRouteContext(slug);
  return (
    <Suspense
      fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>}
    >
      <StorefrontOrderPage organizationId={org.id} orderNumber={orderNumber} />
    </Suspense>
  );
}
