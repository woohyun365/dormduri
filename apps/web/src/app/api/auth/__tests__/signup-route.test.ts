import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as postSignup } from '../signup/route';

const ACCESS_TOKEN = `v1.session-signup-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.session-signup-renewal.${'b'.repeat(43)}`;
const SIGNUP_GRANT = `v1.signup-code.${'g'.repeat(43)}`;

const VALID_SIGNUP_BODY = {
  email: 'student@kangwon.ac.kr',
  password: 'pass1234',
  nickname: '테스터',
  gender: 'M',
  campus: 'CHUNCHEON',
  collegeCode: 'CHUNCHEON_IT',
  birthYear: 2001,
  legalAcceptances: {
    termsVersionId: 'terms-2026-06-22',
    personalDataConsentVersionId: 'personal-data-2026-06-22',
    ageNoticeVersionId: 'age-2026-06-22',
    privacyPolicyVersionIdShown: 'privacy-2026-06-22',
  },
};

function request(body: unknown, cookie?: string) {
  return new NextRequest('http://localhost/api/auth/signup', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.10',
      'user-agent': 'vitest',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('auth signup BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('valid SignupRequest는 browser-session access/renewal cookie를 설정한다', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          success: true,
          accessToken: ACCESS_TOKEN,
          renewalToken: RENEWAL_TOKEN,
          rememberMe: false,
          user: {
            id: 'user-1',
            email: VALID_SIGNUP_BODY.email,
            nickname: VALID_SIGNUP_BODY.nickname,
            gender: 'M',
            campus: 'CHUNCHEON',
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await postSignup(
      request(VALID_SIGNUP_BODY, `signup-verification-grant=${SIGNUP_GRANT}`),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/auth/signup',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.10',
          'user-agent': 'vitest',
          'X-Auth-Verification-Grant': SIGNUP_GRANT,
        }),
      }),
    );
    const fetchCalls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const [, forwardedInit] = fetchCalls[0]!;
    const forwardedBody = JSON.parse(String(forwardedInit.body));
    expect(forwardedBody).toEqual(VALID_SIGNUP_BODY);
    expect(forwardedBody).not.toHaveProperty('lifestyle');
    expect(forwardedBody).not.toHaveProperty('intro');

    await expect(response.json()).resolves.toEqual({
      success: true,
      user: {
        id: 'user-1',
        email: VALID_SIGNUP_BODY.email,
        nickname: VALID_SIGNUP_BODY.nickname,
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });
    expect(response.cookies.get('auth-token')?.value).toBe(ACCESS_TOKEN);
    expect(response.cookies.get('auth-token')?.maxAge).toBeUndefined();
    expect(response.cookies.get('auth-renewal-token')?.value).toBe(RENEWAL_TOKEN);
    expect(response.cookies.get('auth-renewal-token')?.maxAge).toBeUndefined();
    expect(response.cookies.get('signup-verification-grant')?.value).toBe('');
    expect(response.cookies.get('signup-verification-grant')?.maxAge).toBe(0);
  });

  it('lifestyle/intro 같은 signup 외부 profile field는 upstream 전송 전에 거부한다', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await postSignup(
      request({
        ...VALID_SIGNUP_BODY,
        lifestyle: { bedtime: 'BEFORE_12' },
        intro: '가입 단계에서 보내면 안 되는 자기소개입니다.',
      }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'INVALID_SIGNUP_REQUEST',
      userActionable: true,
      fieldErrors: {
        lifestyle: 'FORBIDDEN_FIELD',
        intro: 'FORBIDDEN_FIELD',
      },
    });
  });

  it('collegeCode/birthYear가 없으면 upstream 전송 전에 거부한다', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const body: Record<string, unknown> = { ...VALID_SIGNUP_BODY };
    delete body.collegeCode;
    delete body.birthYear;

    const response = await postSignup(request(body));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'INVALID_SIGNUP_REQUEST',
      userActionable: true,
      fieldErrors: {
        collegeCode: 'INVALID_FIELD',
        birthYear: 'INVALID_FIELD',
      },
    });
  });

  it('malformed JSON body는 upstream 전송 전에 안전한 invalid request로 거부한다', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await postSignup(
      new NextRequest('http://localhost/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{invalid-json',
      }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'INVALID_SIGNUP_REQUEST',
      userActionable: true,
    });
  });

  it('stable signup failure는 token 없이 browser response로 전달한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'AUTH_NICKNAME_ALREADY_TAKEN',
              error: '이미 사용 중인 닉네임입니다.',
              userActionable: true,
              fieldErrors: { nickname: '이미 사용 중인 닉네임입니다.' },
            }),
            {
              status: 409,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
      ),
    );

    const response = await postSignup(request(VALID_SIGNUP_BODY));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_NICKNAME_ALREADY_TAKEN',
      error: '이미 사용 중인 닉네임입니다.',
      userActionable: true,
      fieldErrors: { nickname: '이미 사용 중인 닉네임입니다.' },
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });

  it.each([
    {
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
      status: 409,
      spent: true,
      reason: '계정이 이미 있는 이메일의 인증 증명은 더 쓸 곳이 없어 cookie를 지운다',
    },
    {
      code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
      status: 403,
      spent: true,
      reason: '서버가 받지 않은 인증 증명은 cookie를 지운다',
    },
    {
      code: 'AUTH_NICKNAME_ALREADY_TAKEN',
      status: 409,
      spent: false,
      reason: '고쳐서 다시 보낼 수 있는 실패는 인증 증명을 남긴다',
    },
  ])('$code: $reason', async ({ code, status, spent }) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: false, code, userActionable: true }, { status })),
    );

    const response = await postSignup(
      request(VALID_SIGNUP_BODY, `signup-verification-grant=${SIGNUP_GRANT}`),
    );

    const grant = response.cookies.get('signup-verification-grant');
    expect(grant?.maxAge).toBe(spent ? 0 : undefined);
  });

  it('AUTH_SIGNUP_NOT_INVITED: 베타 허용 목록 밖 주소의 인증 증명은 화면이 버리므로 cookie도 지운다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          { success: false, code: 'AUTH_SIGNUP_NOT_INVITED', userActionable: true },
          { status: 403 },
        ),
      ),
    );

    const response = await postSignup(
      request(VALID_SIGNUP_BODY, `signup-verification-grant=${SIGNUP_GRANT}`),
    );

    expect(response.status).toBe(403);
    expect(response.cookies.get('signup-verification-grant')?.maxAge).toBe(0);
  });

  it('final signup admission 제한은 retry metadata와 header를 browser에 전달한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
              error: '가입 요청이 반복되어 잠시 제한됐어요.',
              userActionable: true,
              retryAfterSeconds: 420,
            }),
            {
              status: 429,
              headers: {
                'Content-Type': 'application/json',
                'Retry-After': '420',
              },
            },
          ),
      ),
    );

    const response = await postSignup(request(VALID_SIGNUP_BODY));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('420');
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
      error: '가입 요청이 반복되어 잠시 제한됐어요.',
      userActionable: true,
      retryAfterSeconds: 420,
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });

  it('signup failure의 token-like field는 contract drift로 거부하고 browser에 노출하지 않는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'AUTH_NICKNAME_ALREADY_TAKEN',
              error: '이미 사용 중인 닉네임입니다.',
              accessToken: 'must-not-leak',
              renewalToken: 'must-not-leak',
            }),
            {
              status: 409,
              headers: { 'Content-Type': 'application/json' },
            },
          ),
      ),
    );

    const response = await postSignup(request(VALID_SIGNUP_BODY));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'AUTH_SERVICE_UNAVAILABLE',
      userActionable: true,
    });
    expect(response.cookies.get('auth-token')).toBeUndefined();
  });
});
