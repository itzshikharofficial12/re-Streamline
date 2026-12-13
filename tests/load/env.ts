import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

export const env = {
  api: process.env.LOAD_API_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`,
  realtime:
    process.env.LOAD_REALTIME_URL ?? `http://localhost:${process.env.REALTIME_PORT ?? 4002}`,
  origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
  jwt: {
    secret:
      process.env.JWT_SECRET ??
      'streamline_dev_secret_key_needs_to_be_at_least_32_characters_long_min_256_bits',
    issuer: process.env.JWT_ISSUER ?? 'streamline',
    audience: process.env.JWT_AUDIENCE ?? 'streamline-app'
  }
};

/** All load-test accounts use this username prefix so they are easy to remove. */
export const PREFIX = 'lt_';
export const stateFile = path.join(here, '.load-state.json');
