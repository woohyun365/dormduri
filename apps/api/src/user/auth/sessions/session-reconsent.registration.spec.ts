import { Module, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { ReconsentCompletionPortModule } from '#compliance/legal/ports/reconsent-completion-port.module.js';
import { ReconsentCompletionRegistry } from '#compliance/legal/ports/reconsent-completion.port.js';
import { RequiredPortsCheckModule } from '#platform/composition/required-ports-check.module.js';
import { SessionReconsentRegistration } from './session-reconsent.registration.js';

function start(registrations: Type[]) {
  @Module({ imports: [ReconsentCompletionPortModule], providers: registrations })
  class SessionsModule {}

  return Test.createTestingModule({
    imports: [SessionsModule, RequiredPortsCheckModule],
  }).compile();
}

describe('SessionReconsentRegistration', () => {
  it('받은 transaction client로 그 회원의 재동의 표시가 있는 session만 지운다', async () => {
    const app = await start([SessionReconsentRegistration]);
    await app.init();
    const tx = { authSession: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) } };

    await app.get(ReconsentCompletionRegistry).completeReconsent(tx as never, 'user-1');

    expect(tx.authSession.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'user-1', reconsentRequired: true },
      data: { reconsentRequired: false },
    });
    await app.close();
  });

  it('표시를 지우지 못하면 실패를 그대로 돌려줘 동의 기록도 함께 되돌린다', async () => {
    const app = await start([SessionReconsentRegistration]);
    await app.init();
    const failure = new Error('update failed');
    const tx = { authSession: { updateMany: vi.fn().mockRejectedValue(failure) } };

    await expect(
      app.get(ReconsentCompletionRegistry).completeReconsent(tx as never, 'user-1'),
    ).rejects.toBe(failure);
    await app.close();
  });

  it('등록이 빠지면 port 이름을 적고 시작을 멈춘다', async () => {
    const app = await start([]);

    await expect(app.init()).rejects.toThrow('ReconsentCompletionRegistry');
  });
});
