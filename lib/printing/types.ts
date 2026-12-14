export type PrinterConnection = "USB" | "NETWORK";
export type PaperWidth = "MM_58" | "MM_76" | "MM_80";
export type PrinterRole = "RECEIPT" | "KITCHEN" | "LABEL" | "BOTH";

/** A configured branch printer, as sent to the browser. */
export type ThermalPrinterTarget = {
  id: string;
  label: string;
  role: PrinterRole;
  connection: PrinterConnection;
  paperWidth: PaperWidth;
  host: string | null;
  port: number;
  /** Hub-computer device path for USB printers (COM3, /dev/usb/lp0). Ignored by desktop Web Serial. */
  usbPath: string | null;
  printCopies: number;
  isDefaultReceipt: boolean;
  isActive: boolean;
  sortOrder: number;
};

/** What a screen needs to print for one branch. */
export type BranchPrintSetup = {
  printers: ThermalPrinterTarget[];
  /** Branch has an active print hub, so phones can print via network or hub USB. */
  hasPrintHub: boolean;
};

export type ThermalLabel = {
  sku: string;
  productName: string;
  price?: string | null;
};

export type PrintTargetResult = {
  printerId: string;
  label: string;
  ok: boolean;
  error?: string;
  /** Sent to the branch print hub but not confirmed printed yet. */
  queued?: boolean;
};

export type PrintJobResult = {
  printed: number;
  results: PrintTargetResult[];
};
