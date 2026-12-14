import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { authSessionRevokeOthersResponseSchema } from '@repo/account-contract';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp, USER_AGENTS } from './session-http.fixture.js';

// Ending every other device at once (catalog VL-33 API, authentication AU-R155) through the HTTP route.
describe('Revoke other devices HTTP boundary', () => {
  const suite = useIntegrationTestSuite('auth_revoke_other_devices');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  function revokeOthers(accessToken: string) {
    return request(sessions.server())
      .post('/auth/sessions/revoke-others')
      .set('Authorization', `Bearer ${accessToken}`);
  }

  async function deviceIdsOf(accessToken: string): Promise<string[]> {
    const response = await sessions.listSessions(accessToken).expect(200);
    return (response.body as { sessions: Array<{ id: string }> }).sessions.map(({ id }) => id);
  }

  /** The security events this route left for the member (logout leaves `SESSION_REVOKED` too, with another reason). */
  async function otherDevicesEvents(userId: string) {
    const events = await suite.prisma.authSecurityEvent.findMany({
      where: { targetUserId: userId, type: 'SESSION_REVOKED' },
      select: { type: true, severity: true, actorUserId: true, sessionId: true, metadata: true },
      orderBy: { createdAt: 'asc' },
    });
    return events.filter(
      (event) => (event.metadata as { reason?: string } | null)?.reason === 'other_devices',
    );
  }

  async function expectSignedOut(signedIn: { accessToken: string; renewalToken: string }) {
    expect(await sessions.sessionState(signedIn.accessToken)).toBe('SESSION_REVOKED');
    await sessions.listSessions(signedIn.accessToken).expect(401);
    expect((await sessions.renew(signedIn.renewalToken).expect(200)).body).toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
  }

  it('ends the other two devices so they sign in again, and keeps the requesting one', async () => {
    const email = 'revoke-others@kangwon.ac.kr';
    const account = await sessions.createAccount(email);
    const laptop = await sessions.signIn(email, { userAgent: USER_AGENTS.chromeMac });
    const phone = await sessions.signIn(email, { userAgent: USER_AGENTS.safariIphone });
    const tablet = await sessions.signIn(email);

    const response = await revokeOthers(laptop.accessToken).expect(200);

    expect(authSessionRevokeOthersResponseSchema.parse(response.body)).toEqual({
      success: true,
      revokedCount: 2,
    });
    await expectSignedOut(phone);
    await expectSignedOut(tablet);
    expect(await sessions.sessionState(laptop.accessToken)).toBe('authenticated');
    expect(await deviceIdsOf(laptop.accessToken)).toEqual([laptop.sessionId]);
    expect(await otherDevicesEvents(account.id)).toEqual([
      {
        type: 'SESSION_REVOKED',
        severity: 'INFO',
        actorUserId: account.id,
        sessionId: null,
        metadata: { reason: 'other_devices', revokedCount: 2 },
      },
    ]);
  });

  it("leaves another member's sessions and the member's ended or expired sessions as they were", async () => {
    await sessions.createAccount('revoke-others-owner@kangwon.ac.kr');
    await sessions.createAccount('revoke-others-stranger@kangwon.ac.kr');
    const owner = await sessions.signIn('revoke-others-owner@kangwon.ac.kr');
    const ownerOther = await sessions.signIn('revoke-others-owner@kangwon.ac.kr');
    const ownerEnded = await sessions.signIn('revoke-others-owner@kangwon.ac.kr');
    await sessions.logout(ownerEnded.accessToken, ownerEnded.renewalToken).expect(200);
    const ownerExpired = await sessions.signIn('revoke-others-owner@kangwon.ac.kr');
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "expiresAt" = now() - interval '1 second' WHERE "id" = $1`,
      [ownerExpired.sessionId],
    );
    const stranger = await sessions.signIn('revoke-others-stranger@kangwon.ac.kr');
    const revokedAtOf = async (id: string) =>
      (
        await suite.prisma.authSession.findUniqueOrThrow({
          where: { id },
          select: { revokedAt: true },
        })
      ).revokedAt;
    const endedAt = await revokedAtOf(ownerEnded.sessionId);

    const response = await revokeOthers(owner.accessToken).expect(200);

    expect(response.body).toEqual({ success: true, revokedCount: 1 });
    await expectSignedOut(ownerOther);
    expect(await sessions.sessionState(stranger.accessToken)).toBe('authenticated');
    expect(await revokedAtOf(ownerEnded.sessionId)).toEqual(endedAt);
    expect(await revokedAtOf(ownerExpired.sessionId)).toBeNull();
    expect(await sessions.sessionState(owner.accessToken)).toBe('authenticated');
  });

  it('succeeds with zero when no other device is signed in, and still records the request', async () => {
    const email = 'revoke-others-alone@kangwon.ac.kr';
    const account = await sessions.createAccount(email);
    const only = await sessions.signIn(email);

    const response = await revokeOthers(only.accessToken).expect(200);

    expect(response.body).toEqual({ success: true, revokedCount: 0 });
    expect(await sessions.sessionState(only.accessToken)).toBe('authenticated');
    expect(await otherDevicesEvents(account.id)).toEqual([
      expect.objectContaining({ metadata: { reason: 'other_devices', revokedCount: 0 } }),
    ]);
  });

  it('ends the other devices for a mobile client with tokens and no cookies', async () => {
    const email = 'revoke-others-mobile@kangwon.ac.kr';
    await sessions.createAccount(email);
    const mobile = await sessions.signIn(email, {
      userAgent: USER_AGENTS.app,
      clientKind: 'MOBILE',
    });
    const web = await sessions.signIn(email, { userAgent: USER_AGENTS.chromeMac });

    const response = await revokeOthers(mobile.accessToken).expect(200);

    expect(response.body).toEqual({ success: true, revokedCount: 1 });
    expect(response.headers['set-cookie']).toBeUndefined();
    await expectSignedOut(web);
    expect(await sessions.sessionState(mobile.accessToken)).toBe('authenticated');
  });

  it('refuses a request without a session that is still signed in', async () => {
    const email = 'revoke-others-ended@kangwon.ac.kr';
    await sessions.createAccount(email);
    const ended = await sessions.signIn(email);
    const other = await sessions.signIn(email);
    await sessions.logout(ended.accessToken, ended.renewalToken).expect(200);

    await revokeOthers(ended.accessToken).expect(401);
    await revokeOthers('v1.missing.token').expect(401);
    await request(sessions.server()).post('/auth/sessions/revoke-others').expect(401);
    expect(await sessions.sessionState(other.accessToken)).toBe('authenticated');
  });
});
