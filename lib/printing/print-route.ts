/** How this device reaches printers: its own relay/Web Serial, or the branch print hub via the server. */
export type PrintRoutePreference = "auto" | "relay" | "hub";
export type NetworkRoute = "relay" | "hub";
export type RelayStatus = "unknown" | "online" | "offline";

const STORAGE_KEY = "servgo.printRoute";
export const PRINT_ROUTE_CHANGED_EVENT = "servgo:print-route-changed";

export const PRINT_ROUTE_LABELS: Record<PrintRoutePreference, string> = {
  auto: "Automatic",
  relay: "Print relay on this computer",
  hub: "Branch print hub",
};

export function getPrintRoutePreference(): PrintRoutePreference {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "relay" || value === "hub" ? value : "auto";
  } catch {
    return "auto";
  }
}

export function setPrintRoutePreference(value: PrintRoutePreference) {
  try {
    if (value === "auto") window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // storage unavailable
  }
  window.dispatchEvent(new Event(PRINT_ROUTE_CHANGED_EVENT));
}

/** Phones and tablets can't run the relay. iPadOS reports itself as a Mac with touch. */
export function isLikelyMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (nav.userAgentData?.mobile) return true;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent)) return true;
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1;
}

export type NetworkDelivery = {
  route: NetworkRoute;
  /** When the relay turns out to be offline, send through the hub instead. */
  hubFallback: boolean;
};

/**
 * Pick the path for hub-capable printers on this device (NETWORK, and USB when routed to the hub).
 * Auto: relay when the branch has no hub; hub on phones/tablets; otherwise relay unless it's offline.
 */
export function resolveNetworkDelivery(opts: {
  preference: PrintRoutePreference;
  hasPrintHub: boolean;
  relayStatus: RelayStatus;
  mobile: boolean;
}): NetworkDelivery {
  const { preference, hasPrintHub, relayStatus, mobile } = opts;
  if (!hasPrintHub || preference === "relay") return { route: "relay", hubFallback: false };
  if (preference === "hub" || mobile) return { route: "hub", hubFallback: false };
  if (relayStatus === "offline") return { route: "hub", hubFallback: false };
  return { route: "relay", hubFallback: true };
}

/** Whether this device needs to check its local relay at all. */
export function needsRelayCheck(opts: {
  preference: PrintRoutePreference;
  hasPrintHub: boolean;
  mobile: boolean;
}): boolean {
  if (!opts.hasPrintHub) return true;
  if (opts.preference === "relay") return true;
  if (opts.preference === "hub") return false;
  return !opts.mobile;
}
