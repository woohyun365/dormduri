import { registerAs } from '@nestjs/config';
import { readNumberEnv } from '#platform/config/environment/env.helpers.js';

export const LEGAL_PUBLIC_READ_REUSE_WINDOW_ENV = 'LEGAL_PUBLIC_READ_REUSE_WINDOW_MS';
/**
 * How long the published version reader answers public readings from one database read (D-LC17). A version takes
 * effect at 00:00 KST from a database read, so the window never reaches past the next 00:00 KST; a newly approved or
 * withdrawn version shows on the public pages at most this long after the approval. 0 reads the database for every
 * request.
 */
export const DEFAULT_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS = 5_000;
export const MAX_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS = 60_000;

export default registerAs('legal', () => ({
  publicReadReuseWindowMs: readNumberEnv(
    process.env,
    LEGAL_PUBLIC_READ_REUSE_WINDOW_ENV,
    DEFAULT_LEGAL_PUBLIC_READ_REUSE_WINDOW_MS,
    { min: 0 },
  ),
}));
