"use client";

import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Loader2,
  X,
  Store,
  Clock,
  ChevronUp,
  ChevronDown,
  ChefHat,
  Send,
  WifiOff,
  ScanBarcode,
  ArrowLeft,
  ChevronRight,
  Camera,
} from "lucide-react";
import dynamic from "next/dynamic";
import { v4 as uuidv4 } from "uuid";
import {
  createPosOrder,
  sendToKitchen,
  getKitchenStations,
  checkoutPosOrder,
} from "@/lib/actions/pos";
import { createCheckoutTimer } from "@/lib/pos/checkout-timing";
import { getPosTableContext } from "@/lib/actions/tables";
import { savePosSnapshot, loadPosSnapshot, enqueuePosOutbox } from "@/lib/offline/pos-idb";
import { drainPosOutbox } from "@/lib/offline/pos-sync";
import { getBranchTaxRate, type BranchTaxSettings } from "@/lib/actions/tax";
import { computeOrderDiscount } from "@/lib/services/auto-discount";
import { computeOrderTaxAmounts } from "@/lib/services/tax-calculation";
import { OrderType, Role } from "@/lib/generated/prisma/client";
import { TableServicePanel } from "@/components/pos/table-service-panel";
import { useEffect, useCallback, useRef } from "react";
import { isMenuItemVisibleAtBranch } from "@/lib/menu/branch-availability";
import { useMenuStockAvailability } from "@/hooks/use-menu-stock-availability";
import { validateMenuItemStockForSale } from "@/lib/actions/menu-stock-availability";
import { useCurrency } from "@/contexts/currency-context";
import { useBranchCurrency } from "@/hooks/use-branch-currency";
import { useBranchRestrictions, filterBranchesForUser } from "@/hooks/use-branch-restrictions";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { PaymentModal, type PaymentData } from "@/components/pos/payment-modal";
import { ReceiptModal } from "@/components/pos/receipt-modal";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  type ClientMenuOptionGroup,
  applyDefaultSelections,
  buildLinePreview,
  posCartLineKey,
  validateOptionSelections,
} from "@/lib/menu-option-client";
import {
  type PosAddItemSheet,
  PosAddItemPanel,
  flattenSelections,
  selectionsFromIds,
} from "@/components/pos/pos-add-item-panel";
import { POS_MAX_LINE_QTY, parsePosQuantity } from "@/lib/pos/quantity";
import { isLikelyMobileDevice } from "@/lib/printing/print-route";
import { cn } from "@/lib/utils";
import {
  posBranchIconClass,
  posBranchSelectTriggerClass,
  posBranchSelectorWrapperClass,
  posCategoryChipClass,
  posOrderTypeButtonClass,
  posOrderTypeTabListClass,
  posPanelClass,
  posPanelHeaderClass,
  posSectionLabelClass,
  posToolbarClass,
} from "@/components/pos/pos-theme";
import { PosProductCard } from "@/components/pos/pos-product-card";
import { useBarcodeScanner } from "@/hooks/use-barcode-scanner";
import { buildSkuLookup, resolveBarcodeScan } from "@/lib/pos/barcode-lookup";
import {
  coercePosOrderType,
  getDefaultPosOrderType,
  getPosOrderTypesForMode,
  type BusinessMode,
} from "@/lib/business-mode";

const CameraBarcodeScanner = dynamic(
  () => import("@/components/inventory/camera-barcode-scanner").then((m) => m.CameraBarcodeScanner),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-1 items-center justify-center bg-black text-white/70">
        <Loader2 className="h-7 w-7 animate-spin" />
      </div>
    ),
  },
);

interface Branch {
  id: string;
  name: string;
  code: string;
  currency?: string | null;
}

interface MenuItem {
  id: string;
  name: string;
  sku?: string;
  category: string;
  price: number;
  imageUrl?: string | null;
  optionGroups?: ClientMenuOptionGroup[];
  availableAtAllBranches?: boolean;
  branchIds?: string[];
}

interface RecentOrder {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  openedAt: Date | string;
  branch: { name: string };
}

interface Customer {
  id: string;
  name: string;
  phone: string;
}

type StorefrontQrProp = { url: string } | null;

interface PosContentProps {
  branches: Branch[];
  menuItems: MenuItem[];
  recentOrders: RecentOrder[];
  customers: Customer[];
  storefrontQr?: StorefrontQrProp;
  allowComplimentary?: boolean;
  userRole?: Role;
  posBarcodeEnabled?: boolean;
  businessMode?: BusinessMode;
}

interface CartLine {
  lineKey: string;
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  menuItemOptionIds: string[];
  configurationLabel: string;
}

