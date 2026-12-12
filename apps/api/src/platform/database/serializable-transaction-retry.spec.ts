import { describe, expect, it, vi } from 'vitest';
import { normalizeApiError } from '../http/api-error.js';
import {
  SerializableTransactionRetryExhaustedError,
  serializableRetryDelayMs,
} from './serializable-transaction-retry.js';

describe('serializableRetryDelayMs', () => {
  it.each([
    { failedAttempts: 1, shortest: 25, longest: 50 },
    { failedAttempts: 2, shortest: 50, longest: 100 },
    { failedAttempts: 3, shortest: 100, longest: 200 },
  ])(
    '$failedAttempts번째 충돌 뒤에는 $shortest~$longest ms 안에서 무작위로 기다린다',
    ({ failedAttempts, shortest, longest }) => {
      const random = vi.spyOn(Math, 'random');

      random.mockReturnValue(0);
      expect(serializableRetryDelayMs(failedAttempts)).toBe(shortest);
      random.mockReturnValue(0.5);
      expect(serializableRetryDelayMs(failedAttempts)).toBe((shortest + longest) / 2);
      random.mockReturnValue(1);
      expect(serializableRetryDelayMs(failedAttempts)).toBe(longest);
    },
  );
});

describe('SerializableTransactionRetryExhaustedError', () => {
  it('503과 전용 code·재시도 시간을 주고 응답에는 DB 오류 내용을 넣지 않는다', () => {
    const conflict = new Error('could not serialize access due to concurrent update');
    const error = new SerializableTransactionRetryExhaustedError(conflict);

    expect(error.cause).toBe(conflict);
    expect(normalizeApiError(error)).toMatchObject({
      statusCode: 503,
      code: 'TRANSACTION_RETRY_EXHAUSTED',
      error: '요청이 겹쳐 처리하지 못했습니다. 잠시 후 다시 시도해주세요.',
      extras: { retryAfterSeconds: 1 },
    });
    expect(JSON.stringify(error.getResponse())).not.toContain('serialize access');
  });

  it('background 작업이 저장하는 message는 바뀌지 않는 영문이다', () => {
    expect(new SerializableTransactionRetryExhaustedError(new Error('conflict')).message).toBe(
      'Serializable Transaction Retry Exhausted Error',
    );
  });
});
