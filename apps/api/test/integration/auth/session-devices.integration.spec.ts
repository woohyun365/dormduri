import { Client } from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { RevokeUserSessionsCommand } from '../../../src/auth/sessions/revoke-user-sessions.command.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp, USER_AGENTS } from './session-http.fixture.js';

interface DeviceEntry {
  id: string;
  clientKind: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

// Device list, ending another device, the all-sessions command and a mobile client, through the HTTP routes.
describe('Session device list and mobile client HTTP boundaries', () => {
  const suite = useIntegrationTestSuite('auth_session_devices');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
  });

  async function devicesOf(accessToken: string): Promise<DeviceEntry[]> {
    const response = await sessions.listSessions(accessToken).expect(200);
    return (response.body as { sessions: DeviceEntry[] }).sessions;
  }

  async function storedSessionText(sessionId: string): Promise<string> {
    const client = new Client({ connectionString: suite.databaseSandbox.databaseUrl });
    await client.connect();
    try {
      const result = await client.query<{ row: string }>(
        `SELECT to_jsonb(s)::text AS "row" FROM "AuthSession" s WHERE s."id" = $1`,
        [sessionId],
      );
      return result.rows[0]!.row;
    } finally {
      await client.end();
    }
  }

  it('keeps the other device signed in when one device logs out', async () => {
    await sessions.createAccount('two-devices@kangwon.ac.kr');
    const laptop = await sessions.signIn('two-devices@kangwon.ac.kr', {
      userAgent: USER_AGENTS.chromeMac,
    });
    const phone = await sessions.signIn('two-devices@kangwon.ac.kr', {
      userAgent: USER_AGENTS.safariIphone,
    });

    await sessions.logout(laptop.accessToken, laptop.renewalToken).expect(200, { success: true });

    expect(await sessions.sessionState(laptop.accessToken)).toBe('SESSION_REVOKED');
    expect((await sessions.renew(laptop.renewalToken).expect(200)).body).toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
    expect(await sessions.sessionState(phone.accessToken)).toBe('authenticated');
    expect((await sessions.renew(phone.renewalToken).expect(200)).body).toMatchObject({
      success: true,
    });
  });

