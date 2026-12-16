import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Read the repository's root .env like the API and realtime do, so NEXT_PUBLIC_* values there
// apply to the web app too. Variables already set in the environment win; the file is optional
// (Docker builds and Vercel pass variables directly).
try {
  process.loadEnvFile(path.join(repoRoot, '.env'));
} catch {
  /* no root .env */
}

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
      return [
        // The home page (live now, replays, categories) is served at "/".
        { source: '/discover', destination: '/', permanent: true },
        { source: '/live', destination: '/', permanent: false },
        // The pre-launch landing pages were removed.
        { source: '/about', destination: '/docs', permanent: true },
        // Creator pages moved into Creator Studio (UI refactor 2/6).
        { source: '/dashboard', destination: '/studio', permanent: true },
        { source: '/analytics/:path*', destination: '/studio/analytics/:path*', permanent: true },
        { source: '/recordings', destination: '/studio/recordings', permanent: true },
        { source: '/moderation', destination: '/studio/moderation', permanent: true },
        // Legal pages live in the standalone docs site.
        { source: '/terms', destination: '/docs/terms', permanent: true },
        { source: '/guidelines', destination: '/docs/guidelines', permanent: true },
        { source: '/privacy', destination: '/docs/privacy', permanent: true },
        { source: '/legal', destination: '/docs/legal', permanent: true }
      ];
    }
  };
}
