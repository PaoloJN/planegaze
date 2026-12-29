import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['three'],
  // A self-contained server for the Docker image (see Dockerfile).
  output: 'standalone',
  // Nothing here uses next/image, so the image optimizer (and its attack surface) is off.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
