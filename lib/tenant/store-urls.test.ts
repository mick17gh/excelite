import { afterEach, describe, expect, it, vi } from "vitest";
import { getStorePublicUrls, storeBasePath, storeHref } from "./store-urls";

describe("storeBasePath / storeHref", () => {
  it("prefixes /s/{slug} on the shared host and nothing on a store host", () => {
    expect(storeBasePath("mama")).toBe("/s/mama");
    expect(storeBasePath("mama", true)).toBe("");
    expect(storeBasePath(null)).toBe("");
  });

  it("joins paths", () => {
    expect(storeHref("/s/mama", "/")).toBe("/s/mama");
    expect(storeHref("/s/mama", "/checkout")).toBe("/s/mama/checkout");
    expect(storeHref("/s/mama", "track?x=1")).toBe("/s/mama/track?x=1");
    expect(storeHref("", "/checkout")).toBe("/checkout");
    expect(storeHref("")).toBe("/");
  });
});

describe("getStorePublicUrls", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lists path, subdomain and verified custom domain", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.servgo.app/");
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "servgo.app");
    const urls = getStorePublicUrls({
      storeSlug: "mama",
      customDomain: "order.mama.com",
      customDomainVerified: true,
    });
    expect(urls).toEqual({
      path: "https://app.servgo.app/s/mama",
      subdomain: "https://mama.servgo.app",
      customDomain: "https://order.mama.com",
      primary: "https://order.mama.com",
    });
  });

  it("hides unverified custom domains and missing subdomain config", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.servgo.app");
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "");
    const urls = getStorePublicUrls({ storeSlug: "mama", customDomain: "x.com", customDomainVerified: false });
    expect(urls.customDomain).toBeNull();
    expect(urls.subdomain).toBeNull();
    expect(urls.primary).toBe("https://app.servgo.app/s/mama");
  });
});
