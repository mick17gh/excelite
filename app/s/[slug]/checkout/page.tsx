import { StorefrontCheckout } from "@/components/storefront/storefront-checkout";
import { getStoreRouteContext } from "../store-context";

export const metadata = { title: "Checkout" };

export default async function StoreCheckoutPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org } = await getStoreRouteContext(slug);
  return <StorefrontCheckout organizationId={org.id} />;
}
