import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException, RequestMethod } from '@nestjs/common';
import { formatSignupSource, UNKNOWN_ENTRY_SOURCE } from '@repo/product-metrics-contract';
import { AUTH_LOGIN_THROTTLE_ENABLED_METADATA } from '../../auth/login-attempts/network-throttle/auth-login-throttle.decorator.js';
import { RegistrationController } from './registration.controller.js';

const NEST_ROUTE_PATH_METADATA = 'path';
const NEST_ROUTE_METHOD_METADATA = 'method';
const requestContext = { requestIp: '127.0.0.1', userAgent: 'jest-agent' };

type RouteHandler = object & ((...args: never[]) => unknown);

function getRegistrationControllerHandler(methodName: keyof RegistrationController): RouteHandler {
  const descriptor = Object.getOwnPropertyDescriptor(RegistrationController.prototype, methodName);
  const handler: unknown = descriptor?.value;

  if (typeof handler !== 'function') {
    throw new Error(`Expected ${methodName} handler`);
  }

  return handler as RouteHandler;
}

describe('RegistrationController', () => {
  const registrationUseCases = {
    validateSignupNickname: vi.fn(),
    signup: vi.fn(),
  };

  const controller = new RegistrationController(registrationUseCases as never);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('signup body는 legal acceptance version id를 포함해 service로 위임한다', async () => {
    registrationUseCases.signup.mockResolvedValue({ success: true, accessToken: 'signup-token' });

    const body = {
      email: 'test@kangwon.ac.kr',
      password: 'Test1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: {
        termsVersionId: 'terms-of-service-2026-06-22',
        personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
        ageNoticeVersionId: 'age-14-or-above-notice-2026-06-22',
        privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
      },
    } as const;

    await expect(controller.signup(body, undefined, requestContext)).resolves.toEqual({
      success: true,
      accessToken: 'signup-token',
    });

    expect(registrationUseCases.signup).toHaveBeenCalledWith(
      body,
      null,
      { requestIp: '127.0.0.1', userAgent: 'jest-agent' },
      UNKNOWN_ENTRY_SOURCE,
    );
  });

  it('signup은 보안 감사에 사용할 request context를 registration owner로 전달한다', async () => {
    registrationUseCases.signup.mockResolvedValue({ success: true, accessToken: 'signup-token' });

    const body = {
      email: 'test@kangwon.ac.kr',
      password: 'Test1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: {
        termsVersionId: 'terms-of-service-2026-06-22',
        personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
        ageNoticeVersionId: 'age-14-or-above-notice-2026-06-22',
        privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
      },
    } as const;
    await controller.signup(body, 'signup-grant', requestContext);

    expect(registrationUseCases.signup).toHaveBeenCalledWith(
      body,
      'signup-grant',
      { requestIp: '127.0.0.1', userAgent: 'jest-agent' },
      UNKNOWN_ENTRY_SOURCE,
    );
  });

  it.each([
    [
      '정한 값',
      formatSignupSource({ channel: 'SEARCH', entryPage: 'NOTICE', linkId: null }),
      'SEARCH',
    ],
    ['목록에 없는 값', 'NOT_A_CHANNEL;NOTICE;-', 'UNKNOWN'],
  ])(
    '가입 경로 header가 %s이면 목록의 이름만 service로 넘긴다',
    async (_label, header, channel) => {
      registrationUseCases.signup.mockResolvedValue({ success: true, accessToken: 'signup-token' });

      await controller.signup({} as never, 'signup-grant', requestContext, header);

      expect(registrationUseCases.signup).toHaveBeenCalledWith(
        {},
        'signup-grant',
        requestContext,
        expect.objectContaining({ channel, linkId: null }),
      );
    },
  );

  it('signup nickname validation route는 /auth/signup/validate-nickname으로 노출된다', () => {
    const handler = getRegistrationControllerHandler('validateSignupNickname');

    expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, handler)).toBe('signup/validate-nickname');
    expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, handler)).toBe(RequestMethod.POST);
  });

  it('signup submission budget 초과는 Retry-After가 있는 429로 변환한다', async () => {
    registrationUseCases.signup.mockResolvedValue({
      success: false,
      code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
      error: '가입 요청이 잠시 제한됐어요.',
      retryAfterSeconds: 420,
    });
    const body = {
      email: 'test@kangwon.ac.kr',
      password: 'Test1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: {
        termsVersionId: 'terms-of-service-2026-06-22',
        personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
        ageNoticeVersionId: 'age-14-or-above-notice-2026-06-22',
        privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
      },
    } as const;

    let failure: unknown;
    try {
      await controller.signup(body, 'signup-grant', requestContext);
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(429);
    expect((failure as HttpException).getResponse()).toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
      retryAfterSeconds: 420,
    });
  });

  it('베타 허용 목록 밖 가입 거절은 403으로 변환한다', async () => {
    registrationUseCases.signup.mockResolvedValue({
      success: false,
      code: 'AUTH_SIGNUP_NOT_INVITED',
      error: '베타 기간이라 초대된 계정만 가입할 수 있어요.',
      userActionable: false,
    });
    const body = {
      email: 'test@kangwon.ac.kr',
      password: 'Test1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: {
        termsVersionId: 'terms-of-service-2026-06-22',
        personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
        ageNoticeVersionId: 'age-14-or-above-notice-2026-06-22',
        privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
      },
    } as const;

    let failure: unknown;
    try {
      await controller.signup(body, 'signup-grant', requestContext);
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

  it('signup nickname validation budget 초과는 Retry-After가 있는 429로 변환한다', async () => {
    registrationUseCases.validateSignupNickname.mockResolvedValue({
      success: false,
      code: 'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
      error: '닉네임 확인 요청이 잠시 제한됐어요.',
      userActionable: false,
      retryAfterSeconds: 42,
    });

    let failure: unknown;
    try {
      await controller.validateSignupNickname({ nickname: '테스터' }, 'signup-grant');
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(HttpException);
    expect((failure as HttpException).getStatus()).toBe(429);
    expect((failure as HttpException).getResponse()).toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
      retryAfterSeconds: 42,
    });
  });

  it('signup nickname validation의 다른 실패는 200 응답 본문으로 돌려준다', async () => {
    registrationUseCases.validateSignupNickname.mockResolvedValue({
      success: false,
      code: 'AUTH_NICKNAME_ALREADY_TAKEN',
      error: '이미 사용 중인 닉네임입니다.',
      userActionable: true,
    });

    await expect(
      controller.validateSignupNickname({ nickname: '테스터' }, 'signup-grant'),
    ).resolves.toMatchObject({ success: false, code: 'AUTH_NICKNAME_ALREADY_TAKEN' });
  });

  it('validateSignupNickname은 nickname과 SIGNUP grant를 service로 위임한다', async () => {
    registrationUseCases.validateSignupNickname.mockResolvedValue({
      success: true,
      nickname: '테스터',
    });

    await expect(
      controller.validateSignupNickname({ nickname: '테스터' }, 'signup-grant'),
    ).resolves.toEqual({ success: true, nickname: '테스터' });

    expect(registrationUseCases.validateSignupNickname).toHaveBeenCalledWith(
      '테스터',
      'signup-grant',
    );
  });

  it('signup route는 /auth/signup이고 named login IP throttle을 켜지 않는다', () => {
    const signupHandler = getRegistrationControllerHandler('signup');

    expect(Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, signupHandler)).toBe('signup');
    expect(Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, signupHandler)).toBe(RequestMethod.POST);
    expect(
      Reflect.getMetadata(AUTH_LOGIN_THROTTLE_ENABLED_METADATA, signupHandler),
    ).toBeUndefined();
  });
});
