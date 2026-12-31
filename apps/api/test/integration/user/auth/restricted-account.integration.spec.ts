import { RequestMethod } from '@nestjs/common';
import {
  AUTH_RESTRICTED_SESSION_ACCEPTED,
  AUTH_RESTRICTED_SESSION_HEADER,
} from '@repo/account-contract';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { CurrentSessionQuery } from '#user/auth/sessions/current-session.query.js';
import { PrometheusRegistryService } from '#platform/observability/metrics/prometheus-registry.service.js';
import {
  expectedRoutes,
  restrictedAccountAllowedRoutes,
} from '../../../architecture/security/auth-access-route-matrix.fixture.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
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

// Suspended and banned accounts (authentication AU-R40·AU-R46, catalog VL-25) for a client that does not say it takes a
// restricted session; the last group is the client that does (AU-R164). Sign-in answers the restriction only to the
// right password, and the account's sessions stop at session check, renewal and protected routes while the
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
        accessToken: string;
        renewalToken: string;
      };
      expect(renewed.success).toBe(true);
      // The token before is an old one once the new tokens are used (AU-R45).
      await sessions.listSessions(renewed.accessToken).expect(200);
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

  // A client that names the restricted session header gets a session that reaches the allowed routes alone (AU-R164).
  describe('with a client that takes a restricted session', () => {
    const accepting = (call: request.Test) =>
      call.set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED);

    async function signInRestricted(email: string): Promise<SignedIn> {
      const response = await accepting(login(email, SESSION_PASSWORD)).expect(200);
      const body = response.body as { success: boolean; accessToken: string; renewalToken: string };
      expect(body.success, JSON.stringify(body)).toBe(true);
      return {
        accessToken: body.accessToken,
        renewalToken: body.renewalToken,
        sessionId: body.accessToken.split('.')[1]!,
      };
    }

    function restrictionBody(status: Restriction['status'], suspendedUntil: Date | null) {
      return status === 'BANNED'
        ? { status: 'BANNED' }
        : { status: 'SUSPENDED', suspendedUntil: suspendedUntil?.toISOString() ?? null };
    }

    const sessionView = async (accessToken: string) =>
      (await accepting(sessions.currentSession(accessToken)).expect(200)).body as Record<
        string,
        unknown
      >;

    const revokedSessions = (userId: string) =>
      suite.prisma.authSession.count({ where: { userId, revokedAt: { not: null } } });

    it.each(RESTRICTIONS)(
      'signs in an account $name with the restriction, and another client cannot use that session',
      async ({ restriction }) => {
        const email = `taking-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
        await sessions.createAccount(email);
        const account = await restrict(email, restriction.status, restriction.until);
        const expected = restrictionBody(restriction.status, account.suspendedUntil);
        const before = await restrictedLogins();

        const { body } = (await accepting(login(email, SESSION_PASSWORD)).expect(200)) as {
          body: SignedIn & { success: boolean };
        };

        expect(body).toMatchObject({ success: true, user: { id: account.id } });
        expect(body).toHaveProperty('restriction', expected);
        expect(body).not.toHaveProperty('reconsentRequired');
        expect(await sessionView(body.accessToken)).toMatchObject({
          authenticated: true,
          user: { id: account.id },
          restriction: expected,
        });
        expect(await restrictedLogins()).toBe(before + 1);
        expect(
          await suite.prisma.authSecurityEvent.findMany({
            where: { targetUserId: account.id, type: { in: ['LOGIN_SUCCESS', 'LOGIN_FAILURE'] } },
            select: { type: true, metadata: true },
          }),
        ).toEqual([
          {
            type: 'LOGIN_SUCCESS',
            metadata: { rememberMe: false, accountStatus: restriction.status },
          },
        ]);

        // The session is not a way around the refusal: without the header it reads as signed out and stays.
        await expectSessionRefused({ ...body, sessionId: body.accessToken.split('.')[1]! });
        expect(await revokedSessions(account.id)).toBe(0);
      },
    );

    it('takes no other value of the header, and a wrong password says nothing of the restriction', async () => {
      const email = 'taking-value@kangwon.ac.kr';
      await sessions.createAccount(email);
      await restrict(email, 'SUSPENDED', 'future');

      for (const value of ['true', '0']) {
        const refused = await login(email, SESSION_PASSWORD)
          .set(AUTH_RESTRICTED_SESSION_HEADER, value)
          .expect(200);
        expect(refused.body, value).toMatchObject({
          success: false,
          code: 'AUTH_ACCOUNT_RESTRICTED',
        });
      }
      const wrong = await accepting(login(email, 'Wrong2468pass')).expect(200);
      expect(wrong.body).toMatchObject({ success: false, code: 'AUTH_INVALID_CREDENTIALS' });
      expect(wrong.body).not.toHaveProperty('restriction');
    });

    it.each(RESTRICTIONS)(
      'reaches the allowed routes and no other on an account $name',
      async ({ restriction }) => {
        const email = `taking-routes-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
        await sessions.createAccount(email);
        await restrict(email, restriction.status, restriction.until);
        const { accessToken } = await signInRestricted(email);
        const routes = expectedRoutes
          .filter((route) => route.access !== 'public')
          .map((route) => ({
            name: `${RequestMethod[route.method]} ${route.path}`,
            method: RequestMethod[route.method].toLowerCase() as 'get' | 'post' | 'patch',
            url: `/${route.path.replace(/:\w+/gu, 'unknown-id')}`,
          }))
          // Signing out ends the session, so it is asked last.
          .sort((a, b) => Number(a.url === '/auth/logout') - Number(b.url === '/auth/logout'));
        const reached: string[] = [];

        for (const { name, method, url } of routes) {
          auth.resetThrottles();
          const call = accepting(request(sessions.server())[method](url)).set(
            'Authorization',
            `Bearer ${accessToken}`,
          );
          const response = await (method === 'get' ? call : call.send({}));
          if (response.status === 403) {
            expect(response.body, name).toMatchObject({ code: 'AUTH_ACCOUNT_RESTRICTED' });
          } else {
            expect([200, 201, 204, 400, 404, 409], `${name} ${response.status}`).toContain(
              response.status,
            );
            reached.push(name);
          }
        }

        expect(reached.sort()).toEqual([...restrictedAccountAllowedRoutes].sort());
        expect(await sessions.sessionState(accessToken)).not.toBe('authenticated');
      },
    );

    it.each(RESTRICTIONS)(
      'renews on an account $name, answers the token before as stale and reuse as reuse',
      async ({ restriction }) => {
        const email = `taking-renew-${restriction.status.toLowerCase()}-${restriction.until}@kangwon.ac.kr`;
        await sessions.createAccount(email);
        const account = await restrict(email, restriction.status, restriction.until);
        const signedIn = await signInRestricted(email);
        const renew = async (token: string) =>
          (await accepting(sessions.renew(token)).expect(200)).body as Record<string, unknown>;
        const setPreviousTokenValidUntil = (validUntil: string) =>
          auth.adminQuery(
            `UPDATE "AuthSession" SET "previousRefreshTokenValidUntil" = ${validUntil} WHERE "id" = $1`,
            [signedIn.sessionId],
          );

        const renewed = await renew(signedIn.renewalToken);
        expect(renewed).toMatchObject({ success: true });
        expect(await sessionView(renewed.accessToken as string)).toHaveProperty(
          'restriction',
          restrictionBody(restriction.status, account.suspendedUntil),
        );
        // The token before is an old one once the new tokens are used, also by a call that is refused (AU-R45).
        await accepting(sessions.listSessions(renewed.accessToken as string)).expect(403);

        await setPreviousTokenValidUntil(`now() + interval '1 hour'`);
        expect(await renew(signedIn.renewalToken)).toMatchObject({
          success: false,
          code: 'AUTH_SESSION_RENEWAL_STALE',
        });
        expect(await revokedSessions(account.id)).toBe(0);

        await setPreviousTokenValidUntil(`now() - interval '1 second'`);
        expect(await renew(signedIn.renewalToken)).toMatchObject({
          success: false,
          code: 'AUTH_SESSION_RENEWAL_REUSED',
        });
        expect(await revokedSessions(account.id)).toBe(1);
      },
    );

    it('narrows a session opened before the restriction and widens it again once the restriction ends', async () => {
      const email = 'taking-before@kangwon.ac.kr';
      await sessions.createAccount(email);
      const { accessToken, sessionId } = await sessions.signIn(email);
      const listSessions = () => accepting(sessions.listSessions(accessToken));
      const realtimeActor = () =>
        suite.app.get(CurrentSessionQuery, { strict: false }).resolveSessionActorContext(sessionId);
      await listSessions().expect(200);
      expect(await realtimeActor()).not.toBeNull();

      const account = await restrict(email, 'SUSPENDED', 'future');

      expect(await sessionView(accessToken)).toHaveProperty(
        'restriction',
        restrictionBody('SUSPENDED', account.suspendedUntil),
      );
      expect((await listSessions().expect(403)).body).toMatchObject({
        code: 'AUTH_ACCOUNT_RESTRICTED',
      });
      // A realtime ticket issued before the restriction opens no connection.
      expect(await realtimeActor()).toBeNull();

      // The end time passes by the database clock while the row still says suspended.
      await restrict(email, 'SUSPENDED', 'past');
      const open = await sessionView(accessToken);
      expect(open).toMatchObject({ authenticated: true });
      expect(open).not.toHaveProperty('restriction');
      await listSessions().expect(200);
      expect(await realtimeActor()).not.toBeNull();
    });

    it('does not ask a restricted member for reconsent, and reads the gate again after the restriction', async () => {
      const email = 'taking-reconsent@kangwon.ac.kr';
      await sessions.createAccount(email);
      const { accessToken, sessionId } = await sessions.signIn(email);
      // The gate stands on the session and is due to be read again; no version asks here, so a read clears it.
      const owe = () =>
        auth.adminQuery(
          `UPDATE "AuthSession" SET "reconsentRequired" = true, "reconsentCheckAt" = now() - interval '1 minute'
           WHERE "id" = $1`,
          [sessionId],
        );
      const stored = () =>
        suite.prisma.authSession.findUniqueOrThrow({
          where: { id: sessionId },
          select: { reconsentRequired: true },
        });
      expect(await owe()).toBe(1);
      await restrict(email, 'BANNED', 'none');

      const restricted = await sessionView(accessToken);
      expect(restricted).toHaveProperty('restriction', { status: 'BANNED' });
      expect(restricted).not.toHaveProperty('reconsentRequired');
      await accepting(
        request(sessions.server())
          .get('/api/support/tickets')
          .set('Authorization', `Bearer ${accessToken}`),
      ).expect(200);
      expect(await stored()).toEqual({ reconsentRequired: true });

      await restrict(email, 'ACTIVE', 'none');
      expect(await sessionView(accessToken)).not.toHaveProperty('reconsentRequired');
      expect(await stored()).toEqual({ reconsentRequired: false });
    });
  });
});
