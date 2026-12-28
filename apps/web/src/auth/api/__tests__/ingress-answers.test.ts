import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '..';
import { accountApi } from '../account-client';
import { SERVER_ERROR_MESSAGE } from '../error-mapper';
import { signedInRequest } from '../signed-in-request';
import { noticesApi } from '@/notices/api/noticesApi';
import { notificationsApi } from '@/notifications/api/notificationsApi';

// What the ingress answers for the BFF when the request does not reach Web (infra/user-host/scripts/ingress-responses.json,
// rows bff-*). The body names no `success` and no `code`, and the Retry-After is not a wait the form counts down.
const INGRESS_ANSWERS = [
  {
    name: 'Web 무응답',
    status: 503,
    body: { status: 'unavailable' },
    retryAfter: '60',
  },
  { name: 'nginx 오류', status: 500, body: { status: 'unavailable' }, retryAfter: null },
  { name: '점검', status: 503, body: { status: 'maintenance' }, retryAfter: '3600' },
];
const EMAIL = 'student@kangwon.ac.kr';
const PASSWORD = 'Potato!2026field';
const anyAnswer = { safeParse: (value: unknown) => ({ success: true as const, data: value }) };

describe.each(INGRESS_ANSWERS)('ingress의 $name JSON', ({ status, body, retryAfter }) => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify(body), {
            status,
            headers: {
              'Content-Type': 'application/json',
              ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
            },
          }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('로그인·코드·재설정은 일시적 오류 문구를 보이고 기다릴 시간을 세지 않는다', async () => {
    const answers = await Promise.all([
      authApi.login(EMAIL, PASSWORD),
      authApi.sendSignupCode(EMAIL),
      authApi.sendResetCode(EMAIL),
      authApi.verifyEmailCode(EMAIL, '123456'),
      authApi.verifyResetCode(EMAIL, '123456'),
      authApi.resetPassword(EMAIL, PASSWORD),
    ]);
    for (const answer of answers) {
      expect(answer).toMatchObject({ success: false, error: SERVER_ERROR_MESSAGE });
      expect(answer).not.toHaveProperty('retryAfterSeconds');
    }
  });

  it('닉네임 확인은 쓸 수 있다고도, 거절 이유가 있다고도 답하지 않는다', async () => {
    const answer = await authApi.validateSignupNickname({ nickname: '감자친구' });
    expect(answer.success).not.toBe(true);
    expect(answer).not.toHaveProperty('code');
    expect(answer).not.toHaveProperty('fieldErrors');
  });

  it('세션 확인은 로그아웃으로 보지 않고, 로그아웃은 끝났다고 답하지 않는다', async () => {
    await expect(authApi.resolveSession()).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
      ...(retryAfter ? { asked: { seconds: Number(retryAfter) } } : {}),
    });
    await expect(authApi.logout()).resolves.toEqual({ success: false });
  });

  it('로그인한 화면의 요청은 status만 남은 거절이고 받아들인 것으로 읽지 않는다', async () => {
    const answers = await Promise.all([
      accountApi.listSessions(),
      accountApi.deleteAccount(PASSWORD),
      signedInRequest('/api/users/me', anyAnswer),
    ]);
    for (const answer of answers) expect(answer).toMatchObject({ ok: false, status });
  });

  it('공지와 알림 읽기는 빈 목록이나 0개로 읽지 않는다', async () => {
    const answers = await Promise.all([
      noticesApi.list({}),
      noticesApi.notice('a'),
      noticesApi.closed(),
      notificationsApi.list({ filter: 'ALL' }),
      notificationsApi.unreadCount(),
    ]);
    for (const answer of answers) expect(answer).toMatchObject({ ok: false, status });
    await expect(noticesApi.banner()).resolves.toBeNull();
  });
});
