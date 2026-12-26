import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, RequestMethod } from '@nestjs/common';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { AuthController } from './auth.controller.js';
import { AUTH_LOGIN_THROTTLE_ENABLED_METADATA } from './login-attempts/network-throttle/auth-login-throttle.decorator.js';
import {
  AUTH_RECONSENT_ALLOWED_METADATA_KEY,
  AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
} from '#platform/security/access/auth-access.decorator.js';

const NEST_ROUTE_PATH_METADATA = 'path';
const NEST_ROUTE_METHOD_METADATA = 'method';
const NEST_HTTP_CODE_METADATA = '__httpCode__';
// @nestjs/throttler keeps a route's own limit and window under these keys plus the throttler name.
const THROTTLER_LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const THROTTLER_TTL_METADATA = 'THROTTLER:TTLdefault';
const RENEWAL_TOKEN = `v1.session-1.${'r'.repeat(43)}`;
const requestContext = { requestIp: '127.0.0.1', userAgent: 'jest-agent' };

type RouteHandler = object & ((...args: never[]) => unknown);

function getAuthControllerHandler(methodName: keyof AuthController): RouteHandler {
  const descriptor = Object.getOwnPropertyDescriptor(AuthController.prototype, methodName);
  const handler: unknown = descriptor?.value;

  if (typeof handler !== 'function') {
    throw new Error(`Expected ${methodName} handler`);
  }

  return handler as RouteHandler;
}

