import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as postLogin } from '@/app/api/auth/login/route';
import { withBffSpan } from '../bff-span';

const sentry = vi.hoisted(() => ({
  getClient: vi.fn(),
  startInactiveSpan: vi.fn(),
  withActiveSpan: vi.fn(),
}));
vi.mock('@sentry/nextjs', () => sentry);

const SDK_FAILURE = new Error('synthetic SDK failure');
const STEP = { name: 'bff.upstream', operation: 'auth.login' } as const;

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
  '단계 실행 전 span 활성화': () => sentry.withActiveSpan.mockImplementation(fail),
  '단계 실행 뒤 span 활성화': () =>
    sentry.withActiveSpan.mockImplementation((_span: unknown, run: () => void) => {
      run();
      fail();
    }),
  'attribute 쓰기': () =>
    sentry.startInactiveSpan.mockReturnValue({ ...workingSpan(), setAttribute: fail }),
  'span 끝내기': () => sentry.startInactiveSpan.mockReturnValue({ ...workingSpan(), end: fail }),
};

async function login() {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({
      success: true,
      accessToken: `v1.session-login-access.${'a'.repeat(43)}`,
      renewalToken: `v1.session-login-renewal.${'b'.repeat(43)}`,
      rememberMe: true,
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const response = await postLogin(
    new NextRequest('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({
        email: 'student@kangwon.ac.kr',
        password: 'pass1234',
        rememberMe: true,
      }),
    }),
  );
  return {
    status: response.status,
    body: await response.json(),
    cookies: response.headers.getSetCookie(),
    upstreamCalls: fetchMock.mock.calls.map(([url, { method, headers, body }]) => ({
      url,
      method,
      headers: { ...(headers as Record<string, string>), 'x-request-id': 'per request' },
      body,
    })),
  };
}

describe('BFF span helper', () => {
  beforeEach(() => {
    // The cookies say when they expire, so two logins a second apart would differ.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T00:00:00.000Z') });
    sentry.getClient.mockReturnValue({});
    sentry.startInactiveSpan.mockImplementation(workingSpan);
    sentry.withActiveSpan.mockImplementation((_span: unknown, run: () => void) => run());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(Object.entries(SDK_FAULTS))(
    'SDK의 %s가 실패해도 로그인 응답·cookie·upstream 호출이 Sentry를 껐을 때와 같다',
    async (_name, breakSdk) => {
      sentry.getClient.mockReturnValue(undefined);
      const withoutSentry = await login();
      expect(withoutSentry).toMatchObject({ status: 200, body: { success: true } });
      expect(withoutSentry.cookies).toHaveLength(2);
      expect(withoutSentry.upstreamCalls).toHaveLength(1);
      expect(sentry.startInactiveSpan).not.toHaveBeenCalled();

      sentry.getClient.mockReturnValue({});
      breakSdk();

      expect(await login()).toEqual(withoutSentry);
    },
  );

  it.each(['동기', '비동기'])(
    '%s 단계가 던진 오류는 그대로 전해지고 단계는 한 번만 돈다',
    async (kind) => {
      const error = new Error('step failure');
      const span = workingSpan();
      sentry.startInactiveSpan.mockReturnValue(span);
      const step = vi.fn(() => {
        if (kind === '동기') throw error;
        return Promise.reject(error);
      });

      await expect((async () => withBffSpan(STEP, step))()).rejects.toBe(error);
      expect(step).toHaveBeenCalledOnce();
      expect(span.setStatus).toHaveBeenCalledWith({ code: 2 });
      expect(span.end).toHaveBeenCalledOnce();
    },
  );
});
