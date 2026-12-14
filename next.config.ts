import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { execSync } from "node:child_process";

function getRevision(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    return process.env.VERCEL_GIT_COMMIT_SHA;
  }
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
  } catch {
    return `build-${Date.now()}`;
  }
}

const revision = getRevision();

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // Precache offline shell only. Do not precache /pos HTML — a frozen mobile tab
  // after deploy otherwise wakes with a stale document + new chunks (Application error).
  additionalPrecacheEntries: [{ url: "/offline", revision }],
  manifestTransforms: [
    async (manifestEntries) => ({
      manifest: manifestEntries.filter(
        (entry) =>
          !entry.url.includes(
            "/_next/static/chunks/next/dist/client/components/builtin/",
          ),
      ),
      warnings: [],
    }),
  ],
});

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "flexibiz.sfo3.cdn.digitaloceanspaces.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.digitaloceanspaces.com",
      },
      {
        protocol: "https",
        hostname: "*.cdn.digitaloceanspaces.com",
      },
    ],
  },

  outputFileTracingIncludes: {
    "/*": ["node_modules/.prisma/client/**/*"],
  },
};

export default withSerwist(nextConfig);
