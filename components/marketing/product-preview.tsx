"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Receipt, ShoppingBag, Store, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

type PosItemId = "soap" | "water" | "airtime" | "bread";
type SfItemId = "sf-soap" | "sf-water" | "sf-bread" | "sf-oil";

const POS_MENU: { id: PosItemId; label: string; price: number; image: string }[] = [
  { id: "soap", label: "Bar soap", price: 12, image: "/demo/demo-soap.jpg" },
  { id: "water", label: "Water 1.5L", price: 8, image: "/demo/demo-water.jpg" },
  { id: "airtime", label: "Airtime", price: 20, image: "/demo/demo-airtime.jpg" },
  { id: "bread", label: "Bread", price: 15, image: "/demo/demo-bread.jpg" },
];

const POS_LINES: Record<"soap" | "water" | "airtime", { name: string; price: number }> = {
  soap: { name: "Bar soap", price: 12 },
  water: { name: "Water 1.5L", price: 8 },
  airtime: { name: "Airtime GHS 20", price: 20 },
};

const POS_DEMO = ["soap", "water", "airtime"] as const;
const POS_TOTAL = 40;

const SF_MENU: { id: SfItemId; label: string; price: number; image: string }[] = [
  { id: "sf-soap", label: "Bar soap", price: 12, image: "/demo/demo-soap.jpg" },
  { id: "sf-water", label: "Water 1.5L", price: 8, image: "/demo/demo-water.jpg" },
  { id: "sf-bread", label: "Bread", price: 15, image: "/demo/demo-bread.jpg" },
  { id: "sf-oil", label: "Cooking oil", price: 55, image: "/demo/demo-oil.jpg" },
];

const SF_LINES: Record<"sf-soap" | "sf-bread", { name: string; price: number }> = {
  "sf-soap": { name: "Bar soap", price: 12 },
  "sf-bread": { name: "Bread", price: 15 },
};

const SF_DEMO = ["sf-soap", "sf-bread"] as const;
const SF_TOTAL = 27;

const BASE_BARS = [42, 55, 48, 62, 58, 70];
const BOOST_BAR = 96;
const SALES_BEFORE = 2840;
const SALE_TOTAL = POS_TOTAL + SF_TOTAL;

type CursorTarget =
  | PosItemId
  | "pay"
  | "home"
  | SfItemId
  | "sf-cart"
  | "sf-checkout";

type SfView = "shop" | "cart" | "receipt";

type Scene =
  | { kind: "move"; to: CursorTarget; ms: number }
  | { kind: "click-add"; to: "soap" | "water" | "airtime"; ms: number }
  | { kind: "click-pay"; ms: number }
  | { kind: "processing"; ms: number }
  | { kind: "receipt"; ms: number }
  | { kind: "storefront"; ms: number }
  | { kind: "click-sf-add"; to: "sf-soap" | "sf-bread"; ms: number }
  | { kind: "click-sf-cart"; ms: number }
  | { kind: "click-sf-checkout"; ms: number }
  | { kind: "storefront-done"; ms: number }
  | { kind: "revenue"; ms: number }
  | { kind: "clear"; ms: number };

const SCRIPT: Scene[] = [
  { kind: "move", to: "home", ms: 550 },
  { kind: "move", to: "soap", ms: 700 },
  { kind: "click-add", to: "soap", ms: 400 },
  { kind: "move", to: "water", ms: 650 },
  { kind: "click-add", to: "water", ms: 400 },
  { kind: "move", to: "airtime", ms: 650 },
  { kind: "click-add", to: "airtime", ms: 400 },
  { kind: "move", to: "pay", ms: 800 },
  { kind: "click-pay", ms: 400 },
  { kind: "processing", ms: 900 },
  { kind: "receipt", ms: 1800 },
  { kind: "storefront", ms: 500 },
  { kind: "move", to: "sf-bread", ms: 750 },
  { kind: "click-sf-add", to: "sf-bread", ms: 400 },
  { kind: "move", to: "sf-soap", ms: 700 },
  { kind: "click-sf-add", to: "sf-soap", ms: 400 },
  { kind: "move", to: "sf-cart", ms: 800 },
  { kind: "click-sf-cart", ms: 420 },
  { kind: "move", to: "sf-checkout", ms: 900 },
  { kind: "click-sf-checkout", ms: 420 },
  { kind: "storefront-done", ms: 2200 },
  { kind: "revenue", ms: 3800 },
  { kind: "clear", ms: 500 },
];

