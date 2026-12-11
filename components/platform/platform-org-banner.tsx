"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, LogOut, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  enterOrganization,
  exitOrganization,
  listOrganizationsForSwitcher,
} from "@/lib/actions/platform";

type OrgOption = { id: string; name: string; suspended: boolean };

/** Shown to platform staff while they are acting inside a client organization. */
export function PlatformOrgBanner({
  organizationId,
  organizationName,
}: {
  organizationId: string;
  organizationName: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [orgs, setOrgs] = useState<OrgOption[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listOrganizationsForSwitcher().then((res) => {
      if (!cancelled && res.success) setOrgs(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const switchTo = (id: string) => {
    if (id === organizationId) return;
    startTransition(async () => {
      const res = await enterOrganization(id);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    });
  };

  const exit = () => {
    startTransition(async () => {
      const res = await exitOrganization();
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      router.push("/platform");
      router.refresh();
    });
  };

  return (
    <div className="relative z-20 flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        Platform admin — viewing <strong>{organizationName}</strong>. Changes affect this client.
      </span>
      <div className="flex items-center gap-2">
        <ArrowLeftRight className="hidden h-4 w-4 sm:block" aria-hidden />
        <Select value={organizationId} onValueChange={switchTo} disabled={pending || !orgs}>
          <SelectTrigger className="h-8 w-44 bg-white text-xs dark:bg-amber-900" aria-label="Switch organization">
            <SelectValue placeholder={organizationName}>{organizationName}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(orgs ?? []).map((org) => (
              <SelectItem key={org.id} value={org.id}>
                {org.name}
                {org.suspended ? " (suspended)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" variant="outline" className="h-8 bg-white dark:bg-amber-900" onClick={exit} disabled={pending}>
          <LogOut className="mr-1 h-3.5 w-3.5" aria-hidden />
          Exit to platform
        </Button>
      </div>
    </div>
  );
}