  it("lists the member's active sessions with device names and marks the requesting one", async () => {
    await sessions.createAccount('device-list@kangwon.ac.kr');
    await sessions.createAccount('device-list-other@kangwon.ac.kr');
    const laptop = await sessions.signIn('device-list@kangwon.ac.kr', {
      userAgent: USER_AGENTS.chromeMac,
    });
    const phone = await sessions.signIn('device-list@kangwon.ac.kr', {
      userAgent: USER_AGENTS.safariIphone,
    });
    const ended = await sessions.signIn('device-list@kangwon.ac.kr');
    await sessions.logout(ended.accessToken, ended.renewalToken).expect(200);
    const expired = await sessions.signIn('device-list@kangwon.ac.kr');
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "expiresAt" = now() - interval '1 second' WHERE "id" = $1`,
      [expired.sessionId],
    );
    await sessions.signIn('device-list-other@kangwon.ac.kr');
    // The laptop was used most recently.
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "lastUsedAt" = "lastUsedAt" - interval '1 hour' WHERE "id" = $1`,
      [phone.sessionId],
    );

    const devices = await devicesOf(laptop.accessToken);

    expect(
      devices.map(({ id, clientKind, deviceName, current }) => [
        id,
        clientKind,
        deviceName,
        current,
      ]),
    ).toEqual([
      [laptop.sessionId, 'WEB', 'Chrome · macOS', true],
      [phone.sessionId, 'WEB', 'Safari · iOS', false],
    ]);
    expect(Date.parse(devices[1]!.lastUsedAt)).toBeLessThan(Date.parse(devices[0]!.lastUsedAt));
    expect((await devicesOf(phone.accessToken)).map((device) => device.current)).toEqual([
      false,
      true,
    ]);
  });

  it('ends another device so its next request signs in again, and keeps the current one', async () => {
    await sessions.createAccount('end-device@kangwon.ac.kr');
    const laptop = await sessions.signIn('end-device@kangwon.ac.kr', {
      userAgent: USER_AGENTS.chromeMac,
    });
    const phone = await sessions.signIn('end-device@kangwon.ac.kr', {
      userAgent: USER_AGENTS.safariIphone,
    });

    await sessions
      .revokeSession(laptop.accessToken, phone.sessionId)
      .expect(200, { success: true });

    expect(await sessions.sessionState(phone.accessToken)).toBe('SESSION_REVOKED');
    await sessions.listSessions(phone.accessToken).expect(401);
    expect((await sessions.renew(phone.renewalToken).expect(200)).body).toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
    expect(await sessions.sessionState(laptop.accessToken)).toBe('authenticated');
    expect((await devicesOf(laptop.accessToken)).map((device) => device.id)).toEqual([
      laptop.sessionId,
    ]);
  });

  it("refuses to end another member's session, an ended one or the requesting one", async () => {
    await sessions.createAccount('owner@kangwon.ac.kr');
    await sessions.createAccount('stranger@kangwon.ac.kr');
    const owner = await sessions.signIn('owner@kangwon.ac.kr');
    const ownerEnded = await sessions.signIn('owner@kangwon.ac.kr');
    await sessions.logout(ownerEnded.accessToken, ownerEnded.renewalToken).expect(200);
    const stranger = await sessions.signIn('stranger@kangwon.ac.kr');

    const foreign = await sessions.revokeSession(owner.accessToken, stranger.sessionId).expect(404);
    expect(foreign.body).toMatchObject({ code: 'AUTH_SESSION_NOT_FOUND' });
    expect(await sessions.sessionState(stranger.accessToken)).toBe('authenticated');

    const ended = await sessions.revokeSession(owner.accessToken, ownerEnded.sessionId).expect(404);
    expect(ended.body).toMatchObject({ code: 'AUTH_SESSION_NOT_FOUND' });

    const current = await sessions.revokeSession(owner.accessToken, owner.sessionId).expect(409);
    expect(current.body).toMatchObject({ code: 'AUTH_SESSION_IS_CURRENT' });
    expect(await sessions.sessionState(owner.accessToken)).toBe('authenticated');

    await sessions.revokeSession(owner.accessToken, 'not-a-session-id').expect(400);
    await sessions.revokeSession('v1.missing.token', stranger.sessionId).expect(401);
    expect(await sessions.sessionState(stranger.accessToken)).toBe('authenticated');
  });

  it('keeps the device name, client kind and last use but not the raw user agent or IP', async () => {
    await sessions.createAccount('no-raw-agent@kangwon.ac.kr');
    const signedIn = await sessions.signIn('no-raw-agent@kangwon.ac.kr', {
      userAgent: USER_AGENTS.chromeMac,
    });
    await auth.adminQuery(
      `UPDATE "AuthSession" SET "lastUsedAt" = "lastUsedAt" - interval '1 hour' WHERE "id" = $1`,
      [signedIn.sessionId],
    );
    const before = await suite.prisma.authSession.findUniqueOrThrow({
      where: { id: signedIn.sessionId },
    });

    await sessions.renew(signedIn.renewalToken).expect(200);

    const after = await suite.prisma.authSession.findUniqueOrThrow({
      where: { id: signedIn.sessionId },
    });
    expect(after).toMatchObject({ clientKind: 'WEB', deviceName: 'Chrome · macOS' });
    expect(after.lastUsedAt.getTime()).toBeGreaterThan(before.lastUsedAt.getTime());
    const stored = await storedSessionText(signedIn.sessionId);
    expect(stored).toContain('Chrome · macOS');
    expect(stored).not.toContain('AppleWebKit');
    expect(stored).not.toContain('Mozilla');
    expect(stored).not.toMatch(/127\.0\.0\.1|::1\b/);
  });

  it('ends every session of one member by the user API command and leaves the account as it was', async () => {
    const member = await sessions.createAccount('taken-over@kangwon.ac.kr');
    await sessions.createAccount('bystander@kangwon.ac.kr');
    const laptop = await sessions.signIn('taken-over@kangwon.ac.kr');
    const phone = await sessions.signIn('taken-over@kangwon.ac.kr', { clientKind: 'MOBILE' });
    const bystander = await sessions.signIn('bystander@kangwon.ac.kr');

    const result = await suite.app.get(RevokeUserSessionsCommand).execute(member.id);

    expect(result).toEqual({ revokedCount: 2 });
    expect(await sessions.sessionState(laptop.accessToken)).toBe('SESSION_REVOKED');
    expect(await sessions.sessionState(phone.accessToken)).toBe('SESSION_REVOKED');
    expect((await sessions.renew(phone.renewalToken).expect(200)).body).toMatchObject({
      success: false,
    });
    expect(await sessions.sessionState(bystander.accessToken)).toBe('authenticated');
    const account = await suite.prisma.user.findUniqueOrThrow({ where: { id: member.id } });
    expect(account).toEqual(member);
    expect(
      await suite.prisma.authSecurityEvent.count({
        where: { type: 'SESSION_REVOKE_ALL', targetUserId: member.id },
      }),
    ).toBe(1);
    // The account still signs in: only its sessions ended.
    await sessions.signIn('taken-over@kangwon.ac.kr');
  });

  it('runs login, renewal, the device list and logout for a mobile client with tokens and no cookies', async () => {
    await sessions.createAccount('mobile@kangwon.ac.kr');
    const responses = [];

    const login = await sessions
      .login('mobile@kangwon.ac.kr', {
        userAgent: USER_AGENTS.app,
        clientKind: 'MOBILE',
        rememberMe: true,
      })
      .expect(200);
    responses.push(login);
    const signedIn = login.body as { success: boolean; accessToken: string; renewalToken: string };
    expect(signedIn).toMatchObject({ success: true, rememberMe: true });
    const sessionId = signedIn.accessToken.split('.')[1];

    const listed = await sessions.listSessions(signedIn.accessToken).expect(200);
    responses.push(listed);
    expect((listed.body as { sessions: DeviceEntry[] }).sessions).toMatchObject([
      { id: sessionId, clientKind: 'MOBILE', deviceName: 'iOS', current: true },
    ]);

    const renewed = await sessions.renew(signedIn.renewalToken).expect(200);
    responses.push(renewed);
    const next = renewed.body as { success: boolean; accessToken: string; renewalToken: string };
    expect(next).toMatchObject({ success: true, rememberMe: true });
    expect(await sessions.sessionState(signedIn.accessToken)).not.toBe('authenticated');
    expect(await sessions.sessionState(next.accessToken)).toBe('authenticated');
    const relisted = await sessions.listSessions(next.accessToken).expect(200);
    responses.push(relisted);
    expect((relisted.body as { sessions: DeviceEntry[] }).sessions).toMatchObject([
      { id: sessionId, clientKind: 'MOBILE', current: true },
    ]);

    const loggedOut = await sessions.logout(next.accessToken, next.renewalToken).expect(200);
    responses.push(loggedOut);
    expect(await sessions.sessionState(next.accessToken)).toBe('SESSION_REVOKED');
    expect((await sessions.renew(next.renewalToken).expect(200)).body).toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
    for (const response of responses) {
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    // Without the header the same login is a web session.
    const web = await sessions.signIn('mobile@kangwon.ac.kr', { userAgent: USER_AGENTS.app });
    expect((await devicesOf(web.accessToken))[0]).toMatchObject({
      clientKind: 'WEB',
      current: true,
    });
  });
});
