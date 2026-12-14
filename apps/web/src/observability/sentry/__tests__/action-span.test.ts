import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withActionSpan } from '../action-span';
import {
  ACTION_SPAN_NAMES,
  ACTION_SPAN_OP,
  SENTRY_IGNORED_SPANS,
  scrubSentrySpan,
  type StreamedSpan,
} from '../span-privacy';

const sentry = vi.hoisted(() => ({
  getClient: vi.fn(),
  startInactiveSpan: vi.fn(),
  withActiveSpan: vi.fn(),
}));
vi.mock('@sentry/nextjs', () => sentry);

const SDK_FAILURE = new Error('synthetic SDK failure');
const PRIVATE_VALUE = 'member@example.com';

function fail(): never {
  throw SDK_FAILURE;
}

function workingSpan() {
  return { setAttribute: vi.fn(), setStatus: vi.fn(), end: vi.fn() };
}

/** Each entry breaks one SDK call that the helper makes. */
const SDK_FAULTS: Record<string, () => void> = {
  'client 조회': () => sentry.getClient.mockImplementation(fail),
  'span 만들기': () => sentry.startInactiveSpan.mockImplementation(fail),
  '동작 실행 전 span 활성화': () => sentry.withActiveSpan.mockImplementation(fail),
  '동작 실행 뒤 span 활성화': () =>
    sentry.withActiveSpan.mockImplementation((_span: unknown, run: () => void) => {
      run();
      fail();
    }),
  'attribute 쓰기': () =>
    sentry.startInactiveSpan.mockReturnValue({ ...workingSpan(), setAttribute: fail }),
  'span 끝내기': () => sentry.startInactiveSpan.mockReturnValue({ ...workingSpan(), end: fail }),
};

function streamed(input: Partial<StreamedSpan>): StreamedSpan {
  return {
    trace_id: 'b'.repeat(32),
    span_id: 'a'.repeat(16),
    start_timestamp: 1,
    end_timestamp: 2,
    name: 'raw name',
    is_segment: true,
    status: 'ok',
    attributes: {},
    ...input,
  };
}

function isIgnored(op: string): boolean {
  return SENTRY_IGNORED_SPANS.some(
    (rule) => 'op' in rule && rule.op instanceof RegExp && rule.op.test(op),
  );
}

