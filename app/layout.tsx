import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
import { SERVGO_BRAND } from "@/lib/brand-config";
import "./globals.css";

// Self-hosted (latin subset) so builds never depend on fetching Google Fonts.
const poppins = localFont({
  variable: "--font-poppins",
  display: "swap",
  src: [
    { path: "./fonts/poppins-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/poppins-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/poppins-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/poppins-latin-700.woff2", weight: "700", style: "normal" },
  ],
});

const openSans = localFont({
  variable: "--font-open-sans",
  display: "swap",
  src: [{ path: "./fonts/open-sans-latin-variable.woff2", weight: "300 700", style: "normal" }],
});

export const metadata: Metadata = {
  applicationName: SERVGO_BRAND.name,
  title: {
    default: `${SERVGO_BRAND.name} — ${SERVGO_BRAND.tagline}`,
    template: `%s | ${SERVGO_BRAND.name}`,
  },
  description:
    "Simple point-of-sale software for small businesses. Sell in minutes, track orders, manage products and inventory from one easy dashboard.",
  keywords: ["POS", "point of sale", "small business", "inventory", "retail", "restaurant POS"],
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/icons/icon-192.png",
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: SERVGO_BRAND.shortName,
  },
  manifest: "/manifest.webmanifest",
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: SERVGO_BRAND.themeColor,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${poppins.variable} ${openSans.variable} antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
