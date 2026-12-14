"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Loader2, Pencil, Plug, Plus, Printer, Trash2, Usb, Wifi } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import { useCurrency } from "@/contexts/currency-context";
import {
  createBranchPrinter,
  deleteBranchPrinter,
  listBranchPrinters,
  updateBranchPrinter,
  type BranchPrinterInput,
} from "@/lib/actions/branch-printers";
import { buildBarcodeLabelBytes } from "@/lib/printing/escpos/build-barcode-label";
import { buildReceiptBytes } from "@/lib/printing/escpos/build-receipt";
import { PAPER_WIDTH_LABELS } from "@/lib/printing/paper-width";
import { sendToPrinter } from "@/lib/printing/print-jobs";
import {
  PRINT_ROUTE_LABELS,
  getPrintRoutePreference,
  isLikelyMobileDevice,
  resolveNetworkDelivery,
  setPrintRoutePreference,
  type PrintRoutePreference,
} from "@/lib/printing/print-route";
import { getRelayUrl, setRelayUrl } from "@/lib/printing/relay-url";
import { BranchPrintHubs } from "@/components/branches/branch-print-hubs";
import { checkRelayHealth, probePrinter } from "@/lib/printing/transports/network-relay";
import { connectUsbPrinter, isWebSerialSupported } from "@/lib/printing/transports/web-serial";
import type { PaperWidth, PrinterRole, ThermalPrinterTarget } from "@/lib/printing/types";

const ROLE_LABELS: Record<PrinterRole, string> = {
  RECEIPT: "Receipts",
  KITCHEN: "Kitchen",
  LABEL: "Barcode labels",
  BOTH: "Receipts + kitchen",
};

const EMPTY_FORM: BranchPrinterInput = {
  label: "",
  role: "RECEIPT",
  connection: "NETWORK",
  paperWidth: "MM_80",
  host: "",
  port: 9100,
  usbPath: "",
  printCopies: 1,
  isDefaultReceipt: false,
  isActive: true,
  sortOrder: 0,
};

type RelayStatus = "checking" | "online" | "offline";

