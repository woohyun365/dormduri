import { afterEach, describe, expect, it } from 'vitest';
import { readTraceId, setTraceIdReader } from './request-trace.js';

describe('readTraceId', () => {
  afterEach(() => setTraceIdReader(undefined));

  it('Sentry가 꺼져 있으면 값이 없다', () => {
    expect(readTraceId()).toBeUndefined();
  });

  it('32자리 16진수만 받는다', () => {
    setTraceIdReader(() => 'a'.repeat(32));
    expect(readTraceId()).toBe('a'.repeat(32));
    for (const other of ['member@example.com', 'A'.repeat(32), 'a'.repeat(33), '', undefined]) {
      setTraceIdReader(() => other);
      expect(readTraceId()).toBeUndefined();
    }
  });

  it('SDK가 실패해도 오류를 내지 않는다', () => {
    setTraceIdReader(() => {
      throw new Error('SDK failure');
    });
    expect(readTraceId()).toBeUndefined();
  });
});
