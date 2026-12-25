import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { SESSION_ADDRESS_LIMIT_MULTIPLIER } from '#user/auth/login-attempts/network-throttle/login-throttle.policy.js';
import { createAuthHttpBoundary, retryAfterHeader } from './auth-http-boundary.fixture.js';
import { createSessionHttp } from './session-http.fixture.js';

const ROUTE_LIMIT = 5;

// The request limit of a signed-in member (authentication AU-R165) through the HTTP routes. Every request of this
// spec comes from one address, as members on one campus network do.
describe('Member request limit HTTP boundary', () => {
  let previousLimit: string | undefined;

  beforeAll(() => {
    previousLimit = process.env.AUTH_THROTTLE_LIMIT;
    process.env.AUTH_THROTTLE_LIMIT = String(ROUTE_LIMIT);
  });
  afterAll(() => {
    if (previousLimit === undefined) {
      delete process.env.AUTH_THROTTLE_LIMIT;
    } else {
      process.env.AUTH_THROTTLE_LIMIT = previousLimit;
    }
  });

  const suite = useIntegrationTestSuite('auth_member_request_limit');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function signInMembers(count: number) {
    const members: { email: string; accessToken: string; renewalToken: string }[] = [];
    for (let index = 0; index < count; index += 1) {
      const email = `member-limit-${index}@kangwon.ac.kr`;
      await sessions.createAccount(email);
      const { accessToken, renewalToken } = await sessions.signIn(email);
      members.push({ email, accessToken, renewalToken });
      auth.resetThrottles();
    }
    return members;
  }

  async function statusesOf(count: number, send: (index: number) => request.Test) {
    const statuses: number[] = [];
    for (let index = 0; index < count; index += 1) {
      statuses.push((await send(index)).status);
    }
    return statuses;
  }

  const times = (count: number, status: number) => Array.from({ length: count }, () => status);

  /** The format of a session token without a session behind it. */
  const unknownSession = () => `v1.${randomUUID()}.${randomBytes(32).toString('base64url')}`;

  it('serves every member on one address up to their own limit', async () => {
    const members = await signInMembers(4);

    for (const member of members) {
      expect(
        await statusesOf(ROUTE_LIMIT, () => sessions.listSessions(member.accessToken)),
      ).toEqual(times(ROUTE_LIMIT, 200));
    }
  });

  it('refuses only the account over the limit, on all its devices and only on that route', async () => {
    const [busy, other] = await signInMembers(2);
    const secondDevice = await sessions.signIn(busy!.email);
    await statusesOf(ROUTE_LIMIT, () => sessions.listSessions(busy!.accessToken));

    const refused = await sessions.listSessions(busy!.accessToken).expect(429);

    expect(retryAfterHeader(refused)).toBeGreaterThan(0);
    expect(refused.body).toMatchObject({ retryAfterSeconds: retryAfterHeader(refused) });
    await sessions.listSessions(secondDevice.accessToken).expect(429);
    await sessions.currentSession(busy!.accessToken).expect(200);
    await sessions.listSessions(other!.accessToken).expect(200);
  });

  it('keeps the address limit of a request without a session', async () => {
    const [member] = await signInMembers(1);
    const anonymous = () => request(auth.server()).get('/auth/sessions');
    const malformed = () => sessions.listSessions('not-a-session');

    expect(await statusesOf(ROUTE_LIMIT + 1, anonymous)).toEqual([...times(ROUTE_LIMIT, 401), 429]);
    await malformed().expect(429);
    await sessions.listSessions(member!.accessToken).expect(200);
  });

  it('keeps the address limit of sign-in attempts, with a session or without one', async () => {
    const [member] = await signInMembers(1);
    const attempt = (index: number) => {
      const call = request(auth.server()).post('/auth/login');
      return (
        index % 2 === 0 ? call : call.set('Authorization', `Bearer ${member!.accessToken}`)
      ).send({
        email: 'member-limit-nobody@kangwon.ac.kr',
        password: 'Wrong2468',
        rememberMe: false,
      });
    };

    const statuses = await statusesOf(ROUTE_LIMIT + 1, attempt);

    expect(statuses.slice(0, ROUTE_LIMIT)).not.toContain(429);
    expect(statuses.at(-1)).toBe(429);
  });

  it('lets more members than the route limit come back from one address after their sessions expired', async () => {
    const members = await signInMembers(ROUTE_LIMIT + 1);
    await suite.prisma.authSession.updateMany({ data: { sessionTokenExpiresAt: new Date(0) } });

    for (const member of members) {
      const expired = await sessions.currentSession(member.accessToken).expect(200);
      expect(expired.body).toMatchObject({ authenticated: false });
      const renewed = await sessions.renew(member.renewalToken).expect(200);
      expect(renewed.body).toMatchObject({ success: true });
    }
  });

  it('keeps the address limit of the session check without a session', async () => {
    const check = () => request(auth.server()).get('/auth/session');

    expect(await statusesOf(ROUTE_LIMIT + 1, check)).toEqual([...times(ROUTE_LIMIT, 200), 429]);
  });

  it('stops requests with unknown sessions by address before they reach the database', async () => {
    const addressLimit = ROUTE_LIMIT * SESSION_ADDRESS_LIMIT_MULTIPLIER;
    const send = (index: number) =>
      index % 2 === 0
        ? sessions.listSessions(unknownSession())
        : request(auth.server())
            .get('/auth/recovery-email')
            .set('Authorization', `Bearer ${unknownSession()}`);

    expect(await statusesOf(addressLimit, send)).toEqual(times(addressLimit, 401));
    const rejections = await suite.prisma.authSecurityEvent.count();

    const refused = await send(0).expect(429);
    await send(1).expect(429);

    expect(retryAfterHeader(refused)).toBeGreaterThan(0);
    expect(refused.headers).not.toHaveProperty('x-ratelimit-limit-session-address');
    expect(await suite.prisma.authSecurityEvent.count()).toBe(rejections);
  });
});
