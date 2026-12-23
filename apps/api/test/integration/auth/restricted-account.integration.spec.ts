import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PrometheusRegistryService } from '../../../src/platform/observability/metrics/prometheus-registry.service.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp, SESSION_PASSWORD, type SignedIn } from './session-http.fixture.js';

type Restriction =
  { status: 'SUSPENDED'; until: 'future' | 'none' } | { status: 'BANNED'; until: 'none' };

const RESTRICTIONS: readonly { name: string; restriction: Restriction }[] = [
  { name: 'suspended until a later time', restriction: { status: 'SUSPENDED', until: 'future' } },
  { name: 'suspended without an end', restriction: { status: 'SUSPENDED', until: 'none' } },
  // A ban ends never, and the database refuses an end time on it (enforcement-ledger.integration.spec.ts).
  { name: 'banned', restriction: { status: 'BANNED', until: 'none' } },
];

// Suspended and banned accounts (authentication AU-R40·AU-R46, catalog VL-25): sign-in answers the restriction only to
// the right password, and the account's sessions stop at session check, renewal and protected routes while the
// suspension lasts by the database clock. The sessions are refused as they are read, not revoked; only an old renewal
// token presented meanwhile is reuse and revokes its session (AU-R45).
describe('Restricted account HTTP boundaries', () => {
  const suite = useIntegrationTestSuite('auth_restricted_account');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  /** Sets the account state with the database clock: `future` is three days ahead, `past` a minute ago. */
  async function restrict(
    email: string,
    status: 'ACTIVE' | 'SUSPENDED' | 'BANNED',
    until: 'future' | 'past' | 'none',
  ) {
    const suspendedUntil = {
      future: `now() + interval '3 days'`,
      past: `now() - interval '1 minute'`,
      none: 'NULL',
    }[until];
    const updated = await auth.adminQuery(
      `UPDATE "UserAccount" SET "status" = $2::"UserAccountStatus", "suspendedUntil" = ${suspendedUntil}
       WHERE "emailNormalized" = $1`,
      [email, status],
    );
    expect(updated).toBe(1);
    return suite.prisma.userAccount.findUniqueOrThrow({
      where: { emailNormalized: email },
      select: { id: true, suspendedUntil: true },
    });
  }

  function login(email: string, password: string) {
    return request(sessions.server())
      .post('/auth/login')
      .send({ email, password, rememberMe: false });
  }

  // The metrics registry belongs to the suite's app and counts every case, so cases read increases.
  async function restrictedLogins() {
    const exported = await suite.app
      .get(PrometheusRegistryService, { strict: false })
      .getRegister()
      .metrics();
    const match = /^api_auth_login_attempts_total\{[^}]*outcome="restricted"[^}]*\} (\d+)$/mu.exec(
      exported,
    );
    return match ? Number(match[1]) : 0;
  }

  async function expectSessionRefused(signedIn: SignedIn) {
    expect(await sessions.sessionState(signedIn.accessToken)).toBe('SESSION_REVOKED');
    await sessions.listSessions(signedIn.accessToken).expect(401);
    expect((await sessions.renew(signedIn.renewalToken).expect(200)).body).toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
  }

  it.each(RESTRICTIONS)(
    'answers the right password on an account $name with the restriction and no session',
    async ({ restriction }) => {
      const email = `restricted-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
      await sessions.createAccount(email);
      const account = await restrict(email, restriction.status, restriction.until);
      const before = await restrictedLogins();

      const response = await login(email, SESSION_PASSWORD).expect(200);

      expect(response.body).toEqual({
        success: false,
        code: 'AUTH_ACCOUNT_RESTRICTED',
        error: '이용이 제한된 계정이에요.',
        userActionable: false,
        restriction:
          restriction.status === 'BANNED'
            ? { status: 'BANNED' }
            : {
                status: 'SUSPENDED',
                suspendedUntil: account.suspendedUntil?.toISOString() ?? null,
              },
      });
      expect(await suite.prisma.authSession.count({ where: { userId: account.id } })).toBe(0);
      expect(await restrictedLogins()).toBe(before + 1);
      expect(
        await suite.prisma.authSecurityEvent.findMany({
          where: { targetUserId: account.id },
          select: { type: true, severity: true, metadata: true },
        }),
      ).toEqual([
        {
          type: 'LOGIN_FAILURE',
          severity: 'WARNING',
          metadata: {
            metricName: 'auth.login.failure',
            reason: 'account_restricted',
            accountStatus: restriction.status,
          },
        },
      ]);
    },
  );

  it.each(RESTRICTIONS)(
    'answers a wrong password on an account $name like a wrong password on an active account',
    async ({ restriction }) => {
      const email = `restricted-wrong-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
      await sessions.createAccount(email);
      await sessions.createAccount('active-wrong@kangwon.ac.kr');
      await restrict(email, restriction.status, restriction.until);

      const restricted = await login(email, 'Wrong2468pass').expect(200);
      const active = await login('active-wrong@kangwon.ac.kr', 'Wrong2468pass').expect(200);

      expect(restricted.body).toEqual(active.body);
      expect(restricted.body).toMatchObject({ success: false, code: 'AUTH_INVALID_CREDENTIALS' });
      expect(restricted.body).not.toHaveProperty('restriction');
    },
  );

  it('signs in an account whose suspension ended by the database clock', async () => {
    const email = 'suspension-ended@kangwon.ac.kr';
    await sessions.createAccount(email);
    await restrict(email, 'SUSPENDED', 'past');

    const response = await sessions.login(email).expect(200);

    expect(response.body).toMatchObject({ success: true });
    expect(response.body).not.toHaveProperty('restriction');
    await sessions.listSessions((response.body as SignedIn).accessToken).expect(200);
  });

  it.each(RESTRICTIONS)(
    'refuses the sessions of an account $name without revoking them and lets them work again once it ends',
    async ({ restriction }) => {
      const email = `restricted-session-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
      await sessions.createAccount(email);
      const laptop = await sessions.signIn(email);
      const phone = await sessions.signIn(email);
      const account = await restrict(email, restriction.status, restriction.until);

      await expectSessionRefused(laptop);
      expect(await sessions.sessionState(phone.accessToken)).toBe('SESSION_REVOKED');
      expect(
        await suite.prisma.authSession.count({
          where: { userId: account.id, revokedAt: { not: null } },
        }),
      ).toBe(0);

      // Lifting the restriction (the end time passed, or the state is active again) opens the same sessions.
      if (restriction.status === 'SUSPENDED') {
        await restrict(email, 'SUSPENDED', 'past');
      } else {
        await restrict(email, 'ACTIVE', 'none');
      }
      expect(await sessions.sessionState(phone.accessToken)).toBe('authenticated');
      await sessions.listSessions(phone.accessToken).expect(200);
      expect((await sessions.renew(phone.renewalToken).expect(200)).body).toMatchObject({
        success: true,
      });
    },
  );

  // The kept row still answers to renewal-token reuse (authentication AU-R45): an old token presented while the
  // account is restricted revokes the family, and the current or previous token is only refused.
  it.each(RESTRICTIONS)(
    'treats an old renewal token presented while the account is $name as reuse and revokes the session',
    async ({ restriction }) => {
      const email = `restricted-reuse-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
      await sessions.createAccount(email);
      const signedIn = await sessions.signIn(email);
      const renewed = (await sessions.renew(signedIn.renewalToken).expect(200)).body as {
        success: boolean;
        renewalToken: string;
      };
      expect(renewed.success).toBe(true);
      const account = await restrict(email, restriction.status, restriction.until);

      async function setPreviousTokenValidUntil(validUntil: string) {
        expect(
          await auth.adminQuery(
            `UPDATE "AuthSession" SET "previousRefreshTokenValidUntil" = ${validUntil} WHERE "id" = $1`,
            [signedIn.sessionId],
          ),
        ).toBe(1);
      }
      const revokedSessions = () =>
        suite.prisma.authSession.count({
          where: { userId: account.id, revokedAt: { not: null } },
        });

      // Within the grace the previous token is refused like the current one, not answered as stale.
      await setPreviousTokenValidUntil(`now() + interval '1 hour'`);
      expect((await sessions.renew(signedIn.renewalToken).expect(200)).body).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REQUIRED',
      });
      expect((await sessions.renew(renewed.renewalToken).expect(200)).body).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REQUIRED',
      });
      expect(await revokedSessions()).toBe(0);

      // Past the grace the first token is reuse: the session is revoked and the event recorded once.
      await setPreviousTokenValidUntil(`now() - interval '1 second'`);
      expect((await sessions.renew(signedIn.renewalToken).expect(200)).body).toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REUSED',
      });
      expect(await revokedSessions()).toBe(1);
      expect(
        await suite.prisma.authSecurityEvent.count({
          where: { sessionId: signedIn.sessionId, type: 'SESSION_TOKEN_REUSE_DETECTED' },
        }),
      ).toBe(1);
    },
  );
});
