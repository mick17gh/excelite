"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  resolveDiscountAmount,
  validateDiscountValue,
  type DiscountMode,
} from "@/lib/services/auto-discount";

export type BranchDiscountFormValue = {
  enabled: boolean;
  mode: DiscountMode;
  value: number;
  name: string;
};

type Props = {
  idPrefix: string;
  title: string;
  description: string;
  namePlaceholder: string;
  value: BranchDiscountFormValue;
  onChange: (next: BranchDiscountFormValue) => void;
};

export function branchDiscountError(value: BranchDiscountFormValue): string | null {
  const result = validateDiscountValue(value.mode, value.value);
  return result.ok ? null : result.error;
}

export function BranchDiscountSection({
  idPrefix,
  title,
  description,
  namePlaceholder,
  value,
  onChange,
}: Props) {
  const error = branchDiscountError(value);
  const previewAmount = resolveDiscountAmount(
    { enabled: value.enabled, mode: value.mode, value: value.value },
    100,
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="space-y-0.5">
          <Label className="text-sm">{title}</Label>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(checked) => onChange({ ...value, enabled: checked })}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Type</Label>
          <Select
            value={value.mode}
            onValueChange={(mode) => onChange({ ...value, mode: mode as DiscountMode })}
            disabled={!value.enabled}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="PERCENT">Percent (%)</SelectItem>
              <SelectItem value="AMOUNT">Fixed amount</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-value`} className="text-xs">
            {value.mode === "PERCENT" ? "Percent off" : "Amount off"}
          </Label>
          <Input
            id={`${idPrefix}-value`}
            type="number"
            min="0"
            max={value.mode === "PERCENT" ? "100" : undefined}
            step="0.01"
            value={value.value}
            onChange={(e) => onChange({ ...value, value: parseFloat(e.target.value) || 0 })}
            disabled={!value.enabled}
            className="h-9"
            aria-invalid={Boolean(error)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-name`} className="text-xs">Label on receipt</Label>
          <Input
            id={`${idPrefix}-name`}
            value={value.name}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            placeholder={namePlaceholder}
            disabled={!value.enabled}
            className="h-9"
          />
        </div>
      </div>

      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : value.enabled ? (
        <p className="text-xs text-muted-foreground">
          On a GHS 100.00 order: {value.name.trim() || namePlaceholder} −GHS{" "}
          {previewAmount.toFixed(2)}, taken off before tax and delivery.
        </p>
      ) : null}
    </div>
  );
}
