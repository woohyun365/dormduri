import {
  CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
  defaultCodeRequestBackstopLimit,
  LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  LOCAL_AUTH_PERSISTENCE_HMAC_SECRET,
} from '@repo/account-data-access';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The deployment env manifest check loads auth.config.ts where no database client is generated, so the config keeps its
// own literals instead of importing the library. The backoffice API reads the library's.
describe('auth config defaults shared with the backoffice API', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    ['production', true],
    ['development', false],
  ])('match the account library in %s', async (nodeEnv, isProduction) => {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.resetModules();
    const config = await import('./auth.config.js');

    expect({
      secret: config.DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
      keyVersion: config.DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
      windowSeconds: config.DEFAULT_CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
      limit: config.DEFAULT_CODE_REQUEST_BACKSTOP_LIMIT,
    }).toEqual({
      secret: LOCAL_AUTH_PERSISTENCE_HMAC_SECRET,
      keyVersion: LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
      windowSeconds: CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
      limit: defaultCodeRequestBackstopLimit(isProduction),
    });
  });
});
