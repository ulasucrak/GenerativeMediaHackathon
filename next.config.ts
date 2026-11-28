import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A stray lockfile in a parent folder can confuse root detection.
  turbopack: { root: process.cwd() },
  images: {
    // fal returns images from its CDN
    remotePatterns: [{ protocol: "https", hostname: "**.fal.media" }],
  },
};

export default nextConfig;
