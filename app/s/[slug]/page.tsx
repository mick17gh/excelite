import { StorefrontHome } from "@/components/storefront/storefront-home";
import { getStoreRouteContext } from "./store-context";

export default async function StorePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { org } = await getStoreRouteContext(slug);
  return <StorefrontHome organizationId={org.id} />;
}
