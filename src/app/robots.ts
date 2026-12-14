import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { hiddenDisallowPaths } from "@/lib/hiddenRoutes";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/dashboard/",
          "/login",
          "/private/",
          "/protected/",
          "/api/",
          ...hiddenDisallowPaths(),
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
