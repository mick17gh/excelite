"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { enterOrganization, type PlatformOrganizationRow } from "@/lib/actions/platform";

const TIER_LABELS: Record<string, string> = { FREE: "Basic", PRO: "Pro", ENTERPRISE: "Premium" };

export function PlatformOrgList({
  organizations,
  initialQuery,
}: {
  organizations: PlatformOrganizationRow[];
  initialQuery: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/platform?q=${encodeURIComponent(q)}` : "/platform");
  };

  const enter = (id: string) => {
    setEnteringId(id);
    startTransition(async () => {
      const res = await enterOrganization(id);
      if (!res.success) {
        toast.error(res.error);
        setEnteringId(null);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    });
  };

  const active = organizations.filter((o) => !o.suspended).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={submitSearch} className="relative w-full sm:w-96">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, slug, domain or owner email"
            className="pl-9"
            aria-label="Search organizations"
          />
        </form>
        <p className="text-sm text-muted-foreground">
          {organizations.length} organizations · {active} active
        </p>
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Usage</TableHead>
                <TableHead>Storefront</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {organizations.map((org) => (
                <TableRow key={org.id}>
                  <TableCell>
                    <Link href={`/platform/orgs/${org.id}`} className="font-medium hover:underline">
                      {org.name}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {org.suspended && <Badge variant="destructive">Suspended</Badge>}
                      <Badge variant="outline" className="text-[10px]">
                        {org.businessMode === "RETAIL" ? "Retail" : "Restaurant"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {org.ownerEmails[0] ?? "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{TIER_LABELS[org.tier] ?? org.tier}</Badge>
                    <p className="mt-0.5 text-xs text-muted-foreground">{org.status}</p>
                  </TableCell>
                  <TableCell className="text-sm">
                    {org.userCount}/{org.maxUsers} users
                    <p className="text-xs text-muted-foreground">
                      {org.branchCount}/{org.maxBranches} branches
                    </p>
                  </TableCell>
                  <TableCell className="text-sm">
                    {org.storefrontPlatformEnabled ? (
                      <span>
                        {org.storeSlug ? `/s/${org.storeSlug}` : "No slug"}
                        {org.customDomain && (
                          <span className="block text-xs text-muted-foreground">
                            {org.customDomain} {org.customDomainVerified ? "✓" : "(unverified)"}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Off</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/platform/orgs/${org.id}`}>Manage</Link>
                      </Button>
                      <Button size="sm" onClick={() => enter(org.id)} disabled={enteringId !== null}>
                        <LogIn className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {enteringId === org.id ? "Entering…" : "Enter"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {organizations.length === 0 && (
            <p className="py-10 text-center text-sm text-muted-foreground">No organizations found.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
