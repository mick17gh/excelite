"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { Copy, Loader2, Plus, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useIntervalWhenVisible } from "@/hooks/use-interval-when-visible";
import {
  createPrintHub,
  deletePrintHub,
  listPrintHubs,
  type PrintHubSummary,
} from "@/lib/actions/print-hub";

function CopyBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-2 py-1.5 text-xs">{value}</code>
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-7 w-7 shrink-0"
          aria-label={`Copy ${label}`}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => toast.success("Copied"));
          }}
        >
          <Copy className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/** Branch print hubs: always-on computers that print jobs sent from phones and tablets. */
export function BranchPrintHubs({
  branchId,
  onHubsChange,
}: {
  branchId: string;
  onHubsChange?: (hasActiveHub: boolean) => void;
}) {
  const [hubs, setHubs] = useState<PrintHubSummary[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [origin, setOrigin] = useState("");
  const [pending, startTransition] = useTransition();

  const load = useCallback(async () => {
    const result = await listPrintHubs(branchId);
    if (!result.success) {
      setHubs([]);
      return;
    }
    setHubs(result.data.hubs);
    setCanEdit(result.data.canEdit);
    setConfigured(result.data.configured);
    onHubsChange?.(result.data.hubs.some((h) => h.isActive));
  }, [branchId, onHubsChange]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setOrigin(window.location.origin);
      return load();
    });
  }, [load]);

  useIntervalWhenVisible(() => void load(), 30_000, (hubs?.length ?? 0) > 0);

  const create = () => {
    startTransition(async () => {
      const result = await createPrintHub(branchId, name || "Print hub");
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setCreating(false);
      setName("");
      setCreated({ name: result.data.hub.name, token: result.data.token });
      await load();
    });
  };

  const remove = (hub: PrintHubSummary) => {
    if (!window.confirm(`Remove ${hub.name}? That computer will stop printing jobs for this branch.`)) return;
    startTransition(async () => {
      const result = await deletePrintHub(hub.id);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success("Print hub removed");
      await load();
    });
  };

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium">
            <Server className="h-4 w-4" aria-hidden />
            Print hub
          </p>
          <p className="text-xs text-muted-foreground">
            An always-on computer at the branch that prints for phones and tablets. It runs the ServGo
            print relay in hub mode.
          </p>
        </div>
        {canEdit && configured && (
          <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden />
            Add print hub
          </Button>
        )}
      </div>

      {!configured && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Print hubs aren&apos;t available yet: the server needs Upstash Redis
          (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).
        </p>
      )}

      {hubs === null ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading...
        </div>
      ) : hubs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No print hub. Phones and tablets can&apos;t use network printers until you add one.
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {hubs.map((hub) => (
            <li key={hub.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{hub.name}</span>
                  <Badge variant={hub.online ? "secondary" : "destructive"}>
                    {hub.online ? "Online" : "Offline"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Token {hub.tokenPrefix}… ·{" "}
                  {hub.lastSeenAt
                    ? `last seen ${formatDistanceToNow(new Date(hub.lastSeenAt), { addSuffix: true })}`
                    : "never connected"}
                  {hub.lastSeenVersion ? ` · relay ${hub.lastSeenVersion}` : ""}
                </p>
              </div>
              {canEdit && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove ${hub.name}`}
                  disabled={pending}
                  onClick={() => remove(hub)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add print hub</DialogTitle>
            <DialogDescription>
              Name the computer that will stay on at this branch, e.g. &quot;Back office PC&quot;.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="hub-name">Name</Label>
            <Input
              id="hub-name"
              value={name}
              placeholder="Back office PC"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button onClick={create} disabled={pending}>
              {pending ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={created !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Install {created?.name}</DialogTitle>
            <DialogDescription>
              Copy the token now. It won&apos;t be shown again; if you lose it, remove the hub and add a new one.
            </DialogDescription>
          </DialogHeader>
          {created && (
            <div className="space-y-3">
              <CopyBlock label="Hub token" value={created.token} />
              <p className="text-xs text-muted-foreground">
                On the hub computer, copy the servgo-print-relay folder, open a terminal in it and run:
              </p>
              <CopyBlock
                label="Windows (Command Prompt)"
                value={`install\\windows\\install.cmd -ServerUrl ${origin} -HubToken ${created.token}`}
              />
              <CopyBlock
                label="macOS"
                value={`SERVGO_URL=${origin} SERVGO_HUB_TOKEN=${created.token} ./install/macos/install.sh`}
              />
              <CopyBlock
                label="Linux / Raspberry Pi"
                value={`SERVGO_URL=${origin} SERVGO_HUB_TOKEN=${created.token} ./install/linux/install.sh`}
              />
              <p className="text-xs text-muted-foreground">
                The hub shows as Online here within a few seconds of starting.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setCreated(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
