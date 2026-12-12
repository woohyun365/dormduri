import { describe, expect, it } from 'vitest';
import { sampleTrace } from './sentry-options.js';
import { scrubSentryErrorEvent, scrubSentrySpan } from './sentry-scrubbing.js';

type Span = Parameters<typeof scrubSentrySpan>[0];

describe('Sentry trace 표본', () => {
  const rate = (op: string, path?: string) =>
    sampleTrace({
      name: 'GET',
      attributes: { 'sentry.op': op, 'url.path': path },
      // A sampled incoming trace decides for a request, so only a fixed 0 keeps a span out.
      inheritOrSampleWith: (fallback) => fallback,
    });

  it('API 요청은 열에 하나를 고른다', () => {
    expect(rate('http.server', '/auth/login')).toBe(0.1);
    expect(rate('http.server', '/healthy')).toBe(0.1);
  });

  it.each(['/health/ready', '/health', '/internal/metrics', '/socket.io/'])(
    '운영 확인·scrape·채팅 polling 경로 %s는 고르지 않는다',
    (path) => {
      expect(rate('http.server', path)).toBe(0);
    },
  );

  it('요청 밖에서 시작한 DB·Nest·외부 호출 span은 고르지 않는다', () => {
    expect(rate('db')).toBe(0);
    expect(rate('function')).toBe(0);
    expect(rate('http.client', '/mail')).toBe(0);
  });
});

describe('Sentry 가림', () => {
  it('가림이 안에서 실패해도 원래 span 대신 id와 시각만 든 span을 돌려준다', () => {
    const identity = {
      trace_id: 'a'.repeat(32),
      span_id: 'b'.repeat(16),
      parent_span_id: undefined,
      start_timestamp: 1,
      end_timestamp: 2,
      is_segment: true,
    };
    const span = {
      ...identity,
      name: 'GET /members/member-42',
      status: 'ok',
      get attributes(): never {
        throw new Error('unreadable');
      },
    } as unknown as Span;

    expect(scrubSentrySpan(span)).toEqual({
      ...identity,
      name: 'other',
      status: 'ok',
      attributes: {},
    });
  });

  it('모르는 종류의 span은 이름과 값을 버린다', () => {
    const span = {
      name: 'SELECT secret',
      attributes: { 'sentry.origin': 'manual', 'db.query.text': 'SELECT secret' },
    } as unknown as Span;

    expect(scrubSentrySpan(span)).toMatchObject({
      name: 'other',
      attributes: { 'sentry.origin': 'manual' },
    });
    expect(JSON.stringify(scrubSentrySpan(span))).not.toContain('secret');
  });

  it('예외 filter를 거치지 않은 오류는 SDK가 적은 raw 경로를 싣지 않는다', () => {
    const event = scrubSentryErrorEvent(
      { type: undefined, transaction: 'GET /members/member-42' },
      { originalException: new Error('synthetic') },
    );

    expect(event.transaction).toBeUndefined();
  });
});
