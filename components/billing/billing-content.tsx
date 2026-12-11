"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { previewPlatformFeeBill } from "@/lib/actions/platform-fees";
import type {
  PlatformFeeBalance,
  PlatformFeeConfig,
  PlatformFeeSettlementRow,
} from "@/lib/platform-fees/queries";
import {
  FeePeriodPreview,
  FeeSettlementsTable,
  describeFeeRule,
  formatFeeMoney,
} from "@/components/billing/fee-period-preview";

export function BillingContent({
  balance,
  settlements,
}: {
  balance: PlatformFeeBalance & { config: PlatformFeeConfig | null };
  settlements: PlatformFeeSettlementRow[];
}) {
  const config = balance.config;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open balance</CardDescription>
            <CardTitle className="text-2xl">
              {formatFeeMoney(balance.feeTotal, balance.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {balance.entryCount} paid order{balance.entryCount === 1 ? "" : "s"} not yet billed
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Current rate</CardDescription>
            <CardTitle className="text-base">
              {config?.enabled ? describeFeeRule(config, balance.currency) : "No platform fee"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Complimentary orders are never charged. Refunded or cancelled orders are dropped from
            unpaid bills.
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Fees by period</CardTitle>
          <CardDescription>Unbilled fees for paid orders in the selected dates.</CardDescription>
        </CardHeader>
        <CardContent>
          <FeePeriodPreview loadPreview={previewPlatformFeeBill} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Past bills</CardTitle>
        </CardHeader>
        <CardContent>
          <FeeSettlementsTable rows={settlements} />
        </CardContent>
      </Card>
    </div>
  );
}
