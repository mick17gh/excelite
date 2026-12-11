"use client";

import { createContext, useCallback, useContext } from "react";
import { storeHref } from "@/lib/tenant/store-urls";

const StoreBasePathContext = createContext("");

/** In-store link prefix: "/s/{slug}" on the shared app host, "" on a store's own domain. */
export function StoreBasePathProvider({
  basePath,
  children,
}: {
  basePath: string;
  children: React.ReactNode;
}) {
  return <StoreBasePathContext.Provider value={basePath}>{children}</StoreBasePathContext.Provider>;
}

export function useStoreBasePath(): string {
  return useContext(StoreBasePathContext);
}

/** Returns a function that turns "/checkout" into the right URL for the current store. */
export function useStoreHref(): (path?: string) => string {
  const basePath = useStoreBasePath();
  return useCallback((path?: string) => storeHref(basePath, path), [basePath]);
}
