import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Self-contained server output, used by the Docker image.
  output: "standalone",
};

export default nextConfig;
