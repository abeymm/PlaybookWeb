import type { NextConfig } from "next";
import { hiddenRedirects } from "./src/lib/hiddenRoutes";

const nextConfig: NextConfig = {
  // Hidden pages: see src/lib/hiddenRoutes.ts (one list, one line per page).
  async redirects() {
    return hiddenRedirects();
  },
  async headers() {
    return [
      {
        source: "/.well-known/apple-app-site-association",
        headers: [
          {
            key: "Content-Type",
            value: "application/json",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
