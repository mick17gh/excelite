import { NextResponse } from "next/server";
import { storeBasePath } from "@/lib/tenant/store-urls";
import { resolveStoreForSegment } from "../store-context";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const resolved = await resolveStoreForSegment(slug, request.headers);
  if (!resolved) return new NextResponse("Not found", { status: 404 });
  const { org } = resolved;

  const base = storeBasePath(org.storeSlug, resolved.onStoreHost);
  const name = org.storeName || org.name;
  const icon = org.storeLogoUrl || "/servgo.jpeg";
  const theme =
    org.storeTheme && typeof org.storeTheme === "object" && "primary" in org.storeTheme
      ? String((org.storeTheme as { primary?: unknown }).primary || "#0066FF")
      : "#0066FF";

  return NextResponse.json(
    {
      name,
      short_name: name.slice(0, 12),
      description: org.storeDescription || `Order online from ${name}.`,
      start_url: base || "/",
      scope: base ? `${base}/` : "/",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: theme,
      icons: [
        { src: icon, sizes: "192x192", purpose: "maskable" },
        { src: icon, sizes: "512x512", purpose: "any" },
      ],
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=300",
      },
    },
  );
}
