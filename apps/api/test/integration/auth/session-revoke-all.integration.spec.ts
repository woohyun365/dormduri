import { beforeEach, describe, expect, it } from 'vitest';
import { RevokeUserSessionsCommand } from '../../../src/auth/sessions/revoke-user-sessions.command.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { createAuthHttpBoundary } from './auth-http-boundary.fixture.js';
import { createSessionHttp } from './session-http.fixture.js';

// The user API command that ends every session of one member (back office user operations call it).
describe('All-sessions revoke command', () => {
  const suite = useIntegrationTestSuite('auth_session_revoke_all');
  const auth = createAuthHttpBoundary(suite);
  const sessions = createSessionHttp(suite);

  beforeEach(() => {
    auth.resetThrottles();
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
    const account = await suite.prisma.userAccount.findUniqueOrThrow({
      where: { id: member.id },
      include: { passwordCredential: true },
    });
    expect(account).toEqual(member);
    expect(
      await suite.prisma.authSecurityEvent.count({
        where: { type: 'SESSION_REVOKE_ALL', targetUserId: member.id },
      }),
    ).toBe(1);
    // The account still signs in: only its sessions ended.
    await sessions.signIn('taken-over@kangwon.ac.kr');
  });
});
