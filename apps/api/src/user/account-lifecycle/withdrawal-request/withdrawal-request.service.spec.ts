import { describe, expect, it, vi } from 'vitest';
import { WithdrawalRequestService } from './withdrawal-request.service.js';

const open = [{ id: 'ticket-1', status: 'OPEN', statusChangedAt: new Date(0) }];

function setup() {
  const calls: string[] = [];
  const step = <T>(name: string, value: T) =>
    vi.fn(() => {
      calls.push(name);
      return Promise.resolve(value);
    });
  const requests = {
    send: step('send', 'ticket-1'),
    readOpen: step('read requests', open),
    close: step('close', false),
  };
  const service = new WithdrawalRequestService(
    {
      userPasswordCredential: { findUniqueOrThrow: step('read hash', { passwordHash: 'hash' }) },
    } as never,
    { readWithdrawalRun: step('read run', 'NONE') } as never,
    { assertAllowed: step('admission', undefined) } as never,
    { verifyAccountPassword: step('verify', true) },
    requests as never,
  );
  return { calls, requests, service };
}

describe('WithdrawalRequestService', () => {
  it('확인 횟수를 센 다음에 비밀번호를 보고, 맞을 때만 요청을 보낸다', async () => {
    const { calls, service } = setup();

    await expect(
      service.request({ id: 'user-1', restriction: { status: 'BANNED' } } as never, 'password'),
    ).resolves.toEqual({ ticketId: 'ticket-1' });
    expect(calls).toEqual(['admission', 'read hash', 'verify', 'send']);
  });

  it('요청을 실행 여부보다 먼저 읽고, 요청이 계속 바뀌면 세 번 만에 멈춘다', async () => {
    const { calls, service } = setup();

    await expect(service.cancel('user-1')).rejects.toMatchObject({
      status: 409,
      response: { code: 'ACCOUNT_WITHDRAWAL_REQUEST_CHANGED' },
    });
    const round = ['read requests', 'read run', 'close'];
    expect(calls).toEqual([...round, ...round, ...round]);
  });
});
