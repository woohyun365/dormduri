import { describe, expect, it, vi } from 'vitest';
import { AccountDeletionService } from './account-deletion.service.js';

describe('AccountDeletionService.readWithdrawalRun', () => {
  function setup(waiting: { id: string } | null, account: { deletedAt: Date | null } | null) {
    const calls: string[] = [];
    const prisma = {
      userAccount: {
        findUnique: vi.fn(() => {
          calls.push('account');
          return Promise.resolve(account);
        }),
      },
    };
    const retentionWorkerPrisma = {
      safetyRetentionRequest: {
        findFirst: vi.fn(() => {
          calls.push('waiting run');
          return Promise.resolve(waiting);
        }),
      },
    };
    const service = Reflect.construct(AccountDeletionService, [
      prisma,
      retentionWorkerPrisma,
    ]) as AccountDeletionService;
    return { calls, service };
  }

  it('기다리는 실행을 계정보다 먼저 읽어 그사이 끝난 실행도 놓치지 않는다', async () => {
    const { calls, service } = setup(null, { deletedAt: null });

    await expect(service.readWithdrawalRun('user-1')).resolves.toBe('NONE');
    expect(calls).toEqual(['waiting run', 'account']);
  });

  it.each([
    ['기다리는 실행이 있으면', { id: 'run-1' }, { deletedAt: null }, 'WAITING'],
    ['탈퇴한 계정이면', null, { deletedAt: new Date(0) }, 'DONE'],
    ['계정 행이 없으면', null, null, 'DONE'],
  ] as const)('%s 이미 실행한 것으로 본다', async (_name, waiting, account, run) => {
    await expect(setup(waiting, account).service.readWithdrawalRun('user-1')).resolves.toBe(run);
  });
});