export function BranchPrintersPanel({ branchId, branchName }: { branchId: string; branchName: string }) {
  const { formatCurrency } = useCurrency();
  const [printers, setPrinters] = useState<ThermalPrinterTarget[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; form: BranchPrinterInput } | null>(null);
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [relayInput, setRelayInput] = useState("");
  const [relayStatus, setRelayStatus] = useState<RelayStatus>("checking");
  const [serialSupported, setSerialSupported] = useState(false);
  const [hasHub, setHasHub] = useState(false);
  const [routePref, setRoutePref] = useState<PrintRoutePreference>("auto");
  const [mobile, setMobile] = useState(false);

  const load = useCallback(async () => {
    const result = await listBranchPrinters(branchId);
    if (!result.success) {
      toast.error(result.error);
      setPrinters([]);
      return;
    }
    setPrinters(result.data.printers);
    setCanEdit(result.data.canEdit);
  }, [branchId]);

  const checkRelay = useCallback(async () => {
    setRelayStatus("checking");
    const health = await checkRelayHealth();
    setRelayStatus(health.ok ? "online" : "offline");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setRelayInput(getRelayUrl());
      setSerialSupported(isWebSerialSupported());
      setRoutePref(getPrintRoutePreference());
      setMobile(isLikelyMobileDevice());
    });
    void checkRelay();
  }, [checkRelay]);

  const save = () => {
    if (!editing) return;
    startTransition(async () => {
      const form = { ...editing.form, port: Number(editing.form.port) || 9100 };
      const result = editing.id
        ? await updateBranchPrinter(editing.id, form)
        : await createBranchPrinter(branchId, form);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(editing.id ? "Printer updated" : "Printer added");
      setEditing(null);
      await load();
    });
  };

  const remove = (printer: ThermalPrinterTarget) => {
    if (!window.confirm(`Remove ${printer.label}?`)) return;
    startTransition(async () => {
      const result = await deleteBranchPrinter(printer.id);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success("Printer removed");
      await load();
    });
  };

  const testPrint = async (printer: ThermalPrinterTarget) => {
    setBusyId(printer.id);
    try {
      const bytes =
        printer.role === "LABEL"
          ? buildBarcodeLabelBytes(
              { sku: "TEST-123", productName: "Test label", price: formatCurrency(9.99) },
              printer.paperWidth,
            )
          : buildReceiptBytes(
              {
                branchName,
                orderNumber: "TEST",
                createdAt: new Date().toISOString(),
                customerName: "Printer test",
                items: [
                  { name: "Sample item", quantity: 2, unitPrice: 12.5, lineTotal: 25 },
                  { name: "A longer item name that should wrap neatly", quantity: 1, lineTotal: 7.25 },
                ],
                subtotal: 32.25,
                total: 32.25,
                notes: `${printer.label} - ${PAPER_WIDTH_LABELS[printer.paperWidth]}`,
              },
              { paperWidth: printer.paperWidth, formatCurrency },
            );
      const network = resolveNetworkDelivery({
        preference: routePref,
        hasPrintHub: hasHub,
        relayStatus: relayStatus === "checking" ? "unknown" : relayStatus,
        mobile,
      });
      const { queued } = await sendToPrinter(printer, bytes, { kind: "TEST", network });
      if (queued) toast.info(`Test page queued on the print hub for ${printer.label}`);
      else toast.success(`Test page sent to ${printer.label}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Test print failed");
    } finally {
      setBusyId(null);
    }
  };

  const probe = async (printer: ThermalPrinterTarget) => {
    if (!printer.host) return;
    setBusyId(printer.id);
    const result = await probePrinter(printer.host, printer.port);
    setBusyId(null);
    if (result.ok) toast.success(`${printer.label} is reachable at ${printer.host}:${printer.port}`);
    else toast.error(result.error ?? "Printer is not reachable");
  };

  const connectUsb = async () => {
    try {
      await connectUsbPrinter();
      toast.success("USB printer connected in this browser");
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      toast.error(error instanceof Error ? error.message : "Could not connect to the USB printer");
    }
  };

  const saveRelay = () => {
    const url = setRelayUrl(relayInput);
    setRelayInput(url);
    void checkRelay();
  };

  const hasNetwork = printers?.some((p) => p.connection === "NETWORK") ?? false;
  const hasUsb = printers?.some((p) => p.connection === "USB") ?? false;
  const form = editing?.form;
  const setForm = (patch: Partial<BranchPrinterInput>) =>
    setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e));

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Printer className="h-4 w-4" aria-hidden />
            Thermal printers
          </CardTitle>
          <CardDescription>
            Receipt and label printers for {branchName}. Network printers need the ServGo print relay on
            each POS computer, or a print hub for phones and tablets.
          </CardDescription>
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing({ id: null, form: { ...EMPTY_FORM } })}>
            <Plus className="mr-1 h-4 w-4" aria-hidden />
            Add printer
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {printers === null ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading printers...
          </div>
        ) : printers.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No printers yet. Customers can still get receipts with the browser Print button.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {printers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
                {p.connection === "USB" ? (
                  <Usb className="h-4 w-4 text-muted-foreground" aria-hidden />
                ) : (
                  <Wifi className="h-4 w-4 text-muted-foreground" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{p.label}</span>
                    <Badge variant="outline">{ROLE_LABELS[p.role]}</Badge>
                    {p.isDefaultReceipt && <Badge variant="secondary">Default</Badge>}
                    {!p.isActive && <Badge variant="destructive">Off</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {p.connection === "USB" ? "USB" : `${p.host}:${p.port}`} ·{" "}
                    {PAPER_WIDTH_LABELS[p.paperWidth]} · {p.printCopies} cop{p.printCopies === 1 ? "y" : "ies"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {p.connection === "NETWORK" && (
                    <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => probe(p)}>
                      <Plug className="mr-1 h-3.5 w-3.5" aria-hidden />
                      Check connection
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => testPrint(p)}>
                    {busyId === p.id ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Printer className="mr-1 h-3.5 w-3.5" aria-hidden />
                    )}
                    Test print
                  </Button>
                  {canEdit && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${p.label}`}
                        onClick={() =>
                          setEditing({
                            id: p.id,
                            form: {
                              label: p.label,
                              role: p.role,
                              connection: p.connection,
                              paperWidth: p.paperWidth,
                              host: p.host ?? "",
                              port: p.port,
                              usbPath: p.usbPath ?? "",
                              printCopies: p.printCopies,
                              isDefaultReceipt: p.isDefaultReceipt,
                              isActive: p.isActive,
                              sortOrder: p.sortOrder,
                            },
                          })
                        }
                      >
                        <Pencil className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${p.label}`}
                        disabled={pending}
                        onClick={() => remove(p)}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <BranchPrintHubs branchId={branchId} onHubsChange={setHasHub} />

        <div className="grid gap-4 rounded-md border bg-muted/30 p-3 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="relay-url">Print relay on this computer</Label>
              <Badge
                variant={relayStatus === "online" ? "secondary" : relayStatus === "offline" ? "destructive" : "outline"}
              >
                {relayStatus === "online" ? "Relay connected" : relayStatus === "offline" ? "Relay offline" : "Checking..."}
              </Badge>
            </div>
            <div className="flex gap-2">
              <Input
                id="relay-url"
                value={relayInput}
                onChange={(e) => setRelayInput(e.target.value)}
                placeholder="http://127.0.0.1:9312"
              />
              <Button type="button" variant="outline" onClick={saveRelay}>
                Save
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Saved in this browser only.{hasNetwork ? " Needed for network printers." : ""}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>USB printer</Label>
            <div>
              <Button type="button" variant="outline" onClick={connectUsb} disabled={!serialSupported}>
                <Usb className="mr-1 h-4 w-4" aria-hidden />
                Connect USB printer
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {serialSupported
                ? `Pick the printer once; this browser remembers it.${hasUsb ? "" : " Add a USB printer above first."}`
                : "USB printing needs Chrome or Edge on a computer."}
            </p>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label>Network printers on this device print through</Label>
            <Select
              value={routePref}
              onValueChange={(v) => {
                const value = v as PrintRoutePreference;
                setRoutePref(value);
                setPrintRoutePreference(value);
              }}
            >
              <SelectTrigger className="md:w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PRINT_ROUTE_LABELS) as PrintRoutePreference[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    {PRINT_ROUTE_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Automatic uses the relay on computers and the print hub on phones and tablets (or when the relay is
              offline). Saved in this browser only.
            </p>
          </div>
        </div>
      </CardContent>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Edit printer" : "Add printer"}</DialogTitle>
            <DialogDescription>Thermal (ESC/POS) printer for {branchName}.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="printer-label">Name</Label>
                <Input
                  id="printer-label"
                  value={form.label}
                  placeholder="Counter receipt"
                  onChange={(e) => setForm({ label: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Used for</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ role: v as PrinterRole })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABELS) as PrinterRole[]).map((role) => (
                      <SelectItem key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Paper width</Label>
                <Select value={form.paperWidth} onValueChange={(v) => setForm({ paperWidth: v as PaperWidth })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(PAPER_WIDTH_LABELS) as PaperWidth[]).map((w) => (
                      <SelectItem key={w} value={w}>
                        {PAPER_WIDTH_LABELS[w]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Connection</Label>
                <Select
                  value={form.connection}
                  onValueChange={(v) => setForm({ connection: v as BranchPrinterInput["connection"] })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NETWORK">Network (LAN / Wi-Fi)</SelectItem>
                    <SelectItem value="USB">USB</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="printer-copies">Copies</Label>
                <Input
                  id="printer-copies"
                  type="number"
                  min={1}
                  max={5}
                  value={form.printCopies ?? 1}
                  onChange={(e) => setForm({ printCopies: Number(e.target.value) || 1 })}
                />
              </div>
              {form.connection === "NETWORK" && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="printer-host">Printer IP</Label>
                    <Input
                      id="printer-host"
                      value={form.host ?? ""}
                      placeholder="192.168.1.50"
                      onChange={(e) => setForm({ host: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="printer-port">Port</Label>
                    <Input
                      id="printer-port"
                      type="number"
                      value={form.port ?? 9100}
                      onChange={(e) => setForm({ port: Number(e.target.value) || 9100 })}
                    />
                  </div>
                </>
              )}
              {form.connection === "USB" && (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="printer-usb-path">Hub USB device path</Label>
                  <Input
                    id="printer-usb-path"
                    value={form.usbPath ?? ""}
                    placeholder={mobile ? "COM3 or /dev/usb/lp0" : "COM3 (Windows) or /dev/usb/lp0 (Linux)"}
                    onChange={(e) => setForm({ usbPath: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Path on the print-hub computer where this USB printer is plugged in. Required to print from
                    phones and tablets. Desktop Chrome can still use &quot;Connect USB printer&quot; without it.
                  </p>
                </div>
              )}
              {(form.role === "RECEIPT" || form.role === "BOTH") && (
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Switch
                    id="printer-default"
                    checked={Boolean(form.isDefaultReceipt)}
                    onCheckedChange={(v) => setForm({ isDefaultReceipt: v })}
                  />
                  <Label htmlFor="printer-default">Default receipt printer</Label>
                </div>
              )}
              <div className="flex items-center gap-2 sm:col-span-2">
                <Switch
                  id="printer-active"
                  checked={form.isActive !== false}
                  onCheckedChange={(v) => setForm({ isActive: v })}
                />
                <Label htmlFor="printer-active">Active</Label>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={pending}>
              {pending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
