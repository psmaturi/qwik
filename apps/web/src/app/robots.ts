import type { MetadataRoute } from "next";

// Public pages may be indexed; everything personal or operational is excluded.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/staff", "/t/", "/display/", "/dev/", "/onboarding", "/api/"] }],
  };
}