export function PosContent({
  branches,
  menuItems,
  recentOrders,
  customers,
  storefrontQr = null,
  allowComplimentary = false,
  userRole: userRoleProp = "STAFF",
  posBarcodeEnabled = false,
  businessMode = "RESTAURANT",
}: PosContentProps) {
  const { formatCurrency } = useCurrency();
  const { canViewAllBranches, userBranchId, userRole: sessionRole, isLoading: authLoading } =
    useBranchRestrictions();
  const userRole = userRoleProp || (sessionRole as Role);
  const [tableSessionId, setTableSessionId] = useState<string | null>(null);
  const [tableLabel, setTableLabel] = useState<string | null>(null);
  const [waiterOrderNote, setWaiterOrderNote] = useState("");
  const orderTypeOptions = useMemo(
    () => getPosOrderTypesForMode(businessMode),
    [businessMode],
  );

  /** Start true on server + first client paint to avoid hydration mismatch; sync from navigator in useEffect. */
  const [isOnline, setIsOnline] = useState(true);
  const [liveBranches, setLiveBranches] = useState(branches);
  const [liveMenuItems, setLiveMenuItems] = useState(menuItems);
  const [liveRecentOrders, setLiveRecentOrders] = useState(recentOrders);
  const [liveCustomers, setLiveCustomers] = useState(customers);
  
  // Filter branches based on user permissions
  const availableBranches = filterBranchesForUser(liveBranches, canViewAllBranches, userBranchId);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const onOnline = () => {
      setIsOnline(true);
      void drainPosOutbox().then((r) => {
        if (r.synced > 0) {
          toast.success(`Synced ${r.synced} offline order(s)`);
        }
      });
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const snap = await loadPosSnapshot();
        if (!cancelled && snap) {
          setLiveBranches(snap.branches as Branch[]);
          setLiveMenuItems(snap.menuItems as MenuItem[]);
          setLiveRecentOrders(snap.recentOrders as RecentOrder[]);
          setLiveCustomers(snap.customers as Customer[]);
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.onLine) return;
    setLiveBranches(branches);
    setLiveMenuItems(menuItems);
    setLiveRecentOrders(recentOrders);
    setLiveCustomers(customers);
    void savePosSnapshot({ branches, menuItems, recentOrders, customers });
    void drainPosOutbox();
  }, [branches, menuItems, recentOrders, customers]);

  useEffect(() => {
    if (!isOnline) return;
    void drainPosOutbox();
  }, [isOnline]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && typeof navigator !== "undefined" && navigator.onLine) {
        void drainPosOutbox();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const [branchId, setBranchId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [barcodeMode, setBarcodeMode] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [orderType, setOrderType] = useState<OrderType>(
    () => getDefaultPosOrderType(businessMode) as OrderType,
  );
  const [cart, setCart] = useState<CartLine[]>([]);
  const cartRef = useRef(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const [isPending, startTransition] = useTransition();
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  /** Variants + quantity for one product; a dialog, or a bottom sheet over the camera. */
  const [addSheet, setAddSheet] = useState<(PosAddItemSheet & { item: MenuItem }) | null>(null);
  const [addingLine, setAddingLine] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [editingQty, setEditingQty] = useState<{ lineKey: string; value: string } | null>(null);
  const addSheetRef = useRef(addSheet);
  useEffect(() => {
    addSheetRef.current = addSheet;
  }, [addSheet]);
  const [isRecentOrdersOpen, setIsRecentOrdersOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [branchTableServiceEnabled, setBranchTableServiceEnabled] = useState(false);

  useEffect(() => {
    if (!posBarcodeEnabled) {
      setBarcodeMode(false);
      setCameraOpen(false);
      return;
    }
    try {
      setBarcodeMode(sessionStorage.getItem("pos-barcode-mode") === "1");
    } catch {
      setBarcodeMode(false);
    }
  }, [posBarcodeEnabled]);

  const setBarcodeModePersisted = useCallback((next: boolean) => {
    setBarcodeMode(next);
    try {
      sessionStorage.setItem("pos-barcode-mode", next ? "1" : "0");
    } catch {
      // ignore storage errors
    }
    if (next) setSearch("");
    // Phones and tablets have no hardware scanner by default, so go straight to the camera.
    setCameraOpen(next && isLikelyMobileDevice());
  }, []);

  const showTablePanel =
    businessMode === "RESTAURANT" &&
    branchTableServiceEnabled &&
    orderType === "DINE_IN" &&
    Boolean(branchId);
  const waiterTableMode = showTablePanel && userRole === "WAITER";

  useEffect(() => {
    setOrderType((prev) => coercePosOrderType(businessMode, prev) as OrderType);
  }, [businessMode]);

  useEffect(() => {
    if (!branchId || businessMode !== "RESTAURANT") {
      setBranchTableServiceEnabled(false);
      return;
    }
    let cancelled = false;
    void getPosTableContext(branchId).then((res) => {
      if (!cancelled) {
        setBranchTableServiceEnabled(res.data?.enabled ?? false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [branchId, businessMode]);

  useEffect(() => {
    if (!showTablePanel) {
      setTableSessionId(null);
      setTableLabel(null);
      setWaiterOrderNote("");
    }
  }, [showTablePanel, branchId]);

  useEffect(() => {
    if (!isOnline && orderType === "DELIVERY") {
      setOrderType(getDefaultPosOrderType(businessMode) as OrderType);
    }
  }, [isOnline, orderType, businessMode]);

  // Auto-select user's branch if they're restricted, or first available branch
  useEffect(() => {
    if (!authLoading && availableBranches.length > 0 && !branchId) {
      if (!canViewAllBranches && userBranchId) {
        // Restricted users get their assigned branch
        setBranchId(userBranchId);
      } else {
        // Managers and admins get the first available branch
        setBranchId(availableBranches[0].id);
      }
    }
  }, [authLoading, canViewAllBranches, userBranchId, availableBranches, branchId]);

  // Auto-set currency based on selected branch
  useBranchCurrency(branchId, liveBranches);

  // Keyboard shortcuts
  useKeyboardShortcuts([
    {
      key: "Enter",
      action: () => {
        if (addSheet || cameraOpen || editingQty) return;
        if (cart.length > 0 && !isPending) {
          submitOrder();
        }
      },
      description: "Complete order",
    },
    {
      key: "Escape",
      action: () => {
        if (addSheet || cameraOpen || editingQty || isPaymentOpen) return;
        setCart([]);
        setSearch("");
      },
      description: "Clear cart",
    },
    {
      key: "f",
      ctrl: true,
      action: () => {
        if (barcodeMode) return;
        document.querySelector<HTMLInputElement>('input[placeholder*="Search"]')?.focus();
      },
      description: "Focus search",
    },
  ]);

  const branchVisibleMenu = useMemo(() => {
    if (!branchId) return [];
    return liveMenuItems.filter((m) =>
      isMenuItemVisibleAtBranch(
        {
          availableAtAllBranches: m.availableAtAllBranches ?? true,
          branchIds: m.branchIds ?? [],
        },
        branchId
      )
    );
  }, [liveMenuItems, branchId]);

  const branchMenuIds = useMemo(
    () => branchVisibleMenu.map((m) => m.id),
    [branchVisibleMenu]
  );
  const {
    blocking: stockBlocking,
    unsellableIds,
    isSellable,
    loading: stockLoading,
    refresh: refreshStockAvailability,
  } = useMenuStockAvailability(branchId, branchMenuIds, true);

  useEffect(() => {
    if (!branchId || !stockBlocking || stockLoading) return;
    setCart((prev) => {
      const next = prev.filter((line) => !unsellableIds.has(line.menuItemId));
      if (next.length < prev.length) {
        toast.info("Removed out-of-stock items from cart");
      }
      return next;
    });
  }, [branchId, stockBlocking, stockLoading, unsellableIds]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(branchVisibleMenu.map((m) => m.category))).sort();
    const categoryCounts = cats.map((cat) => ({
      name: cat,
      count: branchVisibleMenu.filter((m) => m.category === cat).length,
    }));
    return categoryCounts;
  }, [branchVisibleMenu]);

  const filteredMenu = useMemo(() => {
    let filtered = branchVisibleMenu;
    const q = search.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.sku?.toLowerCase().includes(q),
      );
    }
    if (selectedCategory !== "all") {
      filtered = filtered.filter((m) => m.category === selectedCategory);
    }
    return filtered;
  }, [branchVisibleMenu, search, selectedCategory]);

  const prevBranchIdRef = useRef<string | null>(null);
  const handleBranchChange = (nextBranchId: string) => {
    if (
      prevBranchIdRef.current &&
      nextBranchId &&
      prevBranchIdRef.current !== nextBranchId
    ) {
      setCart((prev) => {
        const next = prev.filter((line) => {
          const item = liveMenuItems.find((m) => m.id === line.menuItemId);
          if (!item) return false;
          return isMenuItemVisibleAtBranch(
            {
              availableAtAllBranches: item.availableAtAllBranches ?? true,
              branchIds: item.branchIds ?? [],
            },
            nextBranchId
          );
        });
        if (next.length < prev.length) {
          toast.info("Removed items not sold at this branch");
        }
        return next;
      });
    }
    prevBranchIdRef.current = nextBranchId;
    setBranchId(nextBranchId);
  };

  useEffect(() => {
    if (branchId) {
      prevBranchIdRef.current = branchId;
    }
  }, [branchId]);

  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = Math.round(cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0) * 100) / 100;

  const commitCartLine = async (item: MenuItem, draftOptionIds: string[], quantity = 1) => {
    const groups = item.optionGroups;
    const withDefs = applyDefaultSelections(groups, draftOptionIds);
    const err = validateOptionSelections(groups, withDefs);
    if (err) {
      toast.error(err);
      return false;
    }
    const preview = buildLinePreview(item.price, groups, withDefs);
    const lineKey = posCartLineKey(item.id, preview.configurationKey);
    const inCart = cartRef.current.find((p) => p.lineKey === lineKey)?.quantity ?? 0;
    if (inCart + quantity > POS_MAX_LINE_QTY) {
      toast.error(`At most ${POS_MAX_LINE_QTY} of one item per order`);
      return false;
    }
    if (branchId && stockBlocking) {
      const stockResult = await validateMenuItemStockForSale(
        branchId,
        item.id,
        inCart + quantity,
        withDefs
      );
      if (!stockResult.success) {
        toast.error(stockResult.error || "Item is out of stock");
        return false;
      }
    }
    setCart((prev) => {
      const idx = prev.findIndex((p) => p.lineKey === lineKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [
        ...prev,
        {
          lineKey,
          menuItemId: item.id,
          name: item.name,
          unitPrice: preview.unitPrice,
          quantity,
          menuItemOptionIds: preview.menuItemOptionIds,
          configurationLabel: preview.configurationLabel,
        },
      ];
    });
    toast.success(quantity > 1 ? `${quantity} × ${item.name} added` : `${item.name} added`, { duration: 1500 });
    return true;
  };

  const openAddSheet = (item: MenuItem, preselectOptionIds: string[] = []) => {
    const ids = applyDefaultSelections(item.optionGroups, preselectOptionIds);
    setAddSheet({ item, selections: selectionsFromIds(item.optionGroups, ids), quantity: "1" });
  };

  const requestAddToCart = (item: MenuItem) => {
    if (stockBlocking && !isSellable(item.id)) {
      toast.error(`${item.name} is out of stock at this branch`);
      return;
    }
    if (item.optionGroups?.length) {
      openAddSheet(item);
      return;
    }
    void commitCartLine(item, []);
  };

  const confirmAddSheet = async (sheet = addSheetRef.current) => {
    if (!sheet) return false;
    const quantity = parsePosQuantity(sheet.quantity);
    if (!quantity) {
      toast.error(`Enter a quantity from 1 to ${POS_MAX_LINE_QTY}`);
      return false;
    }
    setAddingLine(true);
    try {
      const ok = await commitCartLine(
        sheet.item,
        flattenSelections(sheet.item.optionGroups, sheet.selections),
        quantity,
      );
      if (ok) setAddSheet(null);
      return ok;
    } finally {
      setAddingLine(false);
    }
  };

  const skuLookup = useMemo(
    () => buildSkuLookup(branchVisibleMenu),
    [branchVisibleMenu],
  );

  /**
   * Hardware scanner: products without variants are added at once, the rest open the sheet.
   * Camera: every scan opens the sheet (for quantity). Scanning the next product adds the
   * current one as it stands, unless it has variants, which the cashier must confirm.
   */
  const handleBarcodeScan = async (raw: string) => {
    if (!posBarcodeEnabled || !barcodeMode || addingLine) return;

    const result = resolveBarcodeScan(raw, skuLookup);
    if (result.action === "not_found") {
      toast.error("No product found for this barcode");
      return;
    }
    const { item } = result;
    if (stockBlocking && !isSellable(item.id)) {
      toast.error(`${item.name} is out of stock at this branch`);
      return;
    }
    const preselect = result.action === "choose" ? result.optionIds : [];

    const current = addSheetRef.current;
    if (current) {
      const picked = flattenSelections(current.item.optionGroups, current.selections);
      if (current.item.id === item.id && preselect.every((id) => picked.includes(id))) {
        const quantity = Math.min(POS_MAX_LINE_QTY, (parsePosQuantity(current.quantity) ?? 0) + 1);
        setAddSheet({ ...current, quantity: String(quantity) });
        return;
      }
      if (current.item.optionGroups?.length) {
        toast.error(`Choose the options for ${current.item.name} and tap Add first`);
        return;
      }
      if (!(await confirmAddSheet(current))) return;
    }

    if (result.action === "add" && !cameraOpen) {
      void commitCartLine(item, []);
      return;
    }
    openAddSheet(item, preselect);
  };

  useBarcodeScanner({
    enabled:
      posBarcodeEnabled &&
      barcodeMode &&
      (!addSheet || cameraOpen) &&
      !editingQty &&
      !isPaymentOpen,
    onScan: (code) => void handleBarcodeScan(code),
  });

  const setQty = (lineKey: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((l) => l.lineKey !== lineKey));
      return;
    }
    setCart((prev) => prev.map((l) => (l.lineKey === lineKey ? { ...l, quantity: qty } : l)));
  };

  const commitEditingQty = () => {
    const editing = editingQty;
    if (!editing) return;
    setEditingQty(null);
    const line = cartRef.current.find((l) => l.lineKey === editing.lineKey);
    if (!line) return;
    const qty = parsePosQuantity(editing.value);
    if (qty === null) {
      toast.error(`Enter a quantity from 1 to ${POS_MAX_LINE_QTY}`);
      return;
    }
    if (qty === line.quantity) return;
    if (qty > line.quantity && branchId && stockBlocking) {
      void validateMenuItemStockForSale(branchId, line.menuItemId, qty, line.menuItemOptionIds).then((res) => {
        if (res.success) setQty(line.lineKey, qty);
        else toast.error(res.error || "Not enough stock for that quantity");
      });
      return;
    }
    setQty(line.lineKey, qty);
  };

  const removeFromCart = (lineKey: string) => {
    setCart((prev) => prev.filter((l) => l.lineKey !== lineKey));
  };

  const clearCart = () => {
    setCart([]);
  };

  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mixes serialized Order and offline queue receipt
  const [completedOrder, setCompletedOrder] = useState<any>(null);
  
  // Kitchen integration state
  const [kitchenStations, setKitchenStations] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedStation, setSelectedStation] = useState<string>("");
  const [sendingToKitchen, setSendingToKitchen] = useState(false);
  const [autoSendToKitchen, setAutoSendToKitchen] = useState(true);
  
  // Tax settings state
  const [taxSettings, setTaxSettings] = useState<BranchTaxSettings>({
    rate: 12.5,
    name: "VAT",
    enabled: true,
    inclusive: false,
    showTaxOnReceipt: true,
    taxNumber: null,
    showTaxNumberOnReceipt: false,
    autoDiscountEnabled: false,
    autoDiscountMode: "PERCENT",
    autoDiscountValue: 0,
    autoDiscountName: "Discount",
    storefrontDiscountEnabled: false,
    storefrontDiscountMode: "PERCENT",
    storefrontDiscountValue: 0,
    storefrontDiscountName: "Online discount",
  });

  const cartDiscount = computeOrderDiscount({
    branch: taxSettings,
    lineTotal: cartSubtotal,
    source: "POS",
  });
  const cartDiscountLabel = cartDiscount.autoLabel ?? "Discount";
  const taxAmounts = computeOrderTaxAmounts({
    lineTotal: cartSubtotal,
    discount: cartDiscount.total,
    ratePercent: taxSettings.rate,
    enabled: taxSettings.enabled,
    inclusive: taxSettings.inclusive,
  });
  const { subtotal: cartNetSubtotal, tax, total } = taxAmounts;
  const cartDiscountRow =
    cartDiscount.total > 0 ? (
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">{cartDiscountLabel}</span>
        <span className="text-red-500">-{formatCurrency(cartDiscount.total)}</span>
      </div>
    ) : null;

  // Load kitchen stations and tax settings when branch changes
  const loadKitchenStations = useCallback(async (branchId: string) => {
    if (!branchId) return;
    const result = await getKitchenStations(branchId);
    if (result.success && result.data) {
      setKitchenStations(result.data);
      if (result.data.length > 0) {
        if (!selectedStation) {
          setSelectedStation(result.data[0].id);
        }
      } else {
        // No stations for this branch: disable kitchen auto-send and clear selection.
        setAutoSendToKitchen(false);
        setSelectedStation("");
      }
    }
  }, [selectedStation]);

  const loadTaxSettings = useCallback(async (branchId: string) => {
    if (!branchId) return;
    const settings = await getBranchTaxRate(branchId);
    setTaxSettings(settings);
  }, []);
  
  useEffect(() => {
    if (branchId) {
      loadKitchenStations(branchId);
      loadTaxSettings(branchId);
    }
  }, [branchId, loadKitchenStations, loadTaxSettings]);

  const submitOrder = () => {
    if (!branchId) return toast.error("Select a branch");
    if (cart.length === 0) return toast.error("Cart is empty");
    if (showTablePanel && !tableSessionId) {
      return toast.error("Select or seat a table first");
    }
    if (waiterTableMode) {
      placeTableOrderOnly();
      return;
    }
    setIsPaymentOpen(true);
  };

  const placeTableOrderOnly = () => {
    if (!branchId || !tableSessionId) return;
    startTransition(async () => {
      try {
        const result = await createPosOrder({
          branchId,
          type: "DINE_IN",
          tableSessionId,
          notes: waiterOrderNote.trim() || undefined,
          items: cart.map((l) => ({
            menuItemId: l.menuItemId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            menuItemOptionIds: l.menuItemOptionIds,
          })),
          sendToKitchen: autoSendToKitchen,
          stationId: selectedStation || undefined,
        });
        if (!result.success || !result.data) {
          toast.error(result.error || "Failed to place order");
          return;
        }
        if (autoSendToKitchen) {
          toast.success(`Order #${result.data.orderNumber} sent to kitchen`);
        } else {
          toast.success(`Order #${result.data.orderNumber} placed on table ${tableLabel ?? ""}`);
        }
        setCart([]);
        setMobileCartOpen(false);
        setWaiterOrderNote("");
        void refreshStockAvailability();
      } catch {
        toast.error("Failed to place order");
      }
    });
  };

  const handlePaymentComplete = async (paymentData: PaymentData) => {
    const online = typeof navigator !== "undefined" && navigator.onLine;
    const branch = liveBranches.find((b) => b.id === branchId);

    const queueOffline = async () => {
      if (
        paymentData.paymentMethod !== "CASH" ||
        (paymentData.tenders && (paymentData.tenders.length > 1 || paymentData.tenders.some((t) => t.method !== "CASH")))
      ) {
        toast.error("Offline checkout is cash only (single payment)");
        return;
      }
      if ((paymentData.orderType as OrderType) === "DELIVERY") {
        toast.error("Delivery orders cannot be completed offline");
        return;
      }
      const clientMutationId = uuidv4();
      const createPayload = {
        branchId,
        type: paymentData.orderType as OrderType,
        tableSessionId:
          paymentData.orderType === "DINE_IN" ? tableSessionId ?? undefined : undefined,
        customerId: paymentData.customerId,
        customerName: paymentData.customerName,
        items: cart.map((l) => ({
          menuItemId: l.menuItemId,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          menuItemOptionIds: l.menuItemOptionIds,
        })),
        paymentMethod: paymentData.paymentMethod,
        notes: paymentData.notes,
        sendToKitchen: autoSendToKitchen,
        stationId: selectedStation || undefined,
        deliveryFee: paymentData.deliveryFee,
        deliveryAddress: paymentData.deliveryAddress,
        deliveryPhone: paymentData.deliveryPhone,
        deliveryNotes: paymentData.deliveryNotes,
      };
      await enqueuePosOutbox({
        clientMutationId,
        createdAt: Date.now(),
        payload: {
          create: createPayload,
          amountReceived: paymentData.amountPaid,
          tip: 0,
          skipStatusComplete: autoSendToKitchen,
        },
      });
      setCompletedOrder({
        syncPending: true,
        clientMutationId,
        orderNumber: `OFFLINE-${clientMutationId.slice(0, 8).toUpperCase()}`,
        type: paymentData.orderType,
        paymentMethod: paymentData.paymentMethod,
        total,
        subtotal: cartNetSubtotal,
        tax,
        discount: cartDiscount.total,
        autoDiscountAmount: cartDiscount.autoAmount,
        autoDiscountLabel: cartDiscount.autoLabel,
        taxInclusive: taxSettings.inclusive,
        showTaxOnReceipt: taxSettings.showTaxOnReceipt,
        taxNumber: taxSettings.taxNumber,
        showTaxNumberOnReceipt: taxSettings.showTaxNumberOnReceipt,
        taxName: taxSettings.name,
        taxRate: taxSettings.rate,
        branch: branch
          ? {
              name: branch.name,
              code: branch.code,
              taxInclusive: taxSettings.inclusive,
              showTaxOnReceipt: taxSettings.showTaxOnReceipt,
              taxNumber: taxSettings.taxNumber,
              showTaxNumberOnReceipt: taxSettings.showTaxNumberOnReceipt,
              taxName: taxSettings.name,
              taxRate: taxSettings.rate,
            }
          : {},
        createdAt: new Date().toISOString(),
        customerName: paymentData.customerName,
        items: cart.map((l) => ({
          menuItem: { name: l.name },
          configurationLabel: l.configurationLabel || null,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          lineTotal: l.unitPrice * l.quantity,
        })),
        change: paymentData.change,
      });
      setIsPaymentOpen(false);
      setIsReceiptOpen(true);
      toast.message("Order queued for sync", {
        description: "Will upload when you are back online.",
      });
      setCart([]);
      setMobileCartOpen(false);
    };

    startTransition(async () => {
      if (!online) {
        await queueOffline();
        return;
      }

      // Show receipt immediately from cart totals; swap in server order when ready.
      const checkoutItems = cart.map((l) => ({
        menuItemId: l.menuItemId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        menuItemOptionIds: l.menuItemOptionIds,
      }));
      const receiptItems = cart.map((l) => ({
        menuItem: { name: l.name },
        configurationLabel: l.configurationLabel || null,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        lineTotal: l.unitPrice * l.quantity,
      }));
      setCompletedOrder({
        orderNumber: "…",
        type: paymentData.orderType,
        paymentMethod: paymentData.paymentMethod,
        payments: paymentData.tenders?.map((t) => ({
          paymentMethod: t.method,
          amount: t.amount,
        })),
        total,
        subtotal: cartNetSubtotal,
        tax,
        discount: cartDiscount.total,
        autoDiscountAmount: cartDiscount.autoAmount,
        autoDiscountLabel: cartDiscount.autoLabel,
        deliveryFee: paymentData.deliveryFee ?? 0,
        taxInclusive: taxSettings.inclusive,
        showTaxOnReceipt: taxSettings.showTaxOnReceipt,
        taxNumber: taxSettings.taxNumber,
        showTaxNumberOnReceipt: taxSettings.showTaxNumberOnReceipt,
        taxName: taxSettings.name,
        taxRate: taxSettings.rate,
        branch: branch
          ? {
              name: branch.name,
              code: branch.code,
              taxInclusive: taxSettings.inclusive,
              showTaxOnReceipt: taxSettings.showTaxOnReceipt,
              taxNumber: taxSettings.taxNumber,
              showTaxNumberOnReceipt: taxSettings.showTaxNumberOnReceipt,
              taxName: taxSettings.name,
              taxRate: taxSettings.rate,
            }
          : {},
        createdAt: new Date().toISOString(),
        customerName: paymentData.customerName,
        items: receiptItems,
        change: paymentData.change,
        notes: paymentData.notes,
        finalizing: true,
      });
      setIsPaymentOpen(false);
      setIsReceiptOpen(true);
      setCart([]);
      setMobileCartOpen(false);

      try {
        const timer = createCheckoutTimer("client checkoutPosOrder");
        const result = await checkoutPosOrder({
          branchId,
          type: paymentData.orderType as OrderType,
          tableSessionId:
            paymentData.orderType === "DINE_IN" ? tableSessionId ?? undefined : undefined,
          customerId: paymentData.customerId,
          customerName: paymentData.customerName,
          items: checkoutItems,
          paymentMethod: paymentData.paymentMethod,
          notes: paymentData.notes,
          sendToKitchen: autoSendToKitchen,
          stationId: selectedStation || undefined,
          deliveryFee: paymentData.deliveryFee,
          deliveryAddress: paymentData.deliveryAddress,
          deliveryPhone: paymentData.deliveryPhone,
          deliveryNotes: paymentData.deliveryNotes,
          amountReceived: paymentData.amountPaid,
          tip: 0,
          createSale: true,
          tenders: paymentData.tenders,
          complimentaryReason: paymentData.complimentaryReason,
        });
        timer.step("serverAction");
        timer.done();
        if (!result.success) {
          toast.error(result.error || "Failed to complete order");
          setIsReceiptOpen(false);
          setCompletedOrder(null);
          return;
        }

        const { order, payment } = result.data;
        setCompletedOrder({
          ...order,
          paymentMethod: payment.paymentMethod ?? paymentData.paymentMethod,
          payments: paymentData.tenders?.map((t) => ({
            paymentMethod: t.method,
            amount: t.amount,
          })),
          change: payment.change ?? paymentData.change,
          finalizing: false,
        });

        if (autoSendToKitchen) {
          toast.success("Order sent to kitchen", {
            description: `Order #${order.orderNumber} sent to kitchen display`,
          });
        } else {
          toast.success("Order completed successfully", {
            description: `Order #${order.orderNumber}`,
          });
        }
        void refreshStockAvailability();
      } catch (e) {
        console.warn("[POS] Network error, queueing offline:", e);
        setIsReceiptOpen(false);
        setCompletedOrder(null);
        await queueOffline();
      }
    });
  };
  
  const handleSendToKitchen = async (orderId: string) => {
    if (!orderId) return;
    setSendingToKitchen(true);
    try {
      const result = await sendToKitchen(orderId, undefined, selectedStation || undefined);
      if (result.success) {
        toast.success("Sent to kitchen", {
          description: `Ticket created for ${result.data?.itemCount} items`,
        });
      } else {
        toast.error(result.error || "Failed to send to kitchen");
      }
    } finally {
      setSendingToKitchen(false);
    }
  };

  const selectedBranch = liveBranches.find((b) => b.id === branchId);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {!isOnline ? (
        <Alert className="shrink-0 border-amber-500/40 bg-amber-500/8 py-2.5 rounded-xl">
          <WifiOff className="h-4 w-4 text-amber-700" />
          <AlertDescription className="text-sm text-amber-950 dark:text-amber-100">
            Offline mode: using the last saved menu and prices. Checkout is cash only; orders sync when you reconnect.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex min-h-0 flex-1 gap-3 md:gap-4">
      {/* Left Panel - Menu */}
      <div className={cn(posPanelClass, "flex-1 flex flex-col min-w-0")}>
        {showTablePanel && (
          <TableServicePanel
            branchId={branchId}
            activeSessionId={tableSessionId}
            onSessionChange={(id, label) => {
              setTableSessionId(id);
              setTableLabel(label);
            }}
          />
        )}
        {/* Header Controls */}
        <div className={posToolbarClass}>
          <div className="flex flex-col gap-2">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className={cn(posBranchSelectorWrapperClass, "min-w-0 flex-1 lg:max-w-[300px]")}>
                <div className={posBranchIconClass}>
                  <Store className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground leading-none mb-0.5">
                    Branch
                  </p>
                  <Select value={branchId} onValueChange={handleBranchChange}>
                    <SelectTrigger className={posBranchSelectTriggerClass}>
                      <SelectValue placeholder="Select branch" className="truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {liveBranches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div
                className={cn(posOrderTypeTabListClass, "ml-auto h-11 shrink-0")}
                role="group"
                aria-label={businessMode === "RETAIL" ? "Sale type" : "Order type"}
              >
                {orderTypeOptions.map((type) => {
                  const Icon = type.icon;
                  const isActive = orderType === type.value;
                  return (
                    <Button
                      key={`${type.value}-${type.label}`}
                      variant="ghost"
                      size="sm"
                      className={cn(posOrderTypeButtonClass(isActive), "px-2.5 sm:px-3.5")}
                      disabled={!isOnline && type.value === "DELIVERY"}
                      onClick={() => setOrderType(type.value as OrderType)}
                      title={type.label}
                      aria-label={type.label}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="hidden sm:inline">{type.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {kitchenStations.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className={cn(posSectionLabelClass, "hidden sm:block shrink-0")}>
                  Kitchen
                </p>
                <Button
                  variant={autoSendToKitchen ? "default" : "outline"}
                  size="sm"
                  className={cn(
                    "h-9 rounded-lg px-2.5 sm:px-3",
                    autoSendToKitchen && "servgo-header-gradient text-white shadow-sm shadow-[#0066FF]/20",
                  )}
                  onClick={() => setAutoSendToKitchen(!autoSendToKitchen)}
                  title="Toggle auto-send to kitchen"
                  aria-label="Toggle auto-send to kitchen"
                >
                  <ChefHat className="h-4 w-4 sm:mr-1.5" />
                  <span className="hidden sm:inline">Kitchen</span>
                </Button>
                <Select value={selectedStation} onValueChange={setSelectedStation}>
                  <SelectTrigger className="w-[104px] sm:w-[120px] h-9 text-xs rounded-lg">
                    <SelectValue placeholder="Station" />
                  </SelectTrigger>
                  <SelectContent>
                    {kitchenStations.map((station) => (
                      <SelectItem key={station.id} value={station.id}>
                        {station.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        </div>

        {/* Search */}
        <div className="relative px-3 md:px-4 pt-3 shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={barcodeMode ? "Scan barcode…" : "Search products..."}
                value={search}
                onChange={(e) => {
                  if (!barcodeMode) setSearch(e.target.value);
                }}
                readOnly={barcodeMode}
                data-barcode-capture={barcodeMode ? "true" : undefined}
                className={cn(
                  "pl-10 h-11 text-base bg-background rounded-xl border-border/80 focus-visible:ring-[#0066FF]/30",
                  barcodeMode && "border-[#0066FF] ring-1 ring-[#0066FF]/30",
                )}
              />
              {search && !barcodeMode ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 p-0"
                  onClick={() => setSearch("")}
                >
                  <X className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            {posBarcodeEnabled ? (
              <Button
                type="button"
                variant={barcodeMode ? "default" : "outline"}
                className={cn(
                  "h-11 rounded-xl shrink-0",
                  barcodeMode && "bg-[#0066FF] hover:bg-[#0052CC] text-white",
                )}
                onClick={() => setBarcodeModePersisted(!barcodeMode)}
              >
                <ScanBarcode className="h-4 w-4" />
                <span className="ml-2 hidden sm:inline">
                  {barcodeMode ? "Scanning" : "Barcode"}
                </span>
              </Button>
            ) : null}
            {posBarcodeEnabled && barcodeMode ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-xl shrink-0 border-[#0066FF]/40 text-[#0052CC]"
                onClick={() => setCameraOpen(true)}
                title="Scan with the camera"
                aria-label="Scan with the camera"
              >
                <Camera className="h-4 w-4" />
                <span className="ml-2 hidden sm:inline">Camera</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex gap-2 px-3 md:px-4 py-3 shrink-0 overflow-x-auto">
          <button
            type="button"
            className={posCategoryChipClass(selectedCategory === "all")}
            onClick={() => setSelectedCategory("all")}
          >
            All ({branchVisibleMenu.length})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.name}
              type="button"
              className={posCategoryChipClass(selectedCategory === cat.name)}
              onClick={() => setSelectedCategory(cat.name)}
            >
              {cat.name} ({cat.count})
            </button>
          ))}
        </div>

        {/* Menu Grid */}
        <ScrollArea className="flex-1 min-h-0 px-2 md:px-3">
          <div className="grid gap-2.5 sm:gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 p-1 pb-24 md:pb-4">
            {filteredMenu.map((m) => {
              const qtyOnProduct = cart
                .filter((c) => c.menuItemId === m.id)
                .reduce((s, c) => s + c.quantity, 0);
              const outOfStock = stockBlocking && !isSellable(m.id);
              return (
                <PosProductCard
                  key={m.id}
                  id={m.id}
                  name={m.name}
                  category={m.category}
                  price={m.price}
                  imageUrl={m.imageUrl}
                  quantityInCart={qtyOnProduct}
                  outOfStock={outOfStock}
                  formatCurrency={formatCurrency}
                  onClick={() => requestAddToCart(m)}
                />
              );
            })}
          </div>
          {filteredMenu.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Search className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <p className="text-muted-foreground">No items found</p>
              <p className="text-sm text-muted-foreground/70 mt-1">Try adjusting your search or filters</p>
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Right Panel - Cart (side panel from md, full-screen sheet on phones) */}
      <div
        className={cn(
          posPanelClass,
          "flex-col md:static md:z-auto md:flex md:w-[380px] md:shrink-0 md:rounded-2xl md:border",
          mobileCartOpen
            ? "fixed inset-0 z-50 flex rounded-none border-0 animate-in slide-in-from-bottom duration-200 md:animate-none"
            : "hidden",
        )}
      >
        {/* Cart Header */}
        <div className={cn(posPanelHeaderClass, "flex items-center justify-between px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] md:pt-3.5")}>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="-ml-1 flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 md:hidden"
              aria-label="Back to products"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <ShoppingCart className="h-5 w-5" />
              {cartItemCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#0066FF] text-[10px] font-bold">
                  {cartItemCount}
                </span>
              )}
            </div>
            <div>
              <h2 className="font-semibold text-base leading-tight">Current sale</h2>
              <p className="text-xs text-white/60">{selectedBranch?.name || "Select branch"}</p>
            </div>
          </div>
          {cart.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearCart}
              className="text-white/70 hover:text-white hover:bg-white/10"
            >
              <Trash2 className="h-4 w-4 mr-1" />
              Clear
            </Button>
          )}
        </div>

        {/* Cart Items - Scrollable area */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <ScrollArea className="h-full p-4">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center px-4">
              <div className="w-16 h-16 rounded-2xl bg-[#0066FF]/10 flex items-center justify-center mb-4">
                <ShoppingCart className="h-8 w-8 text-[#0052CC]/60" />
              </div>
              <p className="font-medium text-[#001F5C]">Cart is empty</p>
              <p className="text-sm text-muted-foreground mt-1">
                Tap products to add them
              </p>
              <Button
                variant="outline"
                className="mt-4 rounded-xl md:hidden"
                onClick={() => setMobileCartOpen(false)}
              >
                Browse products
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {cart.map((l) => (
                <div
                  key={l.lineKey}
                  className="flex items-center gap-2 rounded-xl border border-border/60 bg-muted/20 p-2.5"
                >
                  <div className="flex-1 min-w-0">
                    <h4 className="font-medium text-sm md:text-xs leading-tight truncate">{l.name}</h4>
                    {l.configurationLabel ? (
                      <p className="text-[10px] text-muted-foreground line-clamp-2 mt-0.5">
                        {l.configurationLabel}
                      </p>
                    ) : null}
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-muted-foreground">
                        {formatCurrency(l.unitPrice)}
                      </span>
                      <span className="text-xs font-semibold text-[#0052CC]">
                        {formatCurrency(l.unitPrice * l.quantity)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 rounded-full md:h-6 md:w-6"
                      onClick={() => setQty(l.lineKey, l.quantity - 1)}
                      disabled={isPending}
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    {editingQty?.lineKey === l.lineKey ? (
                      <Input
                        autoFocus
                        value={editingQty.value}
                        onChange={(e) =>
                          setEditingQty({ lineKey: l.lineKey, value: e.target.value.replace(/\D/g, "").slice(0, 3) })
                        }
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={commitEditingQty}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitEditingQty();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setEditingQty(null);
                          }
                        }}
                        inputMode="numeric"
                        aria-label={`Quantity of ${l.name}`}
                        className="h-8 w-12 px-1 text-center text-sm font-semibold md:h-7"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingQty({ lineKey: l.lineKey, value: String(l.quantity) })}
                        disabled={isPending}
                        title="Type a quantity"
                        className="min-w-8 rounded-md px-1 text-center text-xs font-semibold underline decoration-dotted underline-offset-4 hover:bg-muted"
                      >
                        {l.quantity}
                      </button>
                    )}
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-8 w-8 rounded-full md:h-6 md:w-6"
                      onClick={() => setQty(l.lineKey, l.quantity + 1)}
                      disabled={isPending}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 rounded-full text-destructive hover:text-destructive hover:bg-destructive/10 md:h-6 md:w-6"
                      onClick={() => removeFromCart(l.lineKey)}
                      disabled={isPending}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
          </ScrollArea>
        </div>

        {/* Cart Footer - Fixed at bottom */}
        <div className="border-t bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 shrink-0 md:pb-4">
          {cart.length > 0 && (
            <>
              <div className="space-y-2">
                {waiterTableMode && (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Order note (optional)</label>
                    <Input
                      value={waiterOrderNote}
                      onChange={(e) => setWaiterOrderNote(e.target.value)}
                      placeholder="e.g. No onions, allergic to nuts"
                      maxLength={200}
                    />
                  </div>
                )}
                {taxSettings.inclusive && taxSettings.enabled ? (
                  <>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Items total</span>
                      <span>{formatCurrency(cartSubtotal)}</span>
                    </div>
                    {cartDiscountRow}
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">
                        {taxSettings.name} included ({taxSettings.rate}%)
                      </span>
                      <span>{formatCurrency(tax)}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Subtotal</span>
                      <span>{formatCurrency(cartSubtotal)}</span>
                    </div>
                    {cartDiscountRow}
                    {taxSettings.enabled && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">
                          {taxSettings.name} ({taxSettings.rate}%)
                        </span>
                        <span>{formatCurrency(tax)}</span>
                      </div>
                    )}
                  </>
                )}
                <Separator />
                <div className="flex justify-between text-lg font-bold text-[#001F5C]">
                  <span>Total</span>
                  <span className="text-[#0052CC]">{formatCurrency(total)}</span>
                </div>
              </div>

              <Button
                onClick={submitOrder}
                disabled={isPending || cart.length === 0}
                className="w-full h-14 text-lg font-semibold rounded-xl bg-[#0066FF] hover:bg-[#0052CC] text-white shadow-lg shadow-[#0066FF]/20"
                size="lg"
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Processing...
                  </>
                ) : waiterTableMode ? (
                  <>
                    <Send className="mr-2 h-5 w-5" />
                    Send to table{tableLabel ? ` ${tableLabel}` : ""}
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="mr-2 h-5 w-5" />
                    Complete Order ({formatCurrency(total)})
                  </>
                )}
              </Button>
            </>
          )}

          {/* Recent Orders Collapsible */}
          {liveRecentOrders.length > 0 && (
            <Collapsible open={isRecentOrdersOpen} onOpenChange={setIsRecentOrdersOpen}>
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  className="w-full justify-between h-10 text-muted-foreground hover:text-foreground"
                >
                  <span className="flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Recent Orders ({liveRecentOrders.length})
                  </span>
                  {isRecentOrdersOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronUp className="h-4 w-4" />
                  )}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <div className="space-y-2 max-h-[200px] overflow-y-auto">
                  {liveRecentOrders.slice(0, 5).map((o) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between rounded-lg border p-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-xs truncate">{o.orderNumber}</p>
                        <p className="text-[10px] text-muted-foreground">{o.branch?.name}</p>
                      </div>
                      <div className="flex items-center gap-1.5 ml-2">
                        <span className="font-semibold text-xs">{formatCurrency(Number(o.total))}</span>
                        <Badge
                          variant={
                            o.status === "COMPLETED"
                              ? "default"
                              : o.status === "READY"
                              ? "secondary"
                              : "outline"
                          }
                          className="text-[10px] h-5"
                        >
                          {o.status}
                        </Badge>
                        {o.status === "NEW" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSendToKitchen(o.id);
                            }}
                            disabled={sendingToKitchen}
                            title="Send to Kitchen"
                          >
                            {sendingToKitchen ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Send className="h-3 w-3" />
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      </div>

      {/* Mobile cart bar */}
      {!mobileCartOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 md:hidden">
          <button
            key={cartItemCount}
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left shadow-xl transition-colors",
              cartItemCount > 0
                ? "bg-[#001F5C] text-white animate-storefront-cart-shake"
                : "border border-border bg-card text-muted-foreground",
            )}
          >
            <span className="flex items-center gap-3">
              <span
                className={cn(
                  "relative flex h-10 w-10 items-center justify-center rounded-xl",
                  cartItemCount > 0 ? "bg-white/10" : "bg-[#0066FF]/10 text-[#0052CC]",
                )}
              >
                <ShoppingCart className="h-5 w-5" />
                {cartItemCount > 0 ? (
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#0066FF] px-1 text-[10px] font-bold text-white">
                    {cartItemCount}
                  </span>
                ) : null}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">
                  {cartItemCount > 0
                    ? `${cartItemCount} item${cartItemCount === 1 ? "" : "s"}`
                    : "Cart is empty"}
                </span>
                <span className={cn("block text-xs", cartItemCount > 0 ? "text-white/70" : "")}>
                  {cartItemCount > 0 ? "View cart & checkout" : "Recent orders"}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-1.5 text-base font-bold">
              {cartItemCount > 0 ? formatCurrency(total) : null}
              <ChevronRight className="h-5 w-5 opacity-70" />
            </span>
          </button>
        </div>
      ) : null}

      {/* Payment Modal */}
      <PaymentModal
        open={isPaymentOpen}
        onOpenChange={setIsPaymentOpen}
        total={total}
        subtotal={taxSettings.inclusive ? cartNetSubtotal : cartSubtotal}
        tax={tax}
        taxName={taxSettings.name}
        taxRate={taxSettings.rate}
        taxInclusive={taxSettings.inclusive}
        taxEnabled={taxSettings.enabled}
        lineTotal={cartSubtotal}
        discount={cartDiscount.total}
        discountLabel={cartDiscountLabel}
        onComplete={handlePaymentComplete}
        isProcessing={isPending}
        customers={liveCustomers}
        orderType={orderType}
        onOrderTypeChange={(t) => setOrderType(t as OrderType)}
        offlineRestricted={!isOnline}
        allowComplimentary={allowComplimentary}
        businessMode={businessMode}
        onCustomerCreated={(customer) => {
          setLiveCustomers((prev) => {
            const next = [customer, ...prev.filter((c) => c.id !== customer.id)];
            void savePosSnapshot({
              branches: liveBranches,
              menuItems: liveMenuItems,
              recentOrders: liveRecentOrders,
              customers: next,
            });
            return next;
          });
        }}
      />

      <Dialog
        open={Boolean(addSheet) && !cameraOpen}
        onOpenChange={(open) => {
          if (!open && !addingLine) setAddSheet(null);
        }}
      >
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto p-0 gap-0 rounded-2xl">
          <DialogHeader className="px-6 py-4 servgo-header-gradient text-white border-b border-white/10">
            <DialogTitle className="text-base font-semibold">
              {addSheet?.item.name ?? "Add item"}
            </DialogTitle>
          </DialogHeader>
          <div className="px-6 py-4">
            {addSheet ? (
              <PosAddItemPanel
                sheet={addSheet}
                onChange={(next) => setAddSheet({ ...next, item: addSheet.item })}
                onAdd={() => void confirmAddSheet()}
                onCancel={() => setAddSheet(null)}
                formatCurrency={formatCurrency}
                busy={addingLine}
              />
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Phone camera scanner: scan, set quantity / variant in the bottom sheet, keep scanning */}
      {cameraOpen && posBarcodeEnabled && barcodeMode ? (
        <div className="fixed inset-0 z-[60] flex flex-col bg-black">
          <CameraBarcodeScanner
            className="min-h-0 flex-1"
            paused={addingLine || isPaymentOpen}
            onDetected={(code) => void handleBarcodeScan(code)}
            onClose={() => {
              setCameraOpen(false);
              setAddSheet(null);
            }}
          />
          {addSheet ? (
            <div className="max-h-[62vh] shrink-0 overflow-y-auto rounded-t-2xl bg-card px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 text-foreground">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate text-base font-semibold text-[#001F5C]">{addSheet.item.name}</p>
                <p className="shrink-0 text-xs text-muted-foreground">
                  {addSheet.item.optionGroups?.length ? "Choose, then Add" : "Scan the next item to add this one"}
                </p>
              </div>
              <PosAddItemPanel
                sheet={addSheet}
                onChange={(next) => setAddSheet({ ...next, item: addSheet.item })}
                onAdd={() => void confirmAddSheet()}
                onCancel={() => setAddSheet(null)}
                formatCurrency={formatCurrency}
                busy={addingLine}
                touch
              />
            </div>
          ) : (
            <div className="shrink-0 bg-black px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
              <button
                type="button"
                onClick={() => {
                  setCameraOpen(false);
                  setMobileCartOpen(true);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left shadow-xl",
                  cartItemCount > 0 ? "bg-[#0066FF] text-white" : "bg-white/10 text-white/70",
                )}
              >
                <span className="flex items-center gap-3">
                  <ShoppingCart className="h-5 w-5" />
                  <span className="text-sm font-semibold">
                    {cartItemCount > 0
                      ? `${cartItemCount} item${cartItemCount === 1 ? "" : "s"}`
                      : "Cart is empty"}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 text-base font-bold">
                  {cartItemCount > 0 ? formatCurrency(total) : null}
                  <span className="text-sm font-semibold">Review cart</span>
                  <ChevronRight className="h-5 w-5 opacity-80" />
                </span>
              </button>
            </div>
          )}
        </div>
      ) : null}

      {/* Receipt Modal */}
      {completedOrder && (
        <ReceiptModal
          open={isReceiptOpen}
          onOpenChange={setIsReceiptOpen}
          order={completedOrder}
          storefrontQr={storefrontQr}
          branchId={branchId}
          onClose={() => {
            setCompletedOrder(null);
            setIsReceiptOpen(false);
          }}
        />
      )}
      </div>
    </div>
  );
}
