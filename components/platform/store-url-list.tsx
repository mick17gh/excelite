import { ExternalLink } from "lucide-react";
import type { StorePublicUrls } from "@/lib/tenant/store-urls";

/** Public storefront addresses for an organization. */
export function StoreUrlList({ urls }: { urls: StorePublicUrls }) {
  const rows = [
    { label: "Store link", value: urls.path },
    { label: "Subdomain", value: urls.subdomain },
    { label: "Custom domain", value: urls.customDomain },
  ].filter((r): r is { label: string; value: string } => Boolean(r.value));

  if (rows.length === 0) {
    return <p className="text-xs text-muted-foreground">Set a store slug to get a public link.</p>;
  }

  return (
    <ul className="space-y-1 text-sm">
      {rows.map((row) => (
        <li key={row.label} className="flex flex-wrap items-center gap-2">
          <span className="w-28 shrink-0 text-xs text-muted-foreground">{row.label}</span>
          <a
            href={row.value}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1 truncate text-primary hover:underline"
          >
            {row.value.replace(/^https?:\/\//, "")}
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}