describe('FE 동작 span helper', () => {
  beforeEach(() => {
    sentry.getClient.mockReturnValue({});
    sentry.startInactiveSpan.mockImplementation(workingSpan);
    sentry.withActiveSpan.mockImplementation((_span: unknown, run: () => void) => run());
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('동작 span은 허용한 이름과 새 op로 열리고 그 안에서 동작을 한 번 실행한다', async () => {
    const action = vi.fn(async () => ({ success: true }));

    await expect(withActionSpan('auth.login.submit', action, () => 'success')).resolves.toEqual({
      success: true,
    });

    expect(action).toHaveBeenCalledTimes(1);
    expect(sentry.startInactiveSpan).toHaveBeenCalledWith({
      name: 'auth.login.submit',
      op: ACTION_SPAN_OP,
    });
    expect(sentry.withActiveSpan).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['서비스가 받음', { success: true }, 'success'],
    ['서비스가 거절함', { success: false }, 'rejected'],
  ] as const)(
    '%s: 결과 종류만 attribute로 남기고 span을 끝낸다',
    async (_label, answer, outcome) => {
      const span = workingSpan();
      sentry.startInactiveSpan.mockReturnValue(span);

      await withActionSpan(
        'auth.signup.submit',
        async () => answer,
        (reply) => (reply.success ? 'success' : 'rejected'),
      );

      expect(span.setAttribute.mock.calls).toEqual([['dormduri.outcome', outcome]]);
      expect(span.setStatus).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledTimes(1);
    },
  );

  it('답이 오지 않으면 failed와 오류 상태로 끝내고 원래 오류를 호출자에게 돌려준다', async () => {
    const span = workingSpan();
    sentry.startInactiveSpan.mockReturnValue(span);
    const networkError = new TypeError('Failed to fetch');

    await expect(
      withActionSpan(
        'auth.password_change.submit',
        () => Promise.reject(networkError),
        () => 'success',
      ),
    ).rejects.toBe(networkError);

    expect(span.setAttribute.mock.calls).toEqual([['dormduri.outcome', 'failed']]);
    expect(span.setStatus).toHaveBeenCalledWith({ code: 2 });
    expect(span.end).toHaveBeenCalledTimes(1);
  });

  it('동작이 바로 throw해도 span을 끝내고 같은 오류를 던진다', () => {
    const span = workingSpan();
    sentry.startInactiveSpan.mockReturnValue(span);

    expect(() =>
      withActionSpan(
        'auth.login.submit',
        () => fail(),
        () => 'success',
      ),
    ).toThrow(SDK_FAILURE);
    expect(span.end).toHaveBeenCalledTimes(1);
  });

  it('결과를 읽다 실패해도 답은 호출자에게 가고 span은 failed로 끝난다', async () => {
    const span = workingSpan();
    sentry.startInactiveSpan.mockReturnValue(span);

    await expect(withActionSpan('auth.login.submit', async () => 'answer', fail)).resolves.toBe(
      'answer',
    );
    expect(span.setAttribute.mock.calls).toEqual([['dormduri.outcome', 'failed']]);
    expect(span.end).toHaveBeenCalledTimes(1);
  });

  it('Sentry가 꺼져 있으면 span 없이 동작만 실행한다', async () => {
    sentry.getClient.mockReturnValue(undefined);
    const action = vi.fn(async () => 'answer');

    await expect(withActionSpan('auth.login.submit', action, () => 'success')).resolves.toBe(
      'answer',
    );
    expect(action).toHaveBeenCalledTimes(1);
    expect(sentry.startInactiveSpan).not.toHaveBeenCalled();
  });

  it.each(Object.entries(SDK_FAULTS))(
    'SDK의 %s가 실패해도 동작은 한 번 실행되고 답은 그대로다',
    async (_fault, breakSdk) => {
      breakSdk();
      const action = vi.fn(async () => ({ success: true }));

      await expect(withActionSpan('auth.login.submit', action, () => 'success')).resolves.toEqual({
        success: true,
      });
      expect(action).toHaveBeenCalledTimes(1);
    },
  );
});

describe('FE 동작 span 허용 목록', () => {
  it('동작 span op는 버리는 span 목록 밖이고 지금 op와 겹치지 않는다', () => {
    expect(isIgnored(ACTION_SPAN_OP)).toBe(false);
    expect(isIgnored('ui.action.click')).toBe(true);
    expect(ACTION_SPAN_OP).not.toMatch(/^ui\.interaction\./u);
  });

  it.each(ACTION_SPAN_NAMES)('%s는 이름·결과 종류·시간만 남는다', (name) => {
    const scrubbed = scrubSentrySpan(
      streamed({
        name,
        attributes: {
          'sentry.op': ACTION_SPAN_OP,
          'sentry.segment.name': name,
          'dormduri.outcome': 'rejected',
          'user.email': PRIVATE_VALUE,
          'url.path': `/signup?email=${PRIVATE_VALUE}`,
        },
      }),
    );

    expect(scrubbed.name).toBe(name);
    expect(scrubbed.attributes).toEqual({
      'sentry.op': ACTION_SPAN_OP,
      'sentry.segment.name': name,
      'dormduri.outcome': 'rejected',
    });
    expect({ start: scrubbed.start_timestamp, end: scrubbed.end_timestamp }).toEqual({
      start: 1,
      end: 2,
    });
  });

  it('목록 밖 동작 이름은 other로 바뀐다', () => {
    const scrubbed = scrubSentrySpan(
      streamed({
        name: `auth.login.submit ${PRIVATE_VALUE}`,
        attributes: {
          'sentry.op': ACTION_SPAN_OP,
          'sentry.segment.name': `auth.login.submit ${PRIVATE_VALUE}`,
        },
      }),
    );

    expect(scrubbed.name).toBe('other');
    expect(JSON.stringify(scrubbed)).not.toContain(PRIVATE_VALUE);
  });
});
