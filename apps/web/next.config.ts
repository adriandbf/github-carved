import type { NextConfig } from 'next';

/**
 * The site is a static export. It is meant to share a domain with the hosted endpoint,
 * which serves /carved/*, /wrapped/* and /packs/*, so those links are same-origin.
 */
const config: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
  // Emit credits/index.html rather than credits.html, so any static host serves /credits/.
  trailingSlash: true,
  reactStrictMode: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@carved/core', '@carved/style-packs'],
};

export default config;
