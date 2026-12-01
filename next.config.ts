import type { NextConfig } from "next";

const config: NextConfig = {
  // Keep the dev overlay badge out of the way; errors still show.
  devIndicators: false,
  poweredByHeader: false,
  turbopack: {
    // This folder is the whole app; do not look for a workspace root above it.
    root: process.cwd(),
  },
};

export default config;
