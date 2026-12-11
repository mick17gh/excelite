import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidStoreSlug, normalizeCustomDomain, normalizeHost, parseHost } from "./host";

describe("normalizeHost", () => {
  it("lowercases and strips port, trailing dot and forwarded lists", () => {
    expect(normalizeHost("Shop.Example.com:443")).toBe("shop.example.com");
    expect(normalizeHost("example.com.")).toBe("example.com");
    expect(normalizeHost("a.com, b.com")).toBe("a.com");
    expect(normalizeHost(null)).toBe("");
  });
});

describe("isValidStoreSlug", () => {
  it("accepts lowercase slugs and rejects reserved or malformed ones", () => {
    expect(isValidStoreSlug("mama-kitchen")).toBe(true);
    expect(isValidStoreSlug("www")).toBe(false);
    expect(isValidStoreSlug("platform")).toBe(false);
    expect(isValidStoreSlug("_host")).toBe(false);
    expect(isValidStoreSlug("-bad")).toBe(false);
    expect(isValidStoreSlug("Bad")).toBe(false);
  });
});

describe("parseHost", () => {
  const root = "servgo.app";

  it("treats the root domain, www and preview hosts as the app", () => {
    expect(parseHost("servgo.app", root, [])).toEqual({ kind: "app" });
    expect(parseHost("www.servgo.app", root, [])).toEqual({ kind: "app" });
    expect(parseHost("my-branch.vercel.app", root, [])).toEqual({ kind: "app" });
    expect(parseHost("localhost:3000", root, [])).toEqual({ kind: "app" });
    expect(parseHost("127.0.0.1:3000", root, [])).toEqual({ kind: "app" });
  });

  it("maps store subdomains to their slug", () => {
    expect(parseHost("mama.servgo.app", root, [])).toEqual({ kind: "subdomain", slug: "mama" });
    expect(parseHost("mama.localhost:3000", root, [])).toEqual({ kind: "subdomain", slug: "mama" });
  });

  it("does not treat reserved or nested subdomains as stores", () => {
    expect(parseHost("app.servgo.app", root, [])).toEqual({ kind: "app" });
    expect(parseHost("a.b.servgo.app", root, [])).toEqual({ kind: "app" });
  });

  it("classifies other hosts as custom domains", () => {
    expect(parseHost("order.mamakitchen.com", root, [])).toEqual({
      kind: "custom",
      host: "order.mamakitchen.com",
    });
  });

  it("respects explicit app hosts", () => {
    expect(parseHost("pos.client.com", root, ["pos.client.com"])).toEqual({ kind: "app" });
  });

  it("without a root domain, only known app hosts are the app", () => {
    expect(parseHost("shop.example.com", "", [])).toEqual({ kind: "app" });
    expect(parseHost("shop.example.com", "", ["servgo.app"])).toEqual({
      kind: "custom",
      host: "shop.example.com",
    });
    expect(parseHost("servgo.app", "", ["servgo.app"])).toEqual({ kind: "app" });
  });
});

describe("normalizeCustomDomain", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalizes user input", () => {
    expect(normalizeCustomDomain(" https://Shop.Example.com/menu ")).toBe("shop.example.com");
  });

  it("rejects invalid hosts and the platform's own domain", () => {
    vi.stubEnv("NEXT_PUBLIC_ROOT_DOMAIN", "servgo.app");
    expect(normalizeCustomDomain("localhost")).toBeNull();
    expect(normalizeCustomDomain("bad_domain.com")).toBeNull();
    expect(normalizeCustomDomain("mama.servgo.app")).toBeNull();
    expect(normalizeCustomDomain("servgo.app")).toBeNull();
  });
});
