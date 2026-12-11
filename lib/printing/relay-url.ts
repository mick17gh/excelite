export const DEFAULT_RELAY_URL = "http://127.0.0.1:9312";
export const RELAY_URL_STORAGE_KEY = "servgo.printRelayUrl";
export const RELAY_URL_CHANGED_EVENT = "servgo:print-relay-changed";

/** Print relay base URL for this browser (overridable for tablets reaching a POS PC). */
export function getRelayUrl(): string {
  if (typeof window === "undefined") return DEFAULT_RELAY_URL;
  try {
    return normalizeRelayUrl(window.localStorage.getItem(RELAY_URL_STORAGE_KEY)) ?? DEFAULT_RELAY_URL;
  } catch {
    return DEFAULT_RELAY_URL;
  }
}

export function normalizeRelayUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
    return url.origin;
  } catch {
    return null;
  }
}

/** Save (or clear, with null) this browser's relay URL and notify listeners. */
export function setRelayUrl(value: string | null): string {
  const normalized = normalizeRelayUrl(value);
  try {
    if (normalized && normalized !== DEFAULT_RELAY_URL) {
      window.localStorage.setItem(RELAY_URL_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(RELAY_URL_STORAGE_KEY);
    }
  } catch {
    // Private mode / storage disabled: keep using the default.
  }
  window.dispatchEvent(new Event(RELAY_URL_CHANGED_EVENT));
  return normalized ?? DEFAULT_RELAY_URL;
}
