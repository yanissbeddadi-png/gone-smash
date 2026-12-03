import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  // Le dépôt contient un autre projet (GONE SMASH) à la racine : on fixe la racine de SONAR.
  outputFileTracingRoot: path.resolve(process.cwd()),
};

export default nextConfig;
