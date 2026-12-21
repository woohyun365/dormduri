import { describe, expect, it } from 'vitest';
import {
  DATABASE_LOGIN_CHECKS,
  runDatabaseLoginSmoke,
  type LoginSmokeConnection,
} from './database-login-smoke.js';

const env = Object.fromEntries(
  DATABASE_LOGIN_CHECKS.map((check) => [
    check.env,
    `postgresql://${check.loginUser}:pw@db/dormduri`,
  ]),
);

const denied = (code = '42501') => Object.assign(new Error('permission denied'), { code });

/** A connection that answers like the grant table for the LOGIN user in the URL. */
function fakeConnect(answer: (loginUser: string, sql: string) => Error | null) {
  const closed: string[] = [];
  const connect = (url: string): Promise<LoginSmokeConnection> => {
    const loginUser = new URL(url).username;
    return Promise.resolve({
      query: (sql) => {
        if (sql.includes('current_user')) {
          return Promise.resolve({ rows: [{ loginUser }] });
        }
        const failure = answer(loginUser, sql);
        return failure ? Promise.reject(failure) : Promise.resolve({ rows: [] });
      },
      end: () => {
        closed.push(loginUser);
        return Promise.resolve();
      },
    });
  };
  return { connect, closed };
}

const grantTable = (loginUser: string, sql: string) => {
  const readsRetained = sql.includes('"RetainedIdentity"');
  return readsRetained === (loginUser === 'dormduri_backoffice_disclosure') ? null : denied();
};

describe('database login smoke', () => {
  it('passes the three LOGIN users with one allowed and one refused read each and closes them', async () => {
    const { connect, closed } = fakeConnect(grantTable);
    const results = await runDatabaseLoginSmoke(env, connect);
    expect(results).toEqual(
      DATABASE_LOGIN_CHECKS.map(({ env: name, loginUser }) => ({
        env: name,
        loginUser,
        failure: null,
      })),
    );
    expect(closed).toEqual(DATABASE_LOGIN_CHECKS.map((check) => check.loginUser));
  });

  it('reads no row: every statement is LIMIT 0', () => {
    for (const check of DATABASE_LOGIN_CHECKS) {
      expect(check.allowed).toMatch(/ LIMIT 0$/u);
      expect(check.refused).toMatch(/ LIMIT 0$/u);
    }
  });

  it('fails when a refused read is allowed, or fails for another reason than the privilege', async () => {
    const open = await runDatabaseLoginSmoke(env, fakeConnect(() => null).connect);
    expect(open.map((result) => result.failure)).toEqual([
      'refused_read_allowed',
      'refused_read_allowed',
      'refused_read_allowed',
    ]);
    const missingTable = await runDatabaseLoginSmoke(
      env,
      fakeConnect((loginUser, sql) =>
        grantTable(loginUser, sql) === null ? null : denied('42P01'),
      ).connect,
    );
    expect(missingTable.map((result) => result.failure)).toEqual([
      'refused_read_failed',
      'refused_read_failed',
      'refused_read_failed',
    ]);
  });

  it('fails a swapped URL, a missing URL and a login that does not open, naming no URL', async () => {
    const swapped = {
      ...env,
      BACKOFFICE_DATABASE_URL: env.BACKOFFICE_RETENTION_DATABASE_URL,
      BACKOFFICE_DISCLOSURE_DATABASE_URL: undefined,
    };
    const { connect } = fakeConnect(grantTable);
    const results = await runDatabaseLoginSmoke(swapped, (url) => Promise.resolve(connect(url)));
    expect(results.map((result) => result.failure)).toEqual([
      'login_user_mismatch',
      null,
      'url_missing',
    ]);
    const refused = await runDatabaseLoginSmoke(env, () =>
      Promise.reject(new Error('password authentication failed')),
    );
    expect(refused.map((result) => result.failure)).toEqual([
      'login_failed',
      'login_failed',
      'login_failed',
    ]);
    expect(JSON.stringify([...results, ...refused])).not.toMatch(/postgres|pw@|authentication/u);
  });
});
