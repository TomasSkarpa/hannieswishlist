import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Browsers load pictures straight from the shops. The image optimizer would let
  // anyone on the internet make this server download and decode files.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
