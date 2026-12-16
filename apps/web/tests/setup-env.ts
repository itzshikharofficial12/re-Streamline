/**
 * Loads the repository's root .env before the tests run, like the API, realtime and the Next.js
 * config do, so NEXT_PUBLIC_API_URL there is honoured. Variables already set win; CI has no file.
 */
import path from 'node:path';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../../.env'));
} catch {
  /* no root .env */
}
