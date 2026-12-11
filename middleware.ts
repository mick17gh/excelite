import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { REQUEST_PATHNAME_COOKIE } from "@/lib/permissions/constants";
import {
  isHideLandingPage,
  isStorefrontOnlyPath,
  isStorefrontSurface,
} from "@/lib/storefront/surface";
import { parseHost } from "@/lib/tenant/host";
import {
  STORE_HOST_HEADER,
  TENANT_HEADERS,
  TENANT_HOST_HEADER,
  TENANT_ORG_HEADER,
  TENANT_SLUG_HEADER,
} from "@/lib/tenant/headers";

const publicRoutes = [
  "/",
  "/demo",
  "/faq",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/auth/reset-password",
  "/api/auth",
  "/api/v1",
  "/api/public",
  "/api/print-hub",
  "/checkout",
  "/order",
  "/track",
  "/s",
];
const authRoutes = ["/login", "/forgot-password", "/reset-password"];

/** Reserved /s/ segment for custom-domain stores (underscore is never a valid slug). */
const CUSTOM_HOST_SEGMENT = "_host";

/** better-auth session cookies (incl. secure prefix on HTTPS). */
function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => {
    const name = cookie.name;
    return (
      name === "better-auth.session_token" ||
      name === "__Secure-better-auth.session_token" ||
      name === "better-auth.session_data" ||
      name === "__Secure-better-auth.session_data"
    );
  });
}

/** Request headers with client-supplied tenant headers removed. */
function sanitizedHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  for (const name of TENANT_HEADERS) headers.delete(name);
  return headers;
}

/** Store pages served at the root of a store subdomain / custom domain. */
function isStoreHostPagePath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/manifest.webmanifest" ||
    isStorefrontOnlyPath(pathname)
  );
}

const isReadRequest = (request: NextRequest) =>
  request.method === "GET" || request.method === "HEAD";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestHeaders = sanitizedHeaders(request);

  // Store subdomains and custom domains: serve that store at the host root.
  const host = parseHost(request.headers.get("host"));
  if (host.kind !== "app" && isStoreHostPagePath(pathname)) {
    const segment = host.kind === "subdomain" ? host.slug : CUSTOM_HOST_SEGMENT;
    requestHeaders.set(STORE_HOST_HEADER, "1");
    if (host.kind === "subdomain") requestHeaders.set(TENANT_SLUG_HEADER, host.slug);
    else requestHeaders.set(TENANT_HOST_HEADER, host.host);

    const url = request.nextUrl.clone();
    url.pathname = `/s/${segment}${pathname === "/" ? "" : pathname}`;
    return NextResponse.rewrite(url, { request: { headers: requestHeaders } });
  }

  // Shared app host: /s/{slug}/... storefront pages.
  const storeMatch = /^\/s\/([^/]+)/.exec(pathname);
  if (storeMatch) {
    const segment = decodeURIComponent(storeMatch[1] ?? "");
    if (segment === CUSTOM_HOST_SEGMENT) {
      // Only reachable through the custom-domain rewrite above.
      return new NextResponse("Not found", { status: 404 });
    }
    if (isReadRequest(request)) requestHeaders.set(TENANT_SLUG_HEADER, segment.toLowerCase());
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Public store API addressed by organization id.
  const apiStoreMatch = /^\/api\/public\/store\/([^/]+)/.exec(pathname);
  if (apiStoreMatch) {
    requestHeaders.set(TENANT_ORG_HEADER, decodeURIComponent(apiStoreMatch[1] ?? ""));
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Optional hosting mode: hide landing page and force sign-in.
  // When enabled, requesting "/" redirects to "/login" (or "/dashboard" if already signed in).
  // Also blocks storefront-only paths (overrides APP_SURFACE=storefront).
  const hideLanding = isHideLandingPage();

  if (hideLanding && pathname === "/") {
    if (hasSessionCookie(request)) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", "/");
    return NextResponse.redirect(loginUrl);
  }

  if (isStorefrontOnlyPath(pathname) && (hideLanding || !isStorefrontSurface())) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // Allow public routes and API auth routes
  if (publicRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))) {
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const hasSession = hasSessionCookie(request);

  // If no session and trying to access protected route, redirect to login
  if (!hasSession && !authRoutes.some((route) => pathname.startsWith(route))) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // If has session and trying to access auth routes, send to app entry (dashboard resolves onboarding)
  if (hasSession && authRoutes.some((route) => pathname.startsWith(route))) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("x-url", request.url);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.cookies.set(REQUEST_PATHNAME_COOKIE, pathname, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
  });
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
