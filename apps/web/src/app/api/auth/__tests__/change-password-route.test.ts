import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, stubJsonFetch } from '@/test/bff-route';
import { POST as changePassword } from '../change-password/route';

// The password change BFF: the API guard's refusals (401 signed out, 403 reconsent or capability) are not the
// change-password answer, so they reach the screen as they are, before the answer's contract is checked; the screen
// renews the session after a 401 and sends a member who owes reconsent to the reconsent screen.

const ACCESS_TOKEN = `v1.password-access.${'a'.repeat(43)}`;

function changeRequest() {
  return createBffRequest('/api/auth/change-password', {
    method: 'POST',
    headers: {
      Cookie: `auth-token=${ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'user-agent': 'vitest',
    },
    body: JSON.stringify({ currentPassword: 'OldPass1234', newPassword: 'NewPass1234' }),
  });
}

describe('password change BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [401, 'UNAUTHENTICATED', '로그인이 필요합니다.'],
    [403, 'AUTH_RECONSENT_REQUIRED', '약관 재동의가 필요합니다.'],
    [403, 'INSUFFICIENT_CAPABILITY', '요청을 수행할 권한이 없습니다.'],
  ])(
    'API guard 거절 %i(%s)은 502로 바꾸지 않고 안전한 오류 field만 같은 status로 넘긴다',
    async (status, code, error) => {
      stubJsonFetch(
        { success: false, statusCode: status, code, error, path: '/auth/change-password' },
        status,
      );

      const response = await changePassword(changeRequest());

      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({ success: false, code, error });
      expect(response.cookies.get('auth-token')).toBeUndefined();
    },
  );

  it('API guard 거절에 token 같은 field가 있어도 넘기지 않는다', async () => {
    stubJsonFetch(
      {
        success: false,
        code: 'UNAUTHENTICATED',
        error: '로그인이 필요합니다.',
        accessToken: 'must-not-leak',
        renewalToken: 'must-not-leak',
      },
      401,
    );

    const response = await changePassword(changeRequest());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'UNAUTHENTICATED',
      error: '로그인이 필요합니다.',
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });

  it('재인증 요구(AUTH_REAUTHENTICATION_REQUIRED)는 지금처럼 변경 응답 계약으로 넘긴다', async () => {
    stubJsonFetch({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
      error: '다시 로그인한 뒤 시도해주세요.',
      userActionable: true,
    });

    const response = await changePassword(changeRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
      error: '다시 로그인한 뒤 시도해주세요.',
      userActionable: true,
    });
  });

  it('guard 밖 거절이 변경 응답 계약과 다르면 지금처럼 502로 답한다', async () => {
    stubJsonFetch({ success: false, code: 'SOMETHING_ELSE', error: '알 수 없음' }, 400);

    const response = await changePassword(changeRequest());

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  });

  it('code 없는 401·403은 API guard 거절로 보지 않고 지금처럼 502로 답한다', async () => {
    stubJsonFetch({ message: 'Forbidden' }, 403);

    const response = await changePassword(changeRequest());

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_SCHEMA_MISMATCH',
    });
  });
});
