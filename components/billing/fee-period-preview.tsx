"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TablePagination } from "@/components/ui/table-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  PlatformFeeBillPreview,
  PlatformFeeSettlementRow,
} from "@/lib/platform-fees/queries";

export type FeePeriod = { periodStart: string; periodEnd: string };

type PreviewResult =
  | { success: true; data: PlatformFeeBillPreview }
  | { success: false; error: string };

export function formatFeeMoney(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { timeZone: "UTC" });
}

function monthToDate(): FeePeriod {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return {
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: now.toISOString().slice(0, 10),
  };
}

const PAGE_SIZE = 25;

/** Period picker plus paginated list of billable fee rows (UTC dates, inclusive). */
export function FeePeriodPreview({
  loadPreview,
  onPeriodLoaded,
}: {
  loadPreview: (input: FeePeriod & { page: number; pageSize: number }) => Promise<PreviewResult>;
  onPeriodLoaded?: (period: FeePeriod, preview: PlatformFeeBillPreview) => void;
}) {
  const [period, setPeriod] = useState<FeePeriod>(monthToDate);
  const [preview, setPreview] = useState<PlatformFeeBillPreview | null>(null);
  const [pending, startTransition] = useTransition();

  const load = (page: number) => {
    startTransition(async () => {
      const result = await loadPreview({ ...period, page, pageSize: PAGE_SIZE });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setPreview(result.data);
      onPeriodLoaded?.(period, result.data);
    });
  };

  const totalPages = preview ? Math.max(1, Math.ceil(preview.entryCount / preview.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="fee-period-start">From (UTC)</Label>
          <Input
            id="fee-period-start"
            type="date"
            value={period.periodStart}
            onChange={(e) => setPeriod((p) => ({ ...p, periodStart: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fee-period-end">To (UTC)</Label>
          <Input
            id="fee-period-end"
            type="date"
            value={period.periodEnd}
            onChange={(e) => setPeriod((p) => ({ ...p, periodEnd: e.target.value }))}
          />
        </div>
        <Button type="button" onClick={() => load(1)} disabled={pending}>
          {pending ? "Loading..." : "Preview"}
        </Button>
      </div>

      {preview && (
        <>
          <p className="text-sm">
            <span className="font-medium">
              {formatFeeMoney(preview.feeTotal, preview.currency)}
            </span>{" "}
            <span className="text-muted-foreground">
              billable across {preview.entryCount} paid order{preview.entryCount === 1 ? "" : "s"}
            </span>
          </p>
          {preview.rows.length > 0 ? (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead className="hidden sm:table-cell">Branch</TableHead>
                    <TableHead className="hidden sm:table-cell">Source</TableHead>
                    <TableHead className="text-right">Basis</TableHead>
                    <TableHead className="text-right">Fee</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {preview.rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{formatDate(row.createdAt)}</TableCell>
                      <TableCell className="font-mono text-xs">{row.orderNumber}</TableCell>
                      <TableCell className="hidden sm:table-cell">{row.branchName}</TableCell>
                      <TableCell className="hidden sm:table-cell">
                        <Badge variant="outline">{row.source}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {formatFeeMoney(row.basisAmount, row.currency)}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatFeeMoney(row.feeAmount, row.currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {totalPages > 1 && (
                <TablePagination
                  currentPage={preview.page}
                  totalPages={totalPages}
                  totalItems={preview.entryCount}
                  pageSize={preview.pageSize}
                  onPageChange={load}
                />
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No billable fees in this period.</p>
          )}
        </>
      )}
    </div>
  );
}

export function FeeSettlementsTable({ rows }: { rows: PlatformFeeSettlementRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No bills settled yet.</p>;
  }
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Period</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="hidden sm:table-cell text-right">Orders</TableHead>
            <TableHead className="hidden md:table-cell">Reference</TableHead>
            <TableHead className="hidden md:table-cell">Recorded</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((s) => (
            <TableRow key={s.id}>
              <TableCell>
                {formatDate(s.periodStart)} – {formatDate(s.periodEnd)}
              </TableCell>
              <TableCell className="text-right font-medium">
                {formatFeeMoney(s.amount, s.currency)}
              </TableCell>
              <TableCell className="hidden sm:table-cell text-right">{s.entryCount}</TableCell>
              <TableCell className="hidden md:table-cell">
                <div>{s.paymentReference || "—"}</div>
                {s.note && <div className="text-xs text-muted-foreground">{s.note}</div>}
              </TableCell>
              <TableCell className="hidden md:table-cell text-muted-foreground">
                {new Date(s.createdAt).toLocaleDateString()}
                {s.createdByName ? ` by ${s.createdByName}` : ""}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function describeFeeRule(config: {
  mode: "PERCENT" | "FLAT";
  percent: number;
  flatAmount: number;
  base: "AFTER_TAX" | "BEFORE_TAX";
}, currency = "GHS"): string {
  if (config.mode === "FLAT") return `${formatFeeMoney(config.flatAmount, currency)} per paid order`;
  return `${config.percent}% of each paid order (${config.base === "BEFORE_TAX" ? "before tax" : "after tax"})`;
}
