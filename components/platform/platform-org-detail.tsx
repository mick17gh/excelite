"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogIn, Mail, PauseCircle, PlayCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  enterOrganization,
  resendOwnerInvite,
  setOrganizationCustomDomain,
  setOrganizationSuspended,
  updatePlatformOrganization,
  verifyOrganizationCustomDomain,
  type OrganizationPlatformFees,
  type PlatformOrganizationDetail,
} from "@/lib/actions/platform";
import type { CustomDomainStatus } from "@/lib/tenant/custom-domains";
import type { StorePublicUrls } from "@/lib/tenant/store-urls";
import type {
  BusinessMode,
  SubscriptionStatus,
  SubscriptionTier,
} from "@/lib/generated/prisma/client";
import { StoreUrlList } from "@/components/platform/store-url-list";
import { PlatformOrgFees } from "@/components/platform/platform-org-fees";

const STATUSES: SubscriptionStatus[] = ["ACTIVE", "TRIAL", "PAST_DUE", "CANCELED", "EXPIRED"];

export function PlatformOrgDetail({
  org,
  urls,
  domainStatus,
  fees,
}: {
  org: PlatformOrganizationDetail;
  urls: StorePublicUrls;
  domainStatus: CustomDomainStatus | null;
  fees: OrganizationPlatformFees | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({
    name: org.name,
    tier: org.tier,
    status: org.status,
    businessMode: org.businessMode,
    maxBranches: String(org.maxBranches),
    maxUsers: String(org.maxUsers),
    maxMenuItems: org.maxMenuItems === null ? "" : String(org.maxMenuItems),
    storefrontPlatformEnabled: org.storefrontPlatformEnabled,
    storeSlug: org.storeSlug ?? "",
  });
  const [domain, setDomain] = useState(org.customDomain ?? "");
  const [suspendReason, setSuspendReason] = useState(org.suspendedReason ?? "");

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.success) {
        toast.error(res.error ?? "Something went wrong");
        return;
      }
      toast.success(ok);
      router.refresh();
    });

  const save = () =>
    run(
      () =>
        updatePlatformOrganization({
          id: org.id,
          name: form.name,
          tier: form.tier,
          status: form.status,
          businessMode: form.businessMode,
          maxBranches: Number(form.maxBranches),
          maxUsers: Number(form.maxUsers),
          maxMenuItems: form.maxMenuItems === "" ? null : Number(form.maxMenuItems),
          storefrontPlatformEnabled: form.storefrontPlatformEnabled,
          storeSlug: form.storeSlug || null,
        }),
      "Organization updated",
    );

  const enter = () =>
    startTransition(async () => {
      const res = await enterOrganization(org.id);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    });

  const verifyDomain = () =>
    startTransition(async () => {
      const res = await verifyOrganizationCustomDomain(org.id);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      if (res.data.verified) toast.success(res.data.message ?? "Domain verified");
      else toast.warning(res.data.message ?? "Not verified yet");
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{org.name}</h1>
          <div className="mt-1 flex flex-wrap gap-1">
            {org.suspended ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="secondary">Active</Badge>}
            <Badge variant="outline">{org.userCount} users</Badge>
            <Badge variant="outline">{org.branchCount} branches</Badge>
          </div>
        </div>
        <Button onClick={enter} disabled={pending}>
          <LogIn className="mr-1 h-4 w-4" aria-hidden />
          Enter organization
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Plan & limits</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Plan</Label>
              <Select value={form.tier} onValueChange={(v) => setForm({ ...form, tier: v as SubscriptionTier })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FREE">Basic</SelectItem>
                  <SelectItem value="PRO">Pro</SelectItem>
                  <SelectItem value="ENTERPRISE">Premium</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Billing status</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as SubscriptionStatus })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Business type</Label>
              <Select
                value={form.businessMode}
                onValueChange={(v) => setForm({ ...form, businessMode: v as BusinessMode })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RESTAURANT">Restaurant</SelectItem>
                  <SelectItem value="RETAIL">Retail</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max-branches">Max branches</Label>
              <Input
                id="max-branches"
                type="number"
                min={1}
                value={form.maxBranches}
                onChange={(e) => setForm({ ...form, maxBranches: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max-users">Max users</Label>
              <Input
                id="max-users"
                type="number"
                min={1}
                value={form.maxUsers}
                onChange={(e) => setForm({ ...form, maxUsers: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max-items">Max menu items</Label>
              <Input
                id="max-items"
                type="number"
                min={1}
                placeholder="Unlimited"
                value={form.maxMenuItems}
                onChange={(e) => setForm({ ...form, maxMenuItems: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Owners</CardTitle>
            <CardDescription>Admin role in this organization.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {org.owners.length === 0 && <p className="text-sm text-muted-foreground">No owner yet.</p>}
            {org.owners.map((owner) => (
              <div key={owner.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{owner.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{owner.email}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => run(() => resendOwnerInvite(org.id, owner.id), "Invite email sent")}
                >
                  <Mail className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Invite
                </Button>
              </div>
            ))}
            <div className="border-t pt-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Branches</p>
              {org.branches.map((b) => (
                <p key={b.id} className="text-sm">
                  {b.name} <span className="text-xs text-muted-foreground">({b.code}{b.city ? ` · ${b.city}` : ""})</span>
                </p>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Online store</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Storefront enabled</p>
                <p className="text-xs text-muted-foreground">Turning this off also stops online ordering.</p>
              </div>
              <Switch
                checked={form.storefrontPlatformEnabled}
                onCheckedChange={(v) => setForm({ ...form, storefrontPlatformEnabled: v })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="slug">Store slug</Label>
              <Input
                id="slug"
                value={form.storeSlug}
                placeholder="e.g. mama-kitchen"
                onChange={(e) => setForm({ ...form, storeSlug: e.target.value.toLowerCase() })}
              />
            </div>
            <StoreUrlList urls={urls} />

            <div className="space-y-1.5 border-t pt-4">
              <Label htmlFor="domain">Custom domain</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="domain"
                  value={domain}
                  placeholder="shop.example.com"
                  onChange={(e) => setDomain(e.target.value)}
                />
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => setOrganizationCustomDomain({ id: org.id, domain: domain.trim() || null }),
                      domain.trim() ? "Domain saved" : "Domain removed",
                    )
                  }
                >
                  Save domain
                </Button>
                {domainStatus?.domain && !domainStatus.verified && (
                  <Button disabled={pending} onClick={verifyDomain}>
                    {domainStatus.automation ? "Check DNS" : "Mark verified"}
                  </Button>
                )}
              </div>
              {domainStatus?.domain && (
                <div className="rounded-md bg-muted p-3 text-xs">
                  <p className="font-medium">
                    {domainStatus.domain}: {domainStatus.verified ? "verified ✓" : "waiting for DNS"}
                  </p>
                  {!domainStatus.verified &&
                    domainStatus.records.map((r) => (
                      <p key={`${r.type}-${r.name}`} className="mt-1 font-mono">
                        {r.type} {r.name} → {r.value}
                      </p>
                    ))}
                  {!domainStatus.automation && (
                    <p className="mt-1 text-muted-foreground">
                      Vercel domain automation is off (set VERCEL_TOKEN and VERCEL_PROJECT_ID). Add the domain in
                      Vercel manually, then mark it verified.
                    </p>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Suspension</CardTitle>
            <CardDescription>Suspended clients can&apos;t sign in and their storefront goes offline.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="reason">Reason shown to the client</Label>
              <Input
                id="reason"
                value={suspendReason}
                placeholder="e.g. Unpaid subscription"
                onChange={(e) => setSuspendReason(e.target.value)}
              />
            </div>
            {org.suspended ? (
              <Button
                variant="outline"
                className="w-full"
                disabled={pending}
                onClick={() => run(() => setOrganizationSuspended({ id: org.id, suspended: false }), "Organization restored")}
              >
                <PlayCircle className="mr-1 h-4 w-4" aria-hidden />
                Restore access
              </Button>
            ) : (
              <Button
                variant="destructive"
                className="w-full"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(`Suspend ${org.name}? Their staff will be signed out of the dashboard.`)) return;
                  run(
                    () => setOrganizationSuspended({ id: org.id, suspended: true, reason: suspendReason }),
                    "Organization suspended",
                  );
                }}
              >
                <PauseCircle className="mr-1 h-4 w-4" aria-hidden />
                Suspend
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>

      {fees && <PlatformOrgFees organizationId={org.id} fees={fees} />}
    </div>
  );
}
