import { hashAuthPersistenceDimension } from '@repo/account-data-access';
import { describe, expect, it, vi } from 'vitest';
import type { LoginSmokeConnection } from './database-login-smoke.js';
import { runLookupKeyCheck } from './lookup-key-check.js';

const KEY = { secret: 'shared-secret', keyVersion: 'v1' };
const EMAIL = 'student@school.test';
const URL_TEXT = 'postgresql://dormduri_backoffice:pw@db/dormduri';

function connection(rows: Record<string, unknown>[] | Error) {
  const query = vi.fn((_sql: string, _values?: unknown[]) =>
    rows instanceof Error ? Promise.reject(rows) : Promise.resolve({ rows }),
  );
  const end = vi.fn(() => Promise.resolve());
  const connect = vi.fn((_url: string): Promise<LoginSmokeConnection> =>
    Promise.resolve({ query, end }),
  );
  return { query, end, connect };
}
const login = (secret: string) => ({
  emailNormalized: EMAIL,
  emailHash: hashAuthPersistenceDimension('subject', EMAIL, secret, 'v1'),
});

describe('lookup key check', () => {
  it('matches when the user API stored the same hash for the same address', async () => {
    const { query, end, connect } = connection([login(KEY.secret)]);
    await expect(runLookupKeyCheck(URL_TEXT, KEY, connect)).resolves.toBe('match');
    expect(connect).toHaveBeenCalledWith(URL_TEXT);
    // The version with its separator, so v1 does not pick a row of v10.
    expect(query).toHaveBeenCalledWith(expect.stringContaining('LIMIT 1'), ['v1:']);
    expect(end).toHaveBeenCalledOnce();
  });

  it('is a mismatch when the user API has another secret', async () => {
    const { connect } = connection([login('another-secret')]);
    await expect(runLookupKeyCheck(URL_TEXT, KEY, connect)).resolves.toBe('mismatch');
  });

  it('is unverified without a login of a present member under this key version', async () => {
    const { connect } = connection([]);
    await expect(runLookupKeyCheck(URL_TEXT, KEY, connect)).resolves.toBe('unverified');
  });

  it('fails when the login cannot be read, and closes the connection', async () => {
    const refused = connection(new Error('permission denied for student@school.test'));
    await expect(runLookupKeyCheck(URL_TEXT, KEY, refused.connect)).resolves.toBe('failed');
    expect(refused.end).toHaveBeenCalledOnce();
    await expect(
      runLookupKeyCheck(URL_TEXT, KEY, () => Promise.reject(new Error('no route'))),
    ).resolves.toBe('failed');
  });
});
