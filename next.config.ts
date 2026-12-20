import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // Everything in public/ except the Bible (~8 MB). Its books are cached one at
  // a time as they are read — see the /bible/ route in sw.ts.
  globPublicPatterns: ["*", "!(bible)/**/*"],
});

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/proxy/gse",
        destination: "https://dev.kwayisi.org/apis/gse/live",
      },
      {
        source: "/api/proxy/crypto/:path*",
        destination:
          "https://api.coingecko.com/api/v3/simple/price?ids=:path*&vs_currencies=usd",
      },
    ];
  },
};

export default withSerwist(nextConfig);
