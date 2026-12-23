import { randomUUID } from 'node:crypto';
import {
  authEventChartTypeSchema,
  authEventDailyResponseSchema,
  authEventListResponseSchema,
  signupFunnelResponseSchema,
  type AuthEventAccount,
  type AuthEventListResponse,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const korea = (local: string) => new Date(`${local}+09:00`);

/**
 * Auth events and the sign-up funnel on real PostgreSQL as `dormduri_backoffice` with the grant table applied. Each case
 * writes on its own dates, so the cases do not count each other's events.
 */
describe('auth events for operators', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let sequence = 0;

  const nextHash = () => {
    sequence += 1;
    return `v1:${sequence.toString(16).padStart(8, '0')}${'c'.repeat(56)}`;
  };
  const get = (path: string, operator = support) => test.http.get(path).set(bearer(operator.token));
  const daily = async (from: string, to: string) => {
    const response = await get(`/users/auth-events/daily?from=${from}&to=${to}`).expect(200);
    return authEventDailyResponseSchema.parse(response.body).counts;
  };
  const list = async (query: Record<string, string>) => {
    const response = await get(
      `/users/auth-events?${new URLSearchParams(query).toString()}`,
    ).expect(200);
    return authEventListResponseSchema.parse(response.body);
  };

  const account = async (
    createdAt: Date,
    options: { kind?: string; verified?: boolean; withdrawn?: boolean } = {},
  ): Promise<string> => {
    const { kind = 'MEMBER', verified = true, withdrawn = false } = options;
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')}
         ("id", "email", "emailNormalized", "emailVerifiedAt", "kind", "createdAt", "deletedAt")
       VALUES ($1, $2, $2, CASE WHEN $3 THEN $4::timestamptz END, $5::"UserAccountKind", $4, CASE WHEN $6 THEN now() END)`,
      [id, `${id}@school.test`, verified, createdAt, kind, withdrawn],
    );
    return id;
  };
  const event = async (
    type: string,
    createdAt: Date,
    from: { targetUserId?: string; emailHash?: string } = {},
  ): Promise<string> => {
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AuthSecurityEvent')}
         ("id", "type", "severity", "targetUserId", "emailHash", "requestIpHash", "userAgentHash", "metadata", "createdAt")
       VALUES ($1, $2::"AuthSecurityEventType", 'WARNING', $3, $4, 'v1:secret-ip', 'v1:secret-agent', '{"k":"secret-metadata"}', $5)`,
      [id, type, from.targetUserId ?? null, from.emailHash ?? null, createdAt],
    );
    return id;
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_auth_events');
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    for (const [operator, role] of [
      [support, 'SUPPORT_OPERATOR'],
      [editor, 'CONTENT_EDITOR'],
    ] as const) {
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
        [randomUUID(), operator.accountId, role],
      );
    }
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('refuses a role without the member permission', async () => {
    const period = 'from=2026-01-01&to=2026-01-02';
    await get(`/users/auth-events/daily?${period}`, editor).expect(403);
    await get(`/users/auth-events?${period}`, editor).expect(403);
    await get('/users/signup-funnel', editor).expect(403);
  });

  it('counts the days of a period in Korea time, from its first midnight to its last', async () => {
    await event('LOGIN_FAILURE', korea('2026-01-09T23:59:59.999'));
    const inside = [
      await event('LOGIN_FAILURE', korea('2026-01-10T00:00:00.000')),
      await event('LOGIN_FAILURE', korea('2026-01-10T23:59:59.999')),
      await event('LOGIN_FAILURE', korea('2026-01-11T00:00:00.000')),
      await event('LOGIN_FAILURE', korea('2026-01-11T23:59:59.999')),
    ];
    await event('LOGIN_FAILURE', korea('2026-01-12T00:00:00.000'));

    await expect(daily('2026-01-10', '2026-01-11')).resolves.toEqual([
      { date: '2026-01-10', type: 'LOGIN_FAILURE', account: 'NONE', count: 2 },
      { date: '2026-01-11', type: 'LOGIN_FAILURE', account: 'NONE', count: 2 },
    ]);
    const { events } = await list({ from: '2026-01-10', to: '2026-01-11' });
    expect(events.map(({ id }) => id)).toEqual(inside.toReversed());
  });

  it('takes a period of up to 90 days', async () => {
    for (const path of ['/users/auth-events/daily', '/users/auth-events']) {
      await get(`${path}?from=2025-01-01&to=2025-03-31`).expect(200);
      await get(`${path}?from=2025-01-01&to=2025-04-01`).expect(400);
      await get(`${path}?from=2025-01-02&to=2025-01-01`).expect(400);
    }
  });

  it('tells whose event it is, the same in the list and in the counts', async () => {
    const joined = korea('2026-02-01T09:00:00');
    const at = korea('2026-02-10T09:00:00');
    const member = await account(joined);
    const monitor = await account(joined, { kind: 'SYNTHETIC_UNATTENDED' });
    const ownerCheck = await account(joined, { kind: 'SYNTHETIC_OWNER_CHECK' });
    const memberHash = nextHash();
    const monitorHash = nextHash();
    await event('LOGIN_SUCCESS', joined, { targetUserId: member, emailHash: memberHash });
    // The login comes after the failure: it still says whose address it was.
    await event('ACCOUNT_SIGNUP_SUCCEEDED', korea('2026-02-20T09:00:00'), {
      targetUserId: monitor,
      emailHash: monitorHash,
    });

    // An address that passed on: until the second account it was the first one's.
    const passedOnHash = nextHash();
    const second = await account(korea('2026-02-10T12:00:00'));
    await event('LOGIN_SUCCESS', joined, { targetUserId: ownerCheck, emailHash: passedOnHash });
    await event('LOGIN_SUCCESS', at, { targetUserId: second, emailHash: passedOnHash });

    const expected = new Map<string, AuthEventAccount>([
      [await event('LOGIN_FAILURE', at, { targetUserId: member }), 'MEMBER'],
      [await event('LOGIN_FAILURE', at, { targetUserId: ownerCheck }), 'SYNTHETIC'],
      [await event('LOGIN_FAILURE', at, { emailHash: memberHash }), 'MEMBER'],
      [await event('LOGIN_LOCKOUT', at, { emailHash: monitorHash }), 'SYNTHETIC'],
      [await event('MAIL_SEND_FAILURE', at, { emailHash: nextHash() }), 'NONE'],
      [await event('MAIL_SEND_FAILURE', at), 'NONE'],
      [
        await event('VERIFICATION_CODE_REQUESTED', korea('2026-02-10T11:59:59.999'), {
          emailHash: passedOnHash,
        }),
        'SYNTHETIC',
      ],
      [
        await event('VERIFICATION_CODE_REQUESTED', korea('2026-02-10T12:00:00'), {
          emailHash: passedOnHash,
        }),
        'MEMBER',
      ],
      // The code request of a sign-up comes before the account.
      [
        await event('VERIFICATION_CODE_REQUESTED', korea('2026-02-01T08:59:59.999'), {
          emailHash: memberHash,
        }),
        'NONE',
      ],
    ]);

    const { events } = await list({ from: '2026-02-01', to: '2026-02-10', limit: '100' });
    const charted = events.filter(({ type }) => authEventChartTypeSchema.safeParse(type).success);
    expect(new Map(charted.map(({ id, account: whose }) => [id, whose]))).toEqual(expected);
    await expect(daily('2026-02-01', '2026-02-10')).resolves.toEqual(countsOf(charted));
  });

  it('pages through events of one time without losing or repeating one', async () => {
    const at = korea('2026-03-05T10:00:00');
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) ids.push(await event('SESSION_REVOKED', at));
    const older = await event('LOGIN_SUCCESS', korea('2026-03-05T09:00:00'));
    const period = { from: '2026-03-05', to: '2026-03-05', limit: '2' };

    const seen: string[] = [];
    let page = await list(period);
    seen.push(...page.events.map(({ id }) => id));
    while (page.nextPage) {
      page = await list({ ...period, ...page.nextPage });
      seen.push(...page.events.map(({ id }) => id));
    }
    expect(seen).toEqual([...ids.toSorted().toReversed(), older]);
  });

  it('lists one type, and nothing for a type it does not know', async () => {
    const at = korea('2026-03-20T10:00:00');
    await event('LOGIN_SUCCESS', at);
    const lockout = await event('LOGIN_LOCKOUT', at);
    const period = { from: '2026-03-20', to: '2026-03-20' };

    const known = await list({ ...period, type: 'LOGIN_LOCKOUT' });
    expect(known.events.map(({ id }) => id)).toEqual([lockout]);
    await expect(list({ ...period, type: 'TYPE_OF_A_LATER_VERSION' })).resolves.toEqual({
      events: [],
      nextPage: null,
    });
  });

  it('answers with eight characters of the email hash and nothing else about the person', async () => {
    const at = korea('2026-04-02T10:00:00');
    const member = await account(korea('2026-04-01T10:00:00'));
    const emailHash = nextHash();
    const id = await event('LOGIN_SUCCESS', at, { targetUserId: member, emailHash });

    const response = await get('/users/auth-events?from=2026-04-02&to=2026-04-02').expect(200);
    expect(response.body).toEqual({
      events: [
        {
          id,
          type: 'LOGIN_SUCCESS',
          severity: 'WARNING',
          occurredAt: at.toISOString(),
          account: 'MEMBER',
          emailHashPrefix: emailHash.slice(3, 11),
        },
      ],
      nextPage: null,
    });
  });

  it('follows the members who joined from the first Korea midnight of the period', async () => {
    const { rows } = await sandbox.admin.query<{ now: Date }>('SELECT now() AS "now"');
    const now = rows[0]?.now ?? new Date();
    const today = Date.parse(
      new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
    );
    const firstOfSeven = new Date(korea('1970-01-01T00:00:00').getTime() + today - 6 * DAY_MS);
    const before = new Date(firstOfSeven.getTime() - 1);

    const loggedIn = await account(firstOfSeven);
    await event('LOGIN_SUCCESS', now, { targetUserId: loggedIn });
    // The session a sign-up opens is not a login.
    const signedUp = await account(firstOfSeven);
    await event('ACCOUNT_SIGNUP_SUCCEEDED', firstOfSeven, { targetUserId: signedUp });
    await account(firstOfSeven, { verified: false });
    await account(firstOfSeven, { kind: 'SYNTHETIC_UNATTENDED' });
    await account(firstOfSeven, { withdrawn: true });
    const joinedBefore = await account(before);
    await event('LOGIN_SUCCESS', now, { targetUserId: joinedBefore });

    const funnel = async (query: string) => {
      const response = await get(`/users/signup-funnel${query}`).expect(200);
      const { measuredAt, ...steps } = signupFunnelResponseSchema.parse(response.body);
      expect(Date.parse(measuredAt)).toBeGreaterThanOrEqual(now.getTime());
      return steps;
    };
    const week = { days: 7, signedUpCount: 3, emailVerifiedCount: 2, firstLoginCount: 1 };
    await expect(funnel('')).resolves.toEqual(week);
    await expect(funnel('?days=7')).resolves.toEqual(week);
    await expect(funnel('?days=30')).resolves.toEqual({
      days: 30,
      signedUpCount: 4,
      emailVerifiedCount: 3,
      firstLoginCount: 2,
    });
    await get('/users/signup-funnel?days=8').expect(400);
  });

  it('records no view: the answers name no member', async () => {
    const { rows } = await sandbox.admin.query<{ count: number }>(
      `SELECT COUNT(*)::int AS "count" FROM ${sandbox.table('AdminAuditEvent')} WHERE "action" = 'TARGET_VIEW'`,
    );
    expect(rows).toEqual([{ count: 0 }]);
  });
});

/** The daily rows a list of chart events adds up to. */
function countsOf(events: AuthEventListResponse['events']) {
  const counts = new Map<string, number>();
  for (const { type, account, occurredAt } of events) {
    const date = new Date(Date.parse(occurredAt) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const key = `${date} ${type} ${account}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([key, count]) => {
      const [date, type, account] = key.split(' ');
      return { date, type, account, count };
    });
}
