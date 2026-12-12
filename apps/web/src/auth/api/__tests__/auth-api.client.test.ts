import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '..';

describe('authApi', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('verifyEmailCode 429 body retryAfterSeconds를 사용자 문구로 매핑한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
            retryAfterSeconds: 42,
          }),
          {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    await expect(authApi.verifyEmailCode('test@kangwon.ac.kr', '000000')).resolves.toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      error: '너무 잦은 요청이에요. 42초 후 다시 시도해주세요.',
      retryAfterSeconds: 42,
    });
  });

  it('verifyEmailCode 429 Retry-After header를 fallback 재시도 시간으로 사용한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '37',
            },
          },
        );
      }),
    );

    await expect(authApi.verifyEmailCode('test@kangwon.ac.kr', '000000')).resolves.toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      error: '너무 잦은 요청이에요. 37초 후 다시 시도해주세요.',
      retryAfterSeconds: 37,
    });
  });

  it('sendSignupCode 429 Retry-After header를 반환값에 보존한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '9',
            },
          },
        );
      }),
    );

    await expect(authApi.sendSignupCode('test@kangwon.ac.kr')).resolves.toEqual({
      success: false,
      error: '너무 잦은 요청이에요. 9초 후 다시 시도해주세요.',
      retryAfterSeconds: 9,
    });
  });

  it('validateSignupNickname은 현재 입력 확인을 취소할 수 있도록 AbortSignal을 연결한다', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ success: true, nickname: '감자친구' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await expect(
      authApi.validateSignupNickname({ nickname: '감자친구' }, controller.signal),
    ).resolves.toEqual({ success: true, nickname: '감자친구' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/signup/validate-nickname',
      expect.objectContaining({
        method: 'POST',
        signal: controller.signal,
      }),
    );
  });

  it('login 429 body retryAfterSeconds를 사용자 문구와 반환값에 보존한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
            retryAfterSeconds: 42,
          }),
          {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    await expect(authApi.login('test@kangwon.ac.kr', 'password123', true)).resolves.toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      error: '너무 잦은 요청이에요. 42초 후 다시 시도해주세요.',
      retryAfterSeconds: 42,
    });
  });

  it('login 429 Retry-After header를 fallback 재시도 시간으로 사용한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TOO_MANY_REQUESTS',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '37',
            },
          },
        );
      }),
    );

    await expect(authApi.login('test@kangwon.ac.kr', 'password123')).resolves.toMatchObject({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      error: '너무 잦은 요청이에요. 37초 후 다시 시도해주세요.',
      retryAfterSeconds: 37,
    });
  });

  it('login BFF safe error와 5xx는 token-free generic server error로 매핑한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BFF_UPSTREAM_NON_JSON_RESPONSE',
            error: 'accessToken=must-not-show',
          }),
          {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    await expect(authApi.login('test@kangwon.ac.kr', 'password123')).resolves.toMatchObject({
      success: false,
      code: 'BFF_UPSTREAM_NON_JSON_RESPONSE',
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
    });
  });

  it('password hash capacity 503은 generic feedback과 bounded retry metadata로 매핑한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
            error: '비밀번호 처리가 잠시 지연되고 있어요.',
            retryAfterSeconds: 2,
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '2',
            },
          },
        );
      }),
    );

    await expect(authApi.login('test@kangwon.ac.kr', 'password123')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
      retryAfterSeconds: 2,
    });
  });

  // Maintenance and an unreachable Web answer 503 with HTML and a Retry-After for crawlers (ingress dormduri.conf).
  it.each([
    ['login', () => authApi.login('test@kangwon.ac.kr', 'password123')],
    ['sendSignupCode', () => authApi.sendSignupCode('test@kangwon.ac.kr')],
    ['verifyEmailCode', () => authApi.verifyEmailCode('test@kangwon.ac.kr', '000000')],
    ['sendResetCode', () => authApi.sendResetCode('test@kangwon.ac.kr')],
    ['verifyResetCode', () => authApi.verifyResetCode('test@kangwon.ac.kr', '000000')],
    ['resetPassword', () => authApi.resetPassword('test@kangwon.ac.kr', 'NewPass1234')],
  ])('%s는 점검 503의 Retry-After를 요청 제한 시간으로 넘기지 않는다', async (_name, call) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<!doctype html><title>점검 중</title>', {
            status: 503,
            headers: { 'Content-Type': 'text/html', 'Retry-After': '3600' },
          }),
      ),
    );

    const result = await call();

    expect(result).toMatchObject({
      success: false,
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
    });
    expect(result).not.toHaveProperty('retryAfterSeconds');
  });

  it('login non-JSON response는 raw body를 노출하지 않는 generic server error로 수렴한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('accessToken=must-not-leak', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }),
    );

    await expect(authApi.login('test@kangwon.ac.kr', 'password123')).resolves.toEqual({
      success: false,
      code: 'BFF_RESPONSE_INVALID',
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
      userActionable: true,
    });
  });

  it('resolveSession은 browser tri-state contract를 POST route에서 읽는다', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ status: 'unauthenticated' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(authApi.resolveSession()).resolves.toEqual({ status: 'unauthenticated' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/session/resolve',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
      }),
    );
  });

  it('resolveSession은 malformed browser response를 unavailable로 축약한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ authenticated: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    await expect(authApi.resolveSession()).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
  });

  it('resolveSession은 stale signal 뒤 최신 browser cookie를 사용할 기회를 한 번만 제공한다', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'unavailable',
            code: 'AUTH_SESSION_UNAVAILABLE',
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'x-auth-session-retry-after-milliseconds': '50',
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'authenticated',
            user: {
              id: 'user-1',
              email: 'student@kangwon.ac.kr',
              nickname: '테스터',
              gender: 'M',
              campus: 'CHUNCHEON',
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const resolution = authApi.resolveSession();
    await vi.advanceTimersByTimeAsync(50);

    await expect(resolution).resolves.toMatchObject({
      status: 'authenticated',
      user: { id: 'user-1' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('resolveSession은 재시도 응답이 다시 stale이어도 세 번째 요청을 만들지 않는다', async () => {
    vi.useFakeTimers();
    const staleResponse = () =>
      new Response(
        JSON.stringify({
          status: 'unavailable',
          code: 'AUTH_SESSION_UNAVAILABLE',
        }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json',
            'x-auth-session-retry-after-milliseconds': '50',
          },
        },
      );
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => staleResponse())
      .mockImplementationOnce(async () => staleResponse());
    vi.stubGlobal('fetch', fetchMock);

    const resolution = authApi.resolveSession();
    await vi.advanceTimersByTimeAsync(50);

    await expect(resolution).resolves.toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sendResetCode 429 body retryAfterSeconds를 반환값에 보존한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_CODE_REQUEST_THROTTLED',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
            retryAfterSeconds: 42,
          }),
          {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    await expect(authApi.sendResetCode('test@kangwon.ac.kr')).resolves.toEqual({
      success: false,
      error: '너무 잦은 요청이에요. 42초 후 다시 시도해주세요.',
      retryAfterSeconds: 42,
    });
  });

  it('password reset 요청들은 전달받은 AbortSignal을 fetch에 연결한다', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          success: true,
          grantExpiresInSeconds: 900,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    await authApi.sendResetCode('test@kangwon.ac.kr', controller.signal);
    await authApi.verifyResetCode('test@kangwon.ac.kr', '000000', controller.signal);
    await authApi.resetPassword('test@kangwon.ac.kr', 'NewPass1234', controller.signal);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).toEqual(expect.objectContaining({ signal: controller.signal }));
    }
  });

  it('verifyResetCode 429 Retry-After header를 fallback 재시도 시간으로 사용한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_CODE_REQUEST_THROTTLED',
            error: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '27',
            },
          },
        );
      }),
    );

    await expect(authApi.verifyResetCode('test@kangwon.ac.kr', '000000')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_CODE_REQUEST_THROTTLED',
      error: '너무 잦은 요청이에요. 27초 후 다시 시도해주세요.',
      retryAfterSeconds: 27,
    });
  });

  const signupData: Parameters<typeof authApi.signup>[0] = {
    email: 'test@kangwon.ac.kr',
    password: 'password123',
    nickname: '곰두리',
    gender: 'F',
    campus: 'CHUNCHEON',
    collegeCode: 'CHUNCHEON_IT',
    birthYear: 2006,
    legalAcceptances: {
      termsVersionId: '00000000-0000-4000-8000-000000000001',
      personalDataConsentVersionId: '00000000-0000-4000-8000-000000000002',
      ageNoticeVersionId: '00000000-0000-4000-8000-000000000003',
      privacyPolicyVersionIdShown: '00000000-0000-4000-8000-000000000004',
    },
  };

  // The limit's time may come only in the header; the capacity wait is the service's own, in the body.
  it.each([
    ['429의 Retry-After header', 429, { code: 'TOO_MANY_REQUESTS' }, 37],
    [
      '503의 본문',
      503,
      { code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE', retryAfterSeconds: 2 },
      2,
    ],
  ])('signup은 %s 시간을 반환값에 보존한다', async (_name, status, body, seconds) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ success: false, error: '요청 실패', ...body }), {
            status,
            headers: { 'Content-Type': 'application/json', 'Retry-After': String(seconds) },
          }),
      ),
    );

    await expect(authApi.signup(signupData)).resolves.toMatchObject({
      success: false,
      code: body.code,
      retryAfterSeconds: seconds,
    });
  });

  it('signup은 점검 503의 Retry-After를 요청 제한 시간으로 넘기지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<!doctype html><title>점검 중</title>', {
            status: 503,
            headers: { 'Content-Type': 'text/html', 'Retry-After': '3600' },
          }),
      ),
    );

    const result = await authApi.signup(signupData);

    expect(result).toMatchObject({ success: false });
    expect(result).not.toHaveProperty('retryAfterSeconds');
  });

  it('resetPassword 429 Retry-After header와 fieldErrors를 반환값에 보존한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AUTH_PASSWORD_POLICY_VIOLATION',
            error: '새 비밀번호를 다시 확인해주세요.',
            fieldErrors: {
              newPassword: '이전에 사용한 비밀번호는 사용할 수 없어요.',
            },
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '19',
            },
          },
        );
      }),
    );

    await expect(authApi.resetPassword('test@kangwon.ac.kr', 'NewPass1234')).resolves.toEqual({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
      error: '너무 잦은 요청이에요. 19초 후 다시 시도해주세요.',
      fieldErrors: {
        newPassword: '이전에 사용한 비밀번호는 사용할 수 없어요.',
      },
      retryAfterSeconds: 19,
    });
  });

  it('resetPassword BFF safe error와 5xx는 token-free generic server error로 매핑한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BFF_UPSTREAM_NON_JSON_RESPONSE',
            error: 'accessToken=must-not-show',
          }),
          {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }),
    );

    await expect(authApi.resetPassword('test@kangwon.ac.kr', 'NewPass1234')).resolves.toEqual({
      success: false,
      code: 'BFF_UPSTREAM_NON_JSON_RESPONSE',
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
    });
  });

  it('resetPassword non-JSON response는 raw body를 노출하지 않는 generic server error로 수렴한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('accessToken=must-not-leak', {
          status: 200,
          headers: { 'Content-Type': 'text/plain' },
        });
      }),
    );

    await expect(authApi.resetPassword('test@kangwon.ac.kr', 'NewPass1234')).resolves.toEqual({
      success: false,
      code: 'BFF_RESPONSE_INVALID',
      error: '일시적 서버 오류가 발생했어요. 잠시 후 다시 시도해주세요.',
      userActionable: true,
    });
  });

  it.each([
    ['로그아웃을 마친 응답', 200, '{"success":true}', true],
    ['API 오류 응답', 503, '{"success":false}', false],
    ['HTML 오류 응답(ingress)', 502, '<html></html>', false],
    ['성공이 아닌 본문', 200, '{"success":false}', false],
  ])('logout은 %s(%i)의 성공 여부를 돌려준다', async (_name, status, body, success) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status })),
    );

    await expect(authApi.logout()).resolves.toEqual({ success });
  });
});
