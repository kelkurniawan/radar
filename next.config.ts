import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The dev indicator overlaps the first bottom-tab item at phone widths; e2e runs hide it.
  devIndicators: process.env.RUTEKITA_E2E === "1" ? false : undefined,
};

export default nextConfig;
