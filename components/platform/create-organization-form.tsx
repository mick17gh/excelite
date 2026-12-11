"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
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
import { createPlatformOrganization } from "@/lib/actions/platform";
import type { BusinessMode, SubscriptionTier } from "@/lib/generated/prisma/client";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function CreateOrganizationForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState({
    name: "",
    storeSlug: "",
    tier: "FREE" as SubscriptionTier,
    businessMode: "RESTAURANT" as BusinessMode,
    branchName: "Main Branch",
    branchCode: "MAIN",
    branchAddress: "",
    branchCity: "",
    ownerName: "",
    ownerEmail: "",
  });

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createPlatformOrganization({
        name: form.name,
        storeSlug: form.storeSlug || undefined,
        tier: form.tier,
        businessMode: form.businessMode,
        branch: {
          name: form.branchName,
          code: form.branchCode,
          address: form.branchAddress,
          city: form.branchCity,
        },
        owner: { name: form.ownerName, email: form.ownerEmail },
      });
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.data.inviteSent
          ? "Organization created. The owner has been emailed a link to set their password."
          : "Organization created, but the invite email failed. Resend it from the organization page.",
      );
      router.push(`/platform/orgs/${res.data.id}`);
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Business</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="org-name">Business name</Label>
            <Input
              id="org-name"
              required
              value={form.name}
              onChange={(e) => {
                set("name", e.target.value);
                if (!slugTouched) set("storeSlug", slugify(e.target.value));
              }}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="org-slug">Store slug</Label>
            <Input
              id="org-slug"
              value={form.storeSlug}
              placeholder="e.g. mama-kitchen"
              onChange={(e) => {
                setSlugTouched(true);
                set("storeSlug", slugify(e.target.value));
              }}
            />
            <p className="text-xs text-muted-foreground">
              Used for /s/{form.storeSlug || "slug"} and {form.storeSlug || "slug"}.your-domain. Optional.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Plan</Label>
            <Select value={form.tier} onValueChange={(v) => set("tier", v as SubscriptionTier)}>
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
            <Label>Business type</Label>
            <Select value={form.businessMode} onValueChange={(v) => set("businessMode", v as BusinessMode)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="RESTAURANT">Restaurant</SelectItem>
                <SelectItem value="RETAIL">Retail</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">First branch</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="branch-name">Branch name</Label>
            <Input id="branch-name" required value={form.branchName} onChange={(e) => set("branchName", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="branch-code">Branch code</Label>
            <Input
              id="branch-code"
              required
              value={form.branchCode}
              onChange={(e) => set("branchCode", e.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="branch-address">Address</Label>
            <Input id="branch-address" value={form.branchAddress} onChange={(e) => set("branchAddress", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="branch-city">City</Label>
            <Input id="branch-city" value={form.branchCity} onChange={(e) => set("branchCity", e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Owner</CardTitle>
          <CardDescription>Gets the Admin role — the highest role inside the organization.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="owner-name">Full name</Label>
            <Input id="owner-name" required value={form.ownerName} onChange={(e) => set("ownerName", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="owner-email">Email</Label>
            <Input
              id="owner-email"
              type="email"
              required
              value={form.ownerEmail}
              onChange={(e) => set("ownerEmail", e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.push("/platform")} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create organization"}
        </Button>
      </div>
    </form>
  );
}
