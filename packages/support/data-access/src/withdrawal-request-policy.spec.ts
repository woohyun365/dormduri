import { describe, expect, it } from 'vitest';
import { judgeWithdrawalRequest } from './withdrawal-request-policy.js';

const open = { asked: true, movedSinceRead: false, run: 'NONE' } as const;

describe('judgeWithdrawalRequest', () => {
  it.each([
    ['열린 요청을 읽은 그대로', open, 'ALLOWED'],
    ['읽은 뒤 글이나 처리가 더 있음', { ...open, movedSinceRead: true }, 'MOVED'],
    ['열린 요청이 없음', { ...open, asked: false }, 'NOT_ASKED'],
    ['실행을 기다림', { ...open, run: 'WAITING' }, 'ALREADY_RUN'],
    ['이미 탈퇴함', { ...open, run: 'DONE' }, 'ALREADY_RUN'],
    [
      '실행이 요청의 시각도 옮김',
      { asked: true, movedSinceRead: true, run: 'WAITING' },
      'ALREADY_RUN',
    ],
    [
      '이메일로 실행해 열린 요청이 없음',
      { asked: false, movedSinceRead: false, run: 'WAITING' },
      'ALREADY_RUN',
    ],
  ] as const)('%s', (_, facts, verdict) => {
    expect(judgeWithdrawalRequest(facts)).toBe(verdict);
  });
});
