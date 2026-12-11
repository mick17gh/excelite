"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  previewOrganizationFeeBill,
  settleOrganizationFeePeriod,
  updateOrganizationPlatformFee,
  type OrganizationPlatformFees,
} from "@/lib/actions/platform";
import type { PlatformFeeBillPreview } from "@/lib/platform-fees/queries";
import {
  FeePeriodPreview,
  FeeSettlementsTable,
  formatFeeMoney,
  type FeePeriod,
} from "@/components/billing/fee-period-preview";

export function PlatformOrgFees({
  organizationId,
  fees,
}: {
  organizationId: string;
  fees: OrganizationPlatformFees;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({
    enabled: fees.config.enabled,
    mode: fees.config.mode,
    percent: String(fees.config.percent),
    flatAmount: String(fees.config.flatAmount),
    base: fees.config.base,
  });
  const [loaded, setLoaded] = useState<{ period: FeePeriod; preview: PlatformFeeBillPreview } | null>(
    null,
  );
  const [settleOpen, setSettleOpen] = useState(false);
  const [settleForm, setSettleForm] = useState({ paymentReference: "", note: "" });
  const [previewKey, setPreviewKey] = useState(0);

  const saveConfig = () => {
    startTransition(async () => {
      const result = await updateOrganizationPlatformFee({
        id: organizationId,
        enabled: form.enabled,
        mode: form.mode,
        percent: Number(form.percent) || 0,
        flatAmount: Number(form.flatAmount) || 0,
        base: form.base,
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success("Platform fee saved");
      router.refresh();
    });
  };

  const settle = () => {
    if (!loaded) return;
    startTransition(async () => {
      const result = await settleOrganizationFeePeriod({
        organizationId,
        ...loaded.period,
        paymentReference: settleForm.paymentReference,
        note: settleForm.note,
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `Recorded ${formatFeeMoney(result.data.amount, result.data.currency)} for ${result.data.entryCount} order(s)`,
      );
      setSettleOpen(false);
      setSettleForm({ paymentReference: "", note: "" });
      setLoaded(null);
      setPreviewKey((k) => k + 1);
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Platform fees</CardTitle>
        <CardDescription>
          A fee is recorded once per paid order (complimentary orders are skipped). Changing the
          rate only affects orders paid afterwards.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-5">
            <Switch
              id="fee-enabled"
              checked={form.enabled}
              onCheckedChange={(enabled) => setForm((f) => ({ ...f, enabled }))}
            />
            <Label htmlFor="fee-enabled">Charge platform fees</Label>
          </div>
          <div className="space-y-1.5">
            <Label>Mode</Label>
            <Select
              value={form.mode}
              onValueChange={(mode) => setForm((f) => ({ ...f, mode: mode as typeof f.mode }))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="PERCENT">Percent of order</SelectItem>
                <SelectItem value="FLAT">Flat per order</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {form.mode === "PERCENT" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="fee-percent">Percent</Label>
                <Input
                  id="fee-percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={form.percent}
                  onChange={(e) => setForm((f) => ({ ...f, percent: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Basis</Label>
                <Select
                  value={form.base}
                  onValueChange={(base) => setForm((f) => ({ ...f, base: base as typeof f.base }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AFTER_TAX">Order total (after tax)</SelectItem>
                    <SelectItem value="BEFORE_TAX">Subtotal (before tax)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="fee-flat">Amount per order</Label>
              <Input
                id="fee-flat"
                type="number"
                min={0}
                step="0.01"
                value={form.flatAmount}
                onChange={(e) => setForm((f) => ({ ...f, flatAmount: e.target.value }))}
              />
            </div>
          )}
          <div className="flex items-end">
            <Button type="button" onClick={saveConfig} disabled={pending}>
              Save fee
            </Button>
          </div>
        </div>

        <div className="rounded-lg border p-4">
          <p className="text-sm text-muted-foreground">Open balance (not yet paid)</p>
          <p className="text-2xl font-semibold">
            {formatFeeMoney(fees.openBalance.feeTotal, fees.openBalance.currency)}
          </p>
          <p className="text-xs text-muted-foreground">
            {fees.openBalance.entryCount} paid order{fees.openBalance.entryCount === 1 ? "" : "s"}
          </p>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-medium">Bill a period</h3>
          <FeePeriodPreview
            key={previewKey}
            loadPreview={(input) => previewOrganizationFeeBill({ organizationId, ...input })}
            onPeriodLoaded={(period, preview) => setLoaded({ period, preview })}
          />
          {loaded && loaded.preview.entryCount > 0 && (
            <Button type="button" variant="secondary" onClick={() => setSettleOpen(true)}>
              Mark period paid
            </Button>
          )}
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-medium">Past bills</h3>
          <FeeSettlementsTable rows={fees.settlements} />
        </div>
      </CardContent>

      <Dialog open={settleOpen} onOpenChange={setSettleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark period paid</DialogTitle>
            <DialogDescription>
              {loaded &&
                `${loaded.period.periodStart} to ${loaded.period.periodEnd}: ${formatFeeMoney(
                  loaded.preview.feeTotal,
                  loaded.preview.currency,
                )} across ${loaded.preview.entryCount} order(s). Refunded or cancelled orders in this period are excluded.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="settle-ref">Payment reference</Label>
              <Input
                id="settle-ref"
                placeholder="Bank / MoMo reference"
                value={settleForm.paymentReference}
                onChange={(e) => setSettleForm((f) => ({ ...f, paymentReference: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="settle-note">Note</Label>
              <Textarea
                id="settle-note"
                value={settleForm.note}
                onChange={(e) => setSettleForm((f) => ({ ...f, note: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSettleOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={settle} disabled={pending}>
              Record payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
