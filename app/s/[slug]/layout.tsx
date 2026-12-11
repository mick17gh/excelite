import type { Metadata, Viewport } from "next";
import { StoreBasePathProvider } from "@/components/storefront/store-base-path";
import { getStoreRouteContext } from "./store-context";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

function themeColor(theme: unknown): string | undefined {
  if (theme && typeof theme === "object" && "primary" in theme) {
    const value = (theme as { primary?: unknown }).primary;
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const { org, basePath } = await getStoreRouteContext(slug);
  const name = org.storeName || org.name;
  const icon = org.storeLogoUrl || "/servgo.jpeg";
  return {
    applicationName: name,
    title: { default: name, template: `%s | ${name}` },
    description: org.storeDescription || `Order online from ${name}.`,
    icons: { icon, shortcut: icon, apple: icon },
    manifest: `${basePath}/manifest.webmanifest`,
    appleWebApp: { capable: true, statusBarStyle: "default", title: name },
    openGraph: {
      title: name,
      description: org.storeDescription || `Order online from ${name}.`,
      images: org.storeLogoUrl ? [org.storeLogoUrl] : undefined,
    },
  };
}

export async function generateViewport({ params }: Params): Promise<Viewport> {
  const { slug } = await params;
  const { org } = await getStoreRouteContext(slug);
  return { themeColor: themeColor(org.storeTheme) ?? "#0066FF" };
}

export default async function StoreLayout({
  children,
  params,
}: Params & { children: React.ReactNode }) {
  const { slug } = await params;
  const { basePath } = await getStoreRouteContext(slug);
  return <StoreBasePathProvider basePath={basePath}>{children}</StoreBasePathProvider>;
}