function formatGhs(n: number) {
  return `GHS ${n.toFixed(2)}`;
}

function formatSales(n: number) {
  return `GHS ${n.toLocaleString("en-GH")}`;
}

export function ProductPreview() {
  const frameRef = useRef<HTMLDivElement>(null);
  const targetRefs = useRef<Partial<Record<CursorTarget, HTMLElement | null>>>({});

  const [step, setStep] = useState(0);
  const [cartIds, setCartIds] = useState<Array<"soap" | "water" | "airtime">>([]);
  const [sfCartIds, setSfCartIds] = useState<Array<"sf-soap" | "sf-bread">>([]);
  const [cursorPos, setCursorPos] = useState({ x: 70, y: 16 });
  const [clickPulse, setClickPulse] = useState(false);
  const [highlight, setHighlight] = useState<CursorTarget | null>(null);
  const [showProcessing, setShowProcessing] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [showStorefront, setShowStorefront] = useState(false);
  const [sfView, setSfView] = useState<SfView>("shop");
  const [showRevenue, setShowRevenue] = useState(false);
  const [barsBoosted, setBarsBoosted] = useState(false);
  const [salesTotal, setSalesTotal] = useState(SALES_BEFORE);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hideCursor, setHideCursor] = useState(false);

  const cart = cartIds.map((id) => ({ id, ...POS_LINES[id] }));
  const total = cart.reduce((sum, line) => sum + line.price, 0);
  const sfCart = sfCartIds.map((id) => ({ id, ...SF_LINES[id] }));
  const sfTotal = sfCart.reduce((sum, line) => sum + line.price, 0);
  const barHeights = [...BASE_BARS, barsBoosted ? BOOST_BAR : 38];

  const setTargetRef = useCallback(
    (key: CursorTarget) => (el: HTMLElement | null) => {
      targetRefs.current[key] = el;
    },
    [],
  );

  const moveCursorTo = useCallback((target: CursorTarget) => {
    const frame = frameRef.current;
    const el = targetRefs.current[target];
    if (!frame || !el) {
      if (target === "home") setCursorPos({ x: 72, y: 14 });
      return;
    }
    const frameRect = frame.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const x =
      ((elRect.left + elRect.width / 2 - frameRect.left) / frameRect.width) * 100;
    const y =
      ((elRect.top + elRect.height / 2 - frameRect.top) / frameRect.height) * 100;
    setCursorPos({ x, y });
  }, []);

  /** Measure after layout paints (needed when storefront just mounts). */
  const moveCursorAfterLayout = useCallback(
    (target: CursorTarget) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => moveCursorTo(target));
      });
    },
    [moveCursorTo],
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      const reduce = mq.matches;
      setReducedMotion(reduce);
      if (reduce) {
        setCartIds([...POS_DEMO]);
        setSfCartIds([...SF_DEMO]);
        setShowRevenue(true);
        setBarsBoosted(true);
        setSalesTotal(SALES_BEFORE + SALE_TOTAL);
        setShowReceipt(false);
        setShowProcessing(false);
        setShowStorefront(false);
        setHideCursor(true);
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (reducedMotion) return;

    const scene = SCRIPT[step]!;
    let pulseOff: number | undefined;
    let boostTimer: number | undefined;
    let countRaf = 0;
    let moveRaf = 0;

    setClickPulse(false);
    setHighlight(null);

    moveRaf = requestAnimationFrame(() => {
      if (scene.kind === "move") {
        setHideCursor(false);
        setShowProcessing(false);
        setShowReceipt(false);
        setShowRevenue(false);
        setBarsBoosted(false);
        if (String(scene.to).startsWith("sf")) {
          setShowStorefront(true);
          if (scene.to === "sf-checkout") {
            setSfView("cart");
          } else {
            setSfView("shop");
          }
          moveCursorAfterLayout(scene.to);
        } else {
          setShowStorefront(false);
          setSfView("shop");
          setSalesTotal(SALES_BEFORE);
          moveCursorTo(scene.to);
        }
      } else if (scene.kind === "click-add") {
        setHideCursor(false);
        moveCursorTo(scene.to);
        setClickPulse(true);
        setHighlight(scene.to);
        setCartIds((prev) =>
          prev.includes(scene.to) ? prev : [...prev, scene.to],
        );
        pulseOff = window.setTimeout(() => setClickPulse(false), 180);
      } else if (scene.kind === "click-pay") {
        setHideCursor(false);
        moveCursorTo("pay");
        setClickPulse(true);
        setHighlight("pay");
        pulseOff = window.setTimeout(() => setClickPulse(false), 180);
      } else if (scene.kind === "processing") {
        setShowProcessing(true);
        setShowReceipt(false);
        setShowStorefront(false);
        setShowRevenue(false);
        setHideCursor(true);
      } else if (scene.kind === "receipt") {
        setShowProcessing(false);
        setShowReceipt(true);
        setShowStorefront(false);
        setShowRevenue(false);
        setHideCursor(true);
      } else if (scene.kind === "storefront") {
        setShowProcessing(false);
        setShowReceipt(false);
        setShowRevenue(false);
        setShowStorefront(true);
        setSfView("shop");
        setSfCartIds([]);
        setHideCursor(true);
      } else if (scene.kind === "click-sf-add") {
        setShowStorefront(true);
        setSfView("shop");
        setHideCursor(false);
        moveCursorAfterLayout(scene.to);
        setClickPulse(true);
        setHighlight(scene.to);
        setSfCartIds((prev) =>
          prev.includes(scene.to) ? prev : [...prev, scene.to],
        );
        pulseOff = window.setTimeout(() => setClickPulse(false), 180);
      } else if (scene.kind === "click-sf-cart") {
        setShowStorefront(true);
        setSfView("shop");
        setHideCursor(false);
        moveCursorAfterLayout("sf-cart");
        setClickPulse(true);
        setHighlight("sf-cart");
        pulseOff = window.setTimeout(() => {
          setClickPulse(false);
          setSfView("cart");
        }, 180);
      } else if (scene.kind === "click-sf-checkout") {
        setShowStorefront(true);
        setSfView("cart");
        setHideCursor(false);
        moveCursorAfterLayout("sf-checkout");
        setClickPulse(true);
        setHighlight("sf-checkout");
        pulseOff = window.setTimeout(() => setClickPulse(false), 180);
      } else if (scene.kind === "storefront-done") {
        setShowStorefront(true);
        setSfView("receipt");
        setHideCursor(true);
      } else if (scene.kind === "revenue") {
        setShowProcessing(false);
        setShowReceipt(false);
        setShowStorefront(false);
        setSfView("shop");
        setShowRevenue(true);
        setBarsBoosted(false);
        setSalesTotal(SALES_BEFORE);
        setHideCursor(true);

        boostTimer = window.setTimeout(() => {
          setBarsBoosted(true);
          const from = SALES_BEFORE;
          const to = SALES_BEFORE + SALE_TOTAL;
          const start = performance.now();
          const duration = 900;
          const tick = (now: number) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - (1 - t) ** 3;
            setSalesTotal(Math.round(from + (to - from) * eased));
            if (t < 1) countRaf = requestAnimationFrame(tick);
          };
          countRaf = requestAnimationFrame(tick);
        }, 350);
      } else if (scene.kind === "clear") {
        setShowReceipt(false);
        setShowProcessing(false);
        setShowStorefront(false);
        setSfView("shop");
        setShowRevenue(false);
        setBarsBoosted(false);
        setSalesTotal(SALES_BEFORE);
        setCartIds([]);
        setSfCartIds([]);
        setHideCursor(false);
        moveCursorTo("home");
      }
    });

    const timer = window.setTimeout(() => {
      setStep((s) => (s + 1) % SCRIPT.length);
    }, scene.ms);

    return () => {
      window.clearTimeout(timer);
      if (pulseOff) window.clearTimeout(pulseOff);
      if (boostTimer) window.clearTimeout(boostTimer);
      if (countRaf) cancelAnimationFrame(countRaf);
      cancelAnimationFrame(moveRaf);
    };
  }, [step, reducedMotion, moveCursorTo, moveCursorAfterLayout]);

  useEffect(() => {
    if (reducedMotion || hideCursor) return;
    const onResize = () => {
      const scene = SCRIPT[step];
      if (!scene) return;
      if (scene.kind === "move") moveCursorTo(scene.to);
      if (scene.kind === "click-add") moveCursorTo(scene.to);
      if (scene.kind === "click-pay") moveCursorTo("pay");
      if (scene.kind === "click-sf-add") moveCursorTo(scene.to);
      if (scene.kind === "click-sf-cart") moveCursorTo("sf-cart");
      if (scene.kind === "click-sf-checkout") moveCursorTo("sf-checkout");
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [step, reducedMotion, hideCursor, moveCursorTo]);

  const overlayActive =
    showReceipt || showProcessing || showRevenue || showStorefront;

  const modeLabel = showRevenue
    ? "Dashboard"
    : showStorefront
      ? "Online store"
      : "POS";

  const statusLabel = showRevenue
    ? "Kasoa Mart · Live"
    : showStorefront
      ? sfView === "receipt"
        ? "Order placed"
        : sfView === "cart"
          ? "Your cart"
          : "shop.servgo.app/kasoa"
      : showReceipt
        ? "Sale · Paid"
        : "Walk-in · Open";

  return (
    <div
      className="relative w-full overflow-hidden border-y border-[#001F5C]/10 bg-[#06101F]"
      aria-hidden="true"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_50%_20%,rgba(0,102,255,0.45),transparent_58%),radial-gradient(ellipse_50%_40%_at_80%_70%,rgba(0,210,255,0.22),transparent_55%),radial-gradient(ellipse_45%_35%_at_15%_75%,rgba(0,82,204,0.28),transparent_50%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#00D2FF]/50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#06101F] to-transparent" />

      <div className="relative mx-auto max-w-4xl px-4 pb-14 pt-8 sm:px-6 lg:px-8 lg:pb-20 lg:pt-12">
        <p className="mb-5 text-center text-xs font-medium tracking-wide text-white/55 sm:text-sm">
          Counter POS → online storefront → live revenue
        </p>

        {/* Glow frame so the demo pops */}
        <div className="relative">
          <div
            className="pointer-events-none absolute -inset-[2px] rounded-[1.35rem] bg-[linear-gradient(135deg,#00D2FF_0%,#0066FF_42%,#0052CC_68%,#00D2FF_100%)] opacity-90"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute -inset-6 rounded-[2rem] bg-[radial-gradient(ellipse_at_center,rgba(0,102,255,0.55),transparent_70%)] blur-2xl"
            aria-hidden
          />
          <div className="relative overflow-hidden rounded-2xl border border-white/20 bg-white shadow-[0_32px_90px_rgba(0,31,92,0.55)]">
          <div className="flex items-center justify-between border-b border-[#001F5C]/8 bg-[#001F5C] px-4 py-3 text-white sm:px-5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight">
                Serv<span className="text-[#00D2FF]">Go</span>
              </span>
              <span className="text-white/35">·</span>
              <span className="text-xs text-white/65">{modeLabel}</span>
            </div>
            <span className="text-[11px] text-white/55">{statusLabel}</span>
          </div>

          <div ref={frameRef} className="relative min-h-[400px] sm:min-h-[440px]">
            <span
              ref={setTargetRef("home")}
              className="pointer-events-none absolute right-6 top-4 h-1 w-1 opacity-0"
            />

            {/* POS layer */}
            <div
              className={cn(
                "grid grid-cols-[1.05fr_0.95fr] transition-opacity duration-300",
                overlayActive ? "opacity-40" : "opacity-100",
              )}
            >
              <div className="border-r border-[#001F5C]/8 p-3 sm:p-4">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#001F5C]/45">
                  Products
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {POS_MENU.map((item) => {
                    const active = highlight === item.id;
                    return (
                      <div
                        key={item.id}
                        ref={setTargetRef(item.id)}
                        className={cn(
                          "overflow-hidden rounded-lg border text-left transition-all duration-200",
                          active
                            ? "scale-[0.97] border-[#0066FF] shadow-[0_0_0_2px_rgba(0,102,255,0.25)]"
                            : "border-[#001F5C]/8 bg-white",
                        )}
                      >
                        <div className="relative aspect-[5/4] bg-[#EEF3FB]">
                          <Image
                            src={item.image}
                            alt=""
                            fill
                            className="object-cover"
                            sizes="120px"
                          />
                        </div>
                        <div className="px-2 py-1.5">
                          <p className="truncate text-[11px] font-medium text-[#001F5C]">
                            {item.label}
                          </p>
                          <p className="text-[10px] text-[#001F5C]/45">
                            {formatGhs(item.price)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col p-3 sm:p-4">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#001F5C]/45">
                  Cart
                </p>
                <ul className="min-h-[120px] flex-1 space-y-2">
                  {cart.length === 0 ? (
                    <li className="py-6 text-center text-xs text-[#001F5C]/35">
                      Tap items to add
                    </li>
                  ) : (
                    cart.map((line) => (
                      <li
                        key={line.id}
                        className="flex animate-servgo-fade-up items-center justify-between gap-2 text-xs text-[#001F5C]"
                      >
                        <span className="truncate">
                          <span className="font-medium text-[#0066FF]">1×</span>{" "}
                          {line.name}
                        </span>
                        <span className="shrink-0 font-medium">
                          {formatGhs(line.price)}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
                <div className="mt-3 border-t border-[#001F5C]/8 pt-3">
                  <div className="mb-2 flex justify-between text-sm font-semibold text-[#001F5C]">
                    <span>Total</span>
                    <span>{formatGhs(total)}</span>
                  </div>
                  <div
                    ref={setTargetRef("pay")}
                    className={cn(
                      "rounded-lg py-2.5 text-center text-xs font-semibold text-white transition-all duration-200",
                      highlight === "pay"
                        ? "scale-[0.97] bg-[#0052CC] shadow-[0_0_0_3px_rgba(0,102,255,0.35)]"
                        : total > 0
                          ? "bg-[#0066FF]"
                          : "bg-[#0066FF]/40",
                    )}
                  >
                    Take payment
                  </div>
                </div>
              </div>
            </div>

            {showProcessing ? (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80 backdrop-blur-[2px]">
                <div className="flex flex-col items-center gap-3">
                  <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#0066FF]/25 border-t-[#0066FF]" />
                  <p className="text-sm font-medium text-[#001F5C]">Processing payment…</p>
                </div>
              </div>
            ) : null}

            {showReceipt ? (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#F7F9FC]/95 p-4 backdrop-blur-[2px]">
                <div className="w-full max-w-[240px] animate-servgo-scale-in rounded-xl border border-[#001F5C]/10 bg-white px-4 py-5 shadow-[0_12px_40px_rgba(0,31,92,0.12)]">
                  <div className="mb-3 flex flex-col items-center gap-1.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15">
                      <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
                    </div>
                    <p className="text-sm font-semibold text-[#001F5C]">Payment complete</p>
                    <p className="flex items-center gap-1 text-[11px] text-[#001F5C]/45">
                      <Receipt className="h-3 w-3" />
                      Receipt #4821 · In-store
                    </p>
                  </div>
                  <div className="space-y-1.5 border-y border-dashed border-[#001F5C]/15 py-3">
                    {POS_DEMO.map((id) => {
                      const line = POS_LINES[id];
                      return (
                        <div
                          key={id}
                          className="flex justify-between text-[11px] text-[#001F5C]/75"
                        >
                          <span>1× {line.name}</span>
                          <span>{formatGhs(line.price)}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex justify-between text-sm font-semibold text-[#001F5C]">
                    <span>Paid</span>
                    <span>{formatGhs(POS_TOTAL)}</span>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Online storefront */}
            {showStorefront ? (
              <div className="absolute inset-0 z-10 bg-[#F7F9FC]">
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b border-[#001F5C]/8 bg-white px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Store className="h-4 w-4 text-[#0066FF]" />
                      <div>
                        <p className="text-sm font-semibold text-[#001F5C]">Kasoa Mart</p>
                        <p className="text-[10px] text-[#001F5C]/45">
                          {sfView === "cart"
                            ? "Cart"
                            : sfView === "receipt"
                              ? "Order confirmed"
                              : "Online storefront"}
                        </p>
                      </div>
                    </div>
                    <div
                      ref={setTargetRef("sf-cart")}
                      className={cn(
                        "relative flex h-8 w-8 items-center justify-center rounded-full transition-all duration-200",
                        highlight === "sf-cart"
                          ? "scale-95 bg-[#0066FF]/25 shadow-[0_0_0_3px_rgba(0,102,255,0.35)]"
                          : "bg-[#0066FF]/10",
                      )}
                    >
                      <ShoppingBag className="h-4 w-4 text-[#0066FF]" />
                      {sfCartIds.length > 0 ? (
                        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0066FF] px-1 text-[9px] font-bold text-white">
                          {sfCartIds.length}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="relative flex-1 p-3 sm:p-4">
                    {sfView === "shop" ? (
                      <>
                        <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#001F5C]/45">
                          Shop online
                        </p>
                        <div className="grid grid-cols-3 gap-2 sm:gap-3">
                          {SF_MENU.map((item) => {
                            const active = highlight === item.id;
                            const inBag = sfCartIds.includes(
                              item.id as "sf-soap" | "sf-bread",
                            );
                            return (
                              <div
                                key={item.id}
                                ref={setTargetRef(item.id)}
                                className={cn(
                                  "overflow-hidden rounded-xl border bg-white text-left transition-all duration-200",
                                  active
                                    ? "scale-[0.97] border-[#0066FF] shadow-[0_0_0_2px_rgba(0,102,255,0.25)]"
                                    : "border-[#001F5C]/8",
                                )}
                              >
                                <div className="relative aspect-[5/4] bg-[#EEF3FB]">
                                  <Image
                                    src={item.image}
                                    alt=""
                                    fill
                                    className="object-cover"
                                    sizes="140px"
                                  />
                                </div>
                                <div className="px-2.5 py-2">
                                  <p className="truncate text-xs font-medium text-[#001F5C]">
                                    {item.label}
                                  </p>
                                  <div className="mt-1.5 flex items-center justify-between gap-1">
                                    <p className="text-[11px] font-semibold text-[#0066FF]">
                                      {formatGhs(item.price)}
                                    </p>
                                    <span
                                      className={cn(
                                        "rounded-md px-1.5 py-0.5 text-[9px] font-semibold",
                                        inBag
                                          ? "bg-emerald-500/15 text-emerald-700"
                                          : "bg-[#0066FF]/10 text-[#0066FF]",
                                      )}
                                    >
                                      {inBag ? "Added" : "Add"}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : null}

                    {sfView === "cart" ? (
                      <div className="animate-servgo-fade-up mx-auto flex h-full max-w-md flex-col">
                        <p className="mb-3 text-[11px] font-medium uppercase tracking-wider text-[#001F5C]/45">
                          Your cart
                        </p>
                        <ul className="flex-1 space-y-2">
                          {sfCart.map((line) => (
                            <li
                              key={line.id}
                              className="flex items-center gap-3 rounded-xl border border-[#001F5C]/8 bg-white p-2.5"
                            >
                              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#EEF3FB]">
                                <Image
                                  src={
                                    SF_MENU.find((m) => m.id === line.id)?.image ??
                                    "/demo/demo-soap.jpg"
                                  }
                                  alt=""
                                  fill
                                  className="object-cover"
                                  sizes="48px"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-medium text-[#001F5C]">
                                  {line.name}
                                </p>
                                <p className="text-[10px] text-[#001F5C]/45">Qty 1</p>
                              </div>
                              <p className="shrink-0 text-xs font-semibold text-[#001F5C]">
                                {formatGhs(line.price)}
                              </p>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-3 rounded-xl border border-[#001F5C]/8 bg-white p-3">
                          <div className="mb-2 flex justify-between text-xs text-[#001F5C]">
                            <span className="text-[#001F5C]/55">Total</span>
                            <span className="font-semibold">{formatGhs(sfTotal)}</span>
                          </div>
                          <div
                            ref={setTargetRef("sf-checkout")}
                            className={cn(
                              "rounded-lg py-2.5 text-center text-xs font-semibold text-white transition-all duration-200",
                              highlight === "sf-checkout"
                                ? "scale-[0.97] bg-[#0052CC] shadow-[0_0_0_3px_rgba(0,102,255,0.35)]"
                                : "bg-[#0066FF]",
                            )}
                          >
                            Checkout
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {sfView === "receipt" ? (
                      <div className="flex h-full items-center justify-center">
                        <div className="w-full max-w-[260px] animate-servgo-scale-in rounded-xl border border-[#001F5C]/10 bg-white px-4 py-5 text-center shadow-[0_12px_40px_rgba(0,31,92,0.12)]">
                          <div className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15">
                            <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
                          </div>
                          <p className="text-sm font-semibold text-[#001F5C]">
                            Order confirmed
                          </p>
                          <p className="mt-1 flex items-center justify-center gap-1 text-[11px] text-[#001F5C]/45">
                            <Receipt className="h-3 w-3" />
                            Pickup · Order #1094
                          </p>
                          <div className="mt-3 space-y-1 border-y border-dashed border-[#001F5C]/15 py-3 text-left">
                            {SF_DEMO.map((id) => {
                              const line = SF_LINES[id];
                              return (
                                <div
                                  key={id}
                                  className="flex justify-between text-[11px] text-[#001F5C]/75"
                                >
                                  <span>1× {line.name}</span>
                                  <span>{formatGhs(line.price)}</span>
                                </div>
                              );
                            })}
                          </div>
                          <div className="mt-3 flex justify-between text-sm font-semibold text-[#001F5C]">
                            <span>Paid</span>
                            <span>{formatGhs(SF_TOTAL)}</span>
                          </div>
                          <p className="mt-2 text-[10px] text-[#001F5C]/40">
                            ServGo storefront · Mobile money
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {showRevenue ? (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#0F1E36] p-4 sm:p-5">
                <div className="w-full animate-servgo-scale-in rounded-xl border border-white/10 bg-[#132744] p-4 shadow-[0_16px_48px_rgba(0,0,0,0.35)] sm:p-5">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.14em] text-[#00D2FF]/80">
                        Today&apos;s sales
                      </p>
                      <p className="mt-1 text-2xl font-bold tracking-tight text-white tabular-nums sm:text-3xl">
                        {formatSales(salesTotal)}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70">
                          In-store +{POS_TOTAL}
                        </span>
                        <span className="rounded bg-[#00D2FF]/15 px-1.5 py-0.5 text-[10px] text-[#7EB6FF]">
                          Online +{SF_TOTAL}
                        </span>
                      </div>
                    </div>
                    <div
                      className={cn(
                        "flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all duration-500",
                        barsBoosted
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-white/10 text-white/50",
                      )}
                    >
                      <TrendingUp className="h-3.5 w-3.5" />
                      {barsBoosted ? `+GHS ${SALE_TOTAL}` : "Live"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/8 bg-white/[0.03] p-3 sm:p-4">
                    <div className="mb-3 flex items-end justify-between">
                      <p className="text-xs font-medium text-white/70">Revenue this week</p>
                      <p
                        className={cn(
                          "text-[11px] font-medium transition-colors duration-500",
                          barsBoosted ? "text-[#7EB6FF]" : "text-white/40",
                        )}
                      >
                        {barsBoosted ? "+18%" : "Updating…"}
                      </p>
                    </div>
                    <div className="flex h-28 items-end gap-1.5 sm:h-32 sm:gap-2">
                      {barHeights.map((h, i) => {
                        const isLast = i === barHeights.length - 1;
                        return (
                          <div
                            key={i}
                            className={cn(
                              "relative flex-1 rounded-t-sm origin-bottom",
                              isLast
                                ? "bg-gradient-to-t from-[#00A86B] to-[#00D2FF] transition-[height] duration-1000 ease-out"
                                : "bg-gradient-to-t from-[#0052CC] to-[#00D2FF]/90",
                            )}
                            style={{ height: `${h}%` }}
                          >
                            {isLast && barsBoosted ? (
                              <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-semibold text-[#00D2FF]">
                                ↑
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex justify-between text-[10px] text-white/35">
                      <span>Mon</span>
                      <span>Tue</span>
                      <span>Wed</span>
                      <span>Thu</span>
                      <span>Fri</span>
                      <span>Sat</span>
                      <span>Sun</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {!reducedMotion && !hideCursor ? (
              <div
                className="pointer-events-none absolute z-30 transition-[left,top,transform] duration-700 ease-out will-change-[left,top,transform]"
                style={{
                  left: `${cursorPos.x}%`,
                  top: `${cursorPos.y}%`,
                  transform: `translate(-2px, -1px) scale(${clickPulse ? 0.86 : 1})`,
                }}
              >
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
                >
                  <path
                    d="M5.5 3.5 5.5 17.2 9.1 13.8 12.2 20.2 14.1 19.3 11 12.9 15.5 12.9 5.5 3.5Z"
                    fill="#001F5C"
                    stroke="white"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                </svg>
                {clickPulse ? (
                  <span className="absolute left-[5px] top-[4px] h-5 w-5 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full bg-[#0066FF]/40" />
                ) : null}
              </div>
            ) : null}
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
