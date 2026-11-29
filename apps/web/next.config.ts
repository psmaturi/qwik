import path from "node:path";
import type { NextConfig } from "next";

// The browser talks to the API through /api/* on the same origin (first-party cookies, no CORS).
const API_URL = process.env.API_INTERNAL_URL ?? "http://localhost:4100";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  poweredByHeader: false,
  // No floating Next.js dev indicator over the UI.
  devIndicators: false,
  async headers() {
    return [
      // The service worker must never be served stale.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Status-page URLs contain the secret token slug: never send it to other sites.
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
