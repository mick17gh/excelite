import JsBarcode from "jsbarcode";

/** Browser print dialog for one barcode label (58 mm page). */
export function printMenuBarcodeLabel({
  sku,
  productName,
  price,
}: {
  sku: string;
  productName: string;
  price?: string;
}) {
  const printWindow = window.open("", "_blank", "width=320,height=480");
  if (!printWindow) return;

  const container = printWindow.document.createElement("div");
  container.style.padding = "8px";
  container.style.textAlign = "center";
  container.style.fontFamily = "system-ui, sans-serif";

  const title = printWindow.document.createElement("p");
  title.textContent = productName;
  title.style.fontSize = "14px";
  title.style.fontWeight = "600";
  title.style.margin = "0 0 4px";
  container.appendChild(title);

  if (price) {
    const priceEl = printWindow.document.createElement("p");
    priceEl.textContent = price;
    priceEl.style.fontSize = "12px";
    priceEl.style.margin = "0 0 8px";
    priceEl.style.color = "#666";
    container.appendChild(priceEl);
  }

  const svg = printWindow.document.createElementNS("http://www.w3.org/2000/svg", "svg");
  container.appendChild(svg);

  try {
    JsBarcode(svg, sku.trim().toUpperCase(), {
      format: "CODE128",
      displayValue: true,
      fontSize: 14,
      height: 60,
      margin: 4,
      width: 1.5,
    });
  } catch {
    printWindow.close();
    return;
  }

  printWindow.document.body.appendChild(container);
  const style = printWindow.document.createElement("style");
  style.textContent = `
    @page { size: 58mm auto; margin: 4mm; }
    body { margin: 0; }
  `;
  printWindow.document.head.appendChild(style);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}