describe('AuthController', () => {
  const authService = {
    sendSignupCode: vi.fn(),
    sendResetCode: vi.fn(),
    verifyEmailCode: vi.fn(),
    verifyResetCode: vi.fn(),
    getSession: vi.fn(),
    login: vi.fn(),
    resetPassword: vi.fn(),
    changePassword: vi.fn(),
    sendChangePasswordCode: vi.fn(),
    verifyChangePasswordCode: vi.fn(),
    changePasswordWithEmailCode: vi.fn(),
    renewSession: vi.fn(),
    logout: vi.fn(),
    revokeOtherDevices: vi.fn(),
  };

  const controller = new AuthController(authService as never);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('named login IP throttles는 다른 auth route를 건드리지 않고 login에서만 활성화된다', () => {
    const loginHandler = getAuthControllerHandler('login');
    const sendSignupCodeHandler = getAuthControllerHandler('sendSignupCode');

    expect(Reflect.getMetadata(AUTH_LOGIN_THROTTLE_ENABLED_METADATA, loginHandler)).toBe(true);
    expect(
      Reflect.getMetadata(AUTH_LOGIN_THROTTLE_ENABLED_METADATA, sendSignupCodeHandler),
    ).toBeUndefined();
  });

  it('session 갱신은 함께 쓰는 주소에 맞춘 1분 600번의 한도를 둔다', () => {
    const handler = getAuthControllerHandler('renewSession');

    expect(Reflect.getMetadata(THROTTLER_LIMIT_METADATA, handler)).toBe(600);
    expect(Reflect.getMetadata(THROTTLER_TTL_METADATA, handler)).toBe(60_000);
  });

  it('베타 허용 목록 밖 가입 code 요청 거절은 403으로 변환한다', async () => {
    authService.sendSignupCode.mockResolvedValue({
      success: false,
      code: 'AUTH_SIGNUP_NOT_INVITED',
      error: '베타 기간이라 초대된 계정만 가입할 수 있어요.',
      userActionable: false,
    });

    let failure: unknown;
    try {
      await controller.sendSignupCode({ email: 'test@kangwon.ac.kr' }, requestContext);
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(403);
    expect((failure as HttpException).getResponse()).toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_NOT_INVITED',
      userActionable: false,
    });
  });

  it('가입 code 요청의 중립 성공은 그대로 돌려준다', async () => {
    authService.sendSignupCode.mockResolvedValue({ success: true });

    await expect(
      controller.sendSignupCode({ email: 'test@kangwon.ac.kr' }, requestContext),
    ).resolves.toEqual({ success: true });
  });

  it('password hash capacity 초과는 Retry-After가 있는 503으로 변환한다', async () => {
    authService.login.mockResolvedValue({
      success: false,
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      error: '비밀번호 처리가 잠시 지연되고 있어요.',
      userActionable: false,
      retryAfterSeconds: 2,
    });

    let failure: unknown;
    try {
      await controller.login(
        { email: 'test@kangwon.ac.kr', password: 'Password1234' },
        requestContext,
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(503);
    expect((failure as HttpException).getResponse()).toMatchObject({
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      retryAfterSeconds: 2,
    });
  });

  it('changePassword route는 /auth/change-password로 노출되고 authenticated user context를 service로 전달한다', async () => {
    authService.changePassword.mockResolvedValue({
      success: true,
      accessToken: 'rotated-token',
      rememberMe: false,
    });

    const handler = getAuthControllerHandler('changePassword');

    expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, handler)).toBe('change-password');
    expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, handler)).toBe(RequestMethod.POST);

    await expect(
      controller.changePassword(
        {
          currentPassword: 'OldPass1234',
          newPassword: 'NewPass1234',
        },
        { id: 'user-1', sessionId: 'session-1', gender: 'M', campus: 'CHUNCHEON' },
        requestContext,
      ),
    ).resolves.toEqual({
      success: true,
      accessToken: 'rotated-token',
      rememberMe: false,
    });

    expect(authService.changePassword).toHaveBeenCalledWith(
      { id: 'user-1', sessionId: 'session-1', gender: 'M', campus: 'CHUNCHEON' },
      'OldPass1234',
      'NewPass1234',
      { requestIp: '127.0.0.1', userAgent: 'jest-agent' },
    );
  });

  it('changePassword session budget 초과는 Retry-After가 있는 429로 변환한다', async () => {
    authService.changePassword.mockResolvedValue({
      success: false,
      code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
      error: '비밀번호 변경이 잠시 제한됐어요.',
      userActionable: false,
      retryAfterSeconds: 587,
    });

    let failure: unknown;
    try {
      await controller.changePassword(
        { currentPassword: 'OldPass1234', newPassword: 'NewPass1234' },
        { id: 'user-1', sessionId: 'session-1', gender: 'M', campus: 'CHUNCHEON' },
        requestContext,
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(429);
    expect((failure as HttpException).getResponse()).toMatchObject({
      success: false,
      code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
      retryAfterSeconds: 587,
    });
  });

  it('renewSession route는 /auth/renew-session으로 노출되고 renewalToken만 service로 전달한다', async () => {
    authService.renewSession.mockResolvedValue({
      success: true,
      accessToken: 'renewed-access-token',
      renewalToken: 'next-renewal-token',
      rememberMe: true,
    });

    const handler = getAuthControllerHandler('renewSession');

    expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, handler)).toBe('renew-session');
    expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, handler)).toBe(RequestMethod.POST);

    await expect(
      controller.renewSession(
        {
          renewalToken: 'v1.session-1.renewal-token',
        },
        requestContext,
      ),
    ).resolves.toEqual({
      success: true,
      accessToken: 'renewed-access-token',
      renewalToken: 'next-renewal-token',
      rememberMe: true,
    });

    expect(authService.renewSession).toHaveBeenCalledWith('v1.session-1.renewal-token', {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  it('session route는 guard/decorator가 주입한 access token을 service로 전달한다', async () => {
    authService.getSession.mockResolvedValue({
      authenticated: true,
      user: {
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        nickname: '테스터',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });

    await expect(controller.session('current-access-token', requestContext)).resolves.toEqual({
      authenticated: true,
      user: {
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        nickname: '테스터',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });

    expect(authService.getSession).toHaveBeenCalledWith('current-access-token', {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  it('session route는 optional token이 null이면 unauthenticated session 조회를 위임한다', async () => {
    authService.getSession.mockResolvedValue({
      authenticated: false,
      reason: 'MISSING_TOKEN',
    });

    await expect(controller.session(null, requestContext)).resolves.toEqual({
      authenticated: false,
      reason: 'MISSING_TOKEN',
    });

    expect(authService.getSession).toHaveBeenCalledWith(null, {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  it('logout은 access token과 renewal token을 함께 revoke 후보로 전달한다', async () => {
    authService.logout.mockResolvedValue({ success: true });

    await expect(
      controller.logout(
        'current-access-token',
        {
          renewalToken: RENEWAL_TOKEN,
        },
        requestContext,
      ),
    ).resolves.toEqual({ success: true });

    expect(authService.logout).toHaveBeenCalledWith('current-access-token', RENEWAL_TOKEN, {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  it('logout request는 token이 없는 빈 body도 idempotent success로 위임한다', async () => {
    authService.logout.mockResolvedValue({ success: true });

    await expect(controller.logout(null, {}, requestContext)).resolves.toEqual({
      success: true,
    });

    expect(authService.logout).toHaveBeenCalledWith(null, null, {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  it('revokeOtherDevices route는 POST /auth/sessions/revoke-others로 200을 내고 actor와 요청 정보를 service로 전달한다', async () => {
    authService.revokeOtherDevices.mockResolvedValue({ success: true, revokedCount: 2 });
    const authUser: AuthenticatedUserContext = {
      id: 'user-1',
      sessionId: 'session-1',
      gender: 'M',
      campus: 'CHUNCHEON',
    };

    const handler = getAuthControllerHandler('revokeOtherDevices');

    expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, handler)).toBe('sessions/revoke-others');
    expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(NEST_HTTP_CODE_METADATA, handler)).toBe(200);
    await expect(controller.revokeOtherDevices(authUser, requestContext)).resolves.toEqual({
      success: true,
      revokedCount: 2,
    });
    expect(authService.revokeOtherDevices).toHaveBeenCalledWith(authUser, {
      requestIp: '127.0.0.1',
      userAgent: 'jest-agent',
    });
  });

  describe('email-code password change routes (AU-R157)', () => {
    const member: AuthenticatedUserContext = {
      id: 'user-1',
      sessionId: 'session-1',
      gender: 'M',
      campus: 'CHUNCHEON',
    };

    it.each([
      ['sendChangePasswordCode', 'send-change-password-code'],
      ['verifyChangePasswordCode', 'verify-change-password-code'],
      ['changePasswordWithEmailCode', 'change-password/email-code'],
    ] as const)(
      '%s는 POST /auth/%s, 변경 capability, 200이고 합성 계정·재동의 허용 표시가 없다',
      (method, path) => {
        const handler = getAuthControllerHandler(method);

        expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, handler)).toBe(path);
        expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, handler)).toBe(RequestMethod.POST);
        expect(Reflect.getMetadata(NEST_HTTP_CODE_METADATA, handler)).toBe(200);
        expect(Reflect.getMetadata(AUTH_REQUIRED_CAPABILITIES_METADATA_KEY, handler)).toEqual([
          'auth:password:change:self',
        ]);
        expect(
          Reflect.getMetadata(AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY, handler),
        ).toBeUndefined();
        expect(Reflect.getMetadata(AUTH_RECONSENT_ALLOWED_METADATA_KEY, handler)).toBeUndefined();
      },
    );

    it('code 확인 route만 1분 5회 throttle을 둔다', () => {
      const verify = getAuthControllerHandler('verifyChangePasswordCode');

      expect(Reflect.getMetadata(THROTTLER_LIMIT_METADATA, verify)).toBe(5);
      expect(Reflect.getMetadata(THROTTLER_TTL_METADATA, verify)).toBe(60_000);
      expect(
        Reflect.getMetadata(
          THROTTLER_LIMIT_METADATA,
          getAuthControllerHandler('changePasswordWithEmailCode'),
        ),
      ).toBeUndefined();
    });

    it('code 발송·확인은 session 회원과 요청 정보만 service로 넘긴다', async () => {
      authService.sendChangePasswordCode.mockResolvedValue({ success: true });
      authService.verifyChangePasswordCode.mockResolvedValue({
        success: true,
        changePasswordGrant: 'grant-1',
        grantExpiresInSeconds: 900,
      });

      await expect(controller.sendChangePasswordCode(member, requestContext)).resolves.toEqual({
        success: true,
      });
      await expect(
        controller.verifyChangePasswordCode({ code: '123456' }, member, requestContext),
      ).resolves.toMatchObject({ changePasswordGrant: 'grant-1' });

      expect(authService.sendChangePasswordCode).toHaveBeenCalledWith(member, requestContext);
      expect(authService.verifyChangePasswordCode).toHaveBeenCalledWith(
        member,
        '123456',
        requestContext,
      );
    });

    it('이메일 code 변경은 header grant를 넘기고 header가 없으면 null을 넘긴다', async () => {
      authService.changePasswordWithEmailCode.mockResolvedValue({
        success: true,
        accessToken: 'rotated-token',
        rememberMe: false,
      });

      await controller.changePasswordWithEmailCode(
        { newPassword: 'NewPass1234' },
        'grant-1',
        member,
        requestContext,
      );
      await controller.changePasswordWithEmailCode(
        { newPassword: 'NewPass1234' },
        undefined,
        member,
        requestContext,
      );

      expect(authService.changePasswordWithEmailCode.mock.calls).toEqual([
        [member, 'grant-1', 'NewPass1234', requestContext],
        [member, null, 'NewPass1234', requestContext],
      ]);
    });

    it.each([
      [
        'AUTH_CHANGE_PASSWORD_THROTTLED',
        { retryAfterSeconds: 587, error: '비밀번호 변경이 잠시 제한됐어요.' },
        429,
      ],
      [
        'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
        { retryAfterSeconds: 2, error: '비밀번호 처리가 잠시 지연되고 있어요.' },
        503,
      ],
    ] as const)(
      '이메일 code 변경의 %s는 %j와 함께 HTTP 오류로 바꾼다',
      async (code, extra, status) => {
        authService.changePasswordWithEmailCode.mockResolvedValue({
          success: false,
          code,
          userActionable: false,
          ...extra,
        });

        let failure: unknown;
        try {
          await controller.changePasswordWithEmailCode(
            { newPassword: 'NewPass1234' },
            'grant-1',
            member,
            requestContext,
          );
        } catch (error) {
          failure = error;
        }

        expect(failure).toBeInstanceOf(HttpException);
        expect((failure as HttpException).getStatus()).toBe(status);
        expect((failure as HttpException).getResponse()).toMatchObject({
          code,
          retryAfterSeconds: extra.retryAfterSeconds,
        });
      },
    );
  });
});
