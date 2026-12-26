import { describe, expect, it } from 'vitest';
import { findMemberContext } from '#user/members/context/member-context.reader.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

/**
 * Account state values (D-ADB10, catalog VL-25 node A part): the account row stores active, suspended with its end
 * time and banned, and the account context read port returns them as stored. The sign-in answer for a suspended or
 * banned account belongs to the session work after this.
 */
describe('account state integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('account_state');

  it('새 계정은 정상 상태이고 정지 상태와 끝 시각, 영구정지를 저장한 그대로 읽는다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-state',
      email: 'state@kangwon.ac.kr',
      nickname: '상태유저',
    });
    await expect(findMemberContext(fixture.prisma, 'user-state')).resolves.toMatchObject({
      status: 'ACTIVE',
      suspendedUntil: null,
      kind: 'MEMBER',
    });

    const suspendedUntil = new Date('2027-01-01T00:00:00.000Z');
    await fixture.prisma.userAccount.update({
      where: { id: 'user-state' },
      data: { status: 'SUSPENDED', suspendedUntil },
    });
    await expect(findMemberContext(fixture.prisma, 'user-state')).resolves.toMatchObject({
      status: 'SUSPENDED',
      suspendedUntil,
    });

    await fixture.prisma.userAccount.update({
      where: { id: 'user-state' },
      data: { status: 'BANNED', suspendedUntil: null },
    });
    await expect(findMemberContext(fixture.prisma, 'user-state')).resolves.toMatchObject({
      status: 'BANNED',
      suspendedUntil: null,
    });
  });
});
