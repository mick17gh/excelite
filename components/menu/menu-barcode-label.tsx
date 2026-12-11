"use client";

import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { Button } from "@/components/ui/button";
import { Printer } from "lucide-react";
import { LabelPrintDialog } from "@/components/printing/label-print-dialog";

export { printMenuBarcodeLabel } from "@/lib/printing/browser-label";

interface MenuBarcodeLabelProps {
  sku: string;
  productName: string;
  price?: string;
  className?: string;
  showPrintButton?: boolean;
}

export function MenuBarcodeLabel({
  sku,
  productName,
  price,
  className,
  showPrintButton = false,
}: MenuBarcodeLabelProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    if (!svgRef.current || !sku.trim()) return;
    try {
      JsBarcode(svgRef.current, sku.trim().toUpperCase(), {
        format: "CODE128",
        displayValue: true,
        fontSize: 14,
        height: 60,
        margin: 8,
      });
    } catch {
      // Invalid SKU for barcode encoding — leave SVG empty
    }
  }, [sku]);

  if (!sku.trim()) return null;

  return (
    <div className={className}>
      <p className="text-sm font-medium text-center">{productName}</p>
      {price ? (
        <p className="text-xs text-muted-foreground text-center">{price}</p>
      ) : null}
      <div className="flex justify-center">
        <svg ref={svgRef} className="max-w-full" />
      </div>
      {showPrintButton ? (
        <div className="flex justify-center pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-lg"
            onClick={() => setPrintOpen(true)}
          >
            <Printer className="mr-2 h-3.5 w-3.5" />
            Print label
          </Button>
          <LabelPrintDialog
            open={printOpen}
            onOpenChange={setPrintOpen}
            label={{ sku, productName, price }}
          />
        </div>
      ) : null}
    </div>
  );
}
