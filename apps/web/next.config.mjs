import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * `next dev` and `next build` write to separate folders. Sharing `.next` lets a
 * production build (e.g. `pnpm build` while `pnpm dev` is running) overwrite the dev
 * server's compiled chunks, which shows up as "Cannot find module './NNN.js'".
 *
 * @param {string} phase
 * @returns {import('next').NextConfig}
 */
export default function nextConfig(phase) {
  return {
    reactStrictMode: true,
    transpilePackages: ['@streamline/types'],
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    // Self-contained server bundle for the production Docker image (monorepo-aware tracing).
    output: 'standalone',
    experimental: { outputFileTracingRoot: repoRoot },
    async redirects() {
      return [{ source: '/live', destination: '/discover', permanent: false }];
    }
  };
}
