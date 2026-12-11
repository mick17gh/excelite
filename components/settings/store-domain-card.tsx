"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Globe, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StoreUrlList } from "@/components/platform/store-url-list";
import {
  getStoreDomainSettings,
  updateStoreCustomDomain,
  verifyStoreCustomDomain,
  type StoreDomainSettings,
} from "@/lib/actions/store-domain";

/** Public store links and custom domain setup (Settings → Online store). */
export function StoreDomainCard({ canEdit }: { canEdit: boolean }) {
  const [settings, setSettings] = useState<StoreDomainSettings | null>(null);
  const [domain, setDomain] = useState("");
  const [pending, startTransition] = useTransition();

  const applyResult = useCallback((res: Awaited<ReturnType<typeof getStoreDomainSettings>>) => {
    if (!res.success) {
      toast.error(res.error);
      return;
    }
    setSettings(res.data);
    setDomain(res.data.domain.domain ?? "");
  }, []);

  const load = useCallback(async () => applyResult(await getStoreDomainSettings()), [applyResult]);

  useEffect(() => {
    let cancelled = false;
    getStoreDomainSettings().then((res) => {
      if (!cancelled) applyResult(res);
    });
    return () => {
      cancelled = true;
    };
  }, [applyResult]);

  if (!settings) {
    return (
      <div className="flex items-center gap-2 rounded-lg border p-3 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        Loading store links…
      </div>
    );
  }

  const status = settings.domain;

  const save = () =>
    startTransition(async () => {
      const res = await updateStoreCustomDomain(domain.trim() || null);
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      toast.success(res.data.domain ? "Domain saved. Add the DNS record below, then verify." : "Domain removed");
      await load();
    });

  const verify = () =>
    startTransition(async () => {
      const res = await verifyStoreCustomDomain();
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      if (res.data.verified) toast.success("Domain verified — your store is live on it");
      else toast.warning(res.data.message ?? "Not verified yet");
      await load();
    });

  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-semibold">Store links</p>
      </div>
      <StoreUrlList urls={settings.urls} />

      <div className="space-y-1.5 border-t pt-3">
        <Label htmlFor="store-custom-domain" className="text-xs">
          Custom domain
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="store-custom-domain"
            value={domain}
            placeholder="order.yourbusiness.com"
            disabled={!canEdit || pending}
            onChange={(e) => setDomain(e.target.value)}
            className="h-9"
          />
          {canEdit && (
            <Button variant="outline" size="sm" className="h-9" disabled={pending} onClick={save}>
              Save
            </Button>
          )}
          {canEdit && status.domain && !status.verified && status.automation && (
            <Button size="sm" className="h-9" disabled={pending} onClick={verify}>
              Verify
            </Button>
          )}
        </div>
        {status.domain && (
          <div className="rounded-md bg-muted/60 p-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium">{status.domain}</span>
              {status.verified ? (
                <Badge className="bg-emerald-100 text-emerald-700">Verified</Badge>
              ) : (
                <Badge variant="outline">Waiting for DNS</Badge>
              )}
            </div>
            {!status.verified && (
              <>
                <p className="mt-1 text-muted-foreground">At your domain provider, add:</p>
                {status.records.map((r) => (
                  <p key={`${r.type}-${r.name}`} className="font-mono">
                    {r.type} {r.name} → {r.value}
                  </p>
                ))}
                {!status.automation && (
                  <p className="mt-1 text-muted-foreground">ServGo support will confirm the domain once DNS is set.</p>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
