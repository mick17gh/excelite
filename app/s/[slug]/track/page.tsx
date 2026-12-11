import { Suspense } from "react";
import { StorefrontTrackPage } from "@/components/storefront/storefront-track-page";
import { getStoreRouteContext } from "../store-context";

export const metadata = { title: "Track order" };

export default async function StoreTrackPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org } = await getStoreRouteContext(slug);
  return (
    <Suspense
      fallback={<div className="flex min-h-screen items-center justify-center text-sm text-slate-500">Loading…</div>}
    >
      <StorefrontTrackPage organizationId={org.id} />
    </Suspense>
  );
}
