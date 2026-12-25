import { describe, expect, it } from 'vitest';
import {
  changePasswordRequestSchema,
  changePasswordVerificationCodeRequestSchema,
  changePasswordWithEmailCodeRequestSchema,
  changePasswordWithEmailCodeFailureCodeSchema,
  changePasswordWithEmailCodeResponseSchema,
  verifyChangePasswordCodeTransportResponseSchema,
  AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
  CHANGE_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
  emailRequestSchema,
  verificationCodeRequestSchema,
  logoutRequestSchema,
  renewSessionRequestSchema,
  resetPasswordRequestSchema,
  signupNicknameValidationRequestSchema,
  signupRequestSchema,
  loginRequestSchema,
  validateKnuEmailFormat,
  authSessionRenewalFailureCodeSchema,
  changePasswordFailureResponseSchema,
  changePasswordResponseSchema,
  loginResponseSchema,
  renewSessionStaleResponseSchema,
  renewSessionResponseSchema,
  verifyCodeResponseSchema,
  verifyResetCodeTransportResponseSchema,
  verifySignupCodeTransportResponseSchema,
  signupResponseSchema,
  signupFailureResponseSchema,
  apiSessionResponseSchema,
  browserSessionResolutionSchema,
  authSessionListResponseSchema,
  authSessionRevokeOthersResponseSchema,
  AUTH_ACCOUNT_RESTRICTED_CODE,
  AUTH_SIGNUP_NOT_INVITED_CODE,
  AUTH_RECONSENT_REQUIRED_CODE,
  AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE,
  AUTH_SESSION_ID_INVALID_CODE,
  authSessionIdSchema,
} from '@repo/account-contract';

const UNSUPPORTED_SIGNUP_PROFILE_PAYLOAD = {
  lifestyle: { bedtime: '22_24' },
  intro: '가입 단계 소개',
  additional: { grade: 2 },
} as const;

const SIGNUP_LEGAL_ACCEPTANCES = {
  termsVersionId: 'terms-of-service-2026-06-22',
  personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
  ageNoticeVersionId: 'age-14-or-above-notice-2026-06-22',
  privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
} as const;

describe('auth shared contract guards', () => {
  // 가입·로그인·재설정 요청의 메일은 대문자와 앞뒤 공백을 지운 같은 주소로 처리한다.
  it.each([
    ['send-signup-code·send-reset-code', emailRequestSchema, {}],
    ['verify-email-code·verify-reset-code', verificationCodeRequestSchema, { code: '123456' }],
    ['login', loginRequestSchema, { password: 'Pass123456' }],
    [
      'signup',
      signupRequestSchema,
      {
        password: 'Pass123456',
        nickname: '정규화',
        gender: 'F',
        campus: 'CHUNCHEON',
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2003,
        legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
      },
    ],
  ] as const)('%s 요청은 메일의 대문자와 앞뒤 공백을 지운다', (_route, schema, rest) => {
    for (const email of [
      'Student@Kangwon.AC.KR',
      '  student@kangwon.ac.kr',
      'student@kangwon.ac.kr  ',
      ' \tStudent@KANGWON.ac.kr\n',
    ]) {
      const parsed = schema.safeParse({ ...rest, email });
      expect(parsed.success, email).toBe(true);
      expect(parsed.data?.email, email).toBe('student@kangwon.ac.kr');
    }
    for (const email of ['', '   ', 'student@', 'stu dent@kangwon.ac.kr']) {
      expect(schema.safeParse({ ...rest, email }).success, email).toBe(false);
    }
  });

  it('signup nickname 사전 검증은 email/password가 아닌 nickname만 받는다', () => {
    expect(
      signupNicknameValidationRequestSchema.safeParse({
        nickname: '테스터',
      }).success,
    ).toBe(true);
    expect(
      signupNicknameValidationRequestSchema.safeParse({
        email: 'student@kangwon.ac.kr',
        password: 'pass1234',
        nickname: '테스터',
      }).success,
    ).toBe(false);
  });

  it('browser reset contract는 email/grant를 거부하고 transport verify contract만 raw grant를 허용한다', () => {
    const opaqueGrant = `v1.verification-code.${'g'.repeat(43)}`;

    expect(resetPasswordRequestSchema.parse({ newPassword: 'pass1234' })).toEqual({
      newPassword: 'pass1234',
    });
    expect(
      resetPasswordRequestSchema.safeParse({
        email: 'student@kangwon.ac.kr',
        newPassword: 'pass1234',
      }).success,
    ).toBe(false);
    expect(
      verifyResetCodeTransportResponseSchema.safeParse({
        success: true,
        resetGrant: opaqueGrant,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(true);
    expect(
      verifySignupCodeTransportResponseSchema.safeParse({
        success: true,
        signupGrant: opaqueGrant,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(true);
    expect(
      verifyCodeResponseSchema.safeParse({
        success: true,
        resetGrant: opaqueGrant,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(false);
  });

  it('signup request는 display identity와 academic identity 입력을 받고 profile orchestration 필드를 받지 않는다', () => {
    const signupAccountIdentityInput = {
      email: 'student@kangwon.ac.kr',
      password: 'pass1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
    } as const;

    expect(signupRequestSchema.parse(signupAccountIdentityInput)).toMatchObject({
      nickname: '테스터',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
    });

    expect(
      signupRequestSchema.safeParse({
        ...signupAccountIdentityInput,
        legalAcceptances: undefined,
      }).success,
    ).toBe(false);

    expect(
      signupRequestSchema.safeParse({
        ...signupAccountIdentityInput,
        legalAcceptances: {
          ...SIGNUP_LEGAL_ACCEPTANCES,
          privacyPolicyVersionIdShown: '',
        },
      }).success,
    ).toBe(false);

    expect(
      signupRequestSchema.safeParse({
        ...signupAccountIdentityInput,
        displayIdentity: { nickname: '테스터' },
      }).success,
    ).toBe(false);

    expect(
      signupRequestSchema.safeParse({
        ...signupAccountIdentityInput,
        ...UNSUPPORTED_SIGNUP_PROFILE_PAYLOAD,
      }).success,
    ).toBe(false);
  });

  it('signup request는 개인정보 수집·이용 동의와 개인정보 처리방침 표시 evidence를 분리한다', () => {
    const parsed = signupRequestSchema.parse({
      email: 'student@kangwon.ac.kr',
      password: 'pass1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
      legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
    });

    expect(parsed.legalAcceptances).toMatchObject({
      personalDataConsentVersionId: 'personal-data-collection-use-consent-2026-06-22',
      privacyPolicyVersionIdShown: 'privacy-policy-2026-06-22',
    });
  });

  it('signup request는 campus와 college code가 같은 catalog에 속해야 한다', () => {
    expect(
      signupRequestSchema.safeParse({
        email: 'student@kangwon.ac.kr',
        password: 'pass1234',
        nickname: '테스터',
        gender: 'M',
        campus: 'SAMCHEOK',
        collegeCode: 'SAMCHEOK_ENGINEERING',
        birthYear: 2002,
        legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
      }).success,
    ).toBe(true);

    const mismatched = signupRequestSchema.safeParse({
      email: 'student@kangwon.ac.kr',
      password: 'pass1234',
      nickname: '테스터',
      gender: 'M',
      campus: 'SAMCHEOK',
      collegeCode: 'DOGYE_ENGINEERING',
      birthYear: 2002,
      legalAcceptances: SIGNUP_LEGAL_ACCEPTANCES,
    });

    expect(mismatched.success).toBe(false);
    if (!mismatched.success) {
      expect(mismatched.error.issues[0]).toMatchObject({
        path: ['collegeCode'],
        message: '선택한 캠퍼스의 단과대를 다시 선택해주세요.',
      });
    }
  });

  it('account contract 한 entry가 auth request/response/session schema surface를 함께 제공한다', () => {
    const loginInput = {
      email: 'student@kangwon.ac.kr',
      password: 'pass1234',
      rememberMe: true,
    } as const;
    const sessionResponse = { authenticated: false, reason: 'MISSING_TOKEN' } as const;
    const opaqueAccessToken = `v1.session-1.${'a'.repeat(43)}`;

    expect(loginRequestSchema.parse(loginInput)).toEqual(loginInput);
    expect(
      signupNicknameValidationRequestSchema.parse({
        nickname: '테스터',
      }),
    ).toMatchObject({ nickname: '테스터' });
    expect(validateKnuEmailFormat('student@kangwon.ac.kr')).toBe('');
    expect(
      loginResponseSchema.safeParse({
        success: true,
        accessToken: opaqueAccessToken,
      }).success,
    ).toBe(true);
    expect(apiSessionResponseSchema.parse(sessionResponse)).toEqual(sessionResponse);
  });

  it('signup nickname validation request는 nickname만 받는다', () => {
    expect(
      signupNicknameValidationRequestSchema.parse({
        nickname: '테스터',
      }),
    ).toEqual({
      nickname: '테스터',
    });

    expect(
      signupNicknameValidationRequestSchema.safeParse({
        email: 'student@kangwon.ac.kr',
        password: 'pass1234',
        nickname: '테스터',
        ...UNSUPPORTED_SIGNUP_PROFILE_PAYLOAD,
        profile: { intro: 'signup 단계 프로필' },
      }).success,
    ).toBe(false);
  });

  it('change password request는 로그인 상태 currentPassword와 newPassword만 받는다', () => {
    expect(
      changePasswordRequestSchema.parse({
        currentPassword: 'OldPass1234',
        newPassword: 'NewPass1234',
      }),
    ).toEqual({
      currentPassword: 'OldPass1234',
      newPassword: 'NewPass1234',
    });

    expect(
      changePasswordRequestSchema.safeParse({
        email: 'student@kangwon.ac.kr',
        code: '123456',
        newPassword: 'NewPass1234',
      }).success,
    ).toBe(false);
  });

  // AU-R157: the email-code change. The session names the address, so neither request carries an email, and the
  // grant travels in the X-Auth-Verification-Grant header, never in the body.
  it('이메일 code 변경 요청은 code와 newPassword만 받고 email·grant·currentPassword를 거부한다', () => {
    expect(changePasswordVerificationCodeRequestSchema.parse({ code: ' 123456 ' })).toEqual({
      code: '123456',
    });
    for (const body of [
      { code: '12345' },
      { code: '123456', email: 'student@kangwon.ac.kr' },
      {},
    ]) {
      expect(changePasswordVerificationCodeRequestSchema.safeParse(body).success).toBe(false);
    }

    expect(changePasswordWithEmailCodeRequestSchema.parse({ newPassword: 'NewPass1234' })).toEqual({
      newPassword: 'NewPass1234',
    });
    for (const body of [
      { newPassword: 'NewPass1234', currentPassword: 'OldPass1234' },
      { newPassword: 'NewPass1234', changePasswordGrant: `v1.code-1.${'g'.repeat(43)}` },
      { newPassword: 'NewPass1234', email: 'student@kangwon.ac.kr' },
      { newPassword: 'p'.repeat(129) },
    ]) {
      expect(changePasswordWithEmailCodeRequestSchema.safeParse(body).success).toBe(false);
    }
  });

  it('변경 code 확인 응답은 성공일 때 변경 grant와 만료를 함께 요구하고 다른 목적 grant 이름을 받지 않는다', () => {
    const opaqueGrant = `v1.verification-code.${'g'.repeat(43)}`;

    expect(
      verifyChangePasswordCodeTransportResponseSchema.safeParse({
        success: true,
        changePasswordGrant: opaqueGrant,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(true);
    expect(
      verifyChangePasswordCodeTransportResponseSchema.safeParse({
        success: true,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(false);
    expect(
      verifyChangePasswordCodeTransportResponseSchema.safeParse({
        success: true,
        resetGrant: opaqueGrant,
        grantExpiresInSeconds: 900,
      }).success,
    ).toBe(false);
    expect(
      verifyChangePasswordCodeTransportResponseSchema.safeParse({
        success: false,
        code: 'AUTH_VERIFICATION_CODE_INVALID',
      }).success,
    ).toBe(true);
    expect(CHANGE_PASSWORD_VERIFICATION_CODE_TTL_SECONDS).toBe(600);
  });

  it('이메일 code 변경 응답은 지금 변경 성공 모양과 자기 실패 code만 받는다', () => {
    expect(changePasswordWithEmailCodeFailureCodeSchema.options).toEqual([
      'AUTH_REAUTHENTICATION_REQUIRED',
      AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
      'AUTH_PASSWORD_POLICY_VIOLATION',
      'AUTH_PASSWORD_UNCHANGED',
      'AUTH_CHANGE_PASSWORD_THROTTLED',
      'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
    ]);
    expect(AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE).toBe(
      'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
    );
    expect(
      changePasswordWithEmailCodeResponseSchema.safeParse({
        success: true,
        accessToken: `v1.session-1.${'a'.repeat(43)}`,
        renewalToken: `v1.session-1.${'b'.repeat(43)}`,
        rememberMe: true,
      }).success,
    ).toBe(true);
    expect(
      changePasswordWithEmailCodeResponseSchema.safeParse({
        success: false,
        code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
        error: '이메일 인증을 처음부터 다시 진행해주세요.',
      }).success,
    ).toBe(true);
    expect(
      changePasswordWithEmailCodeResponseSchema.safeParse({
        success: false,
        code: 'AUTH_CURRENT_PASSWORD_INVALID',
      }).success,
    ).toBe(false);
  });

  it('password transport contract는 Argon 이전에 128자 초과 입력을 거절한다', () => {
    expect(
      resetPasswordRequestSchema.safeParse({
        newPassword: 'a'.repeat(128),
      }).success,
    ).toBe(true);
    expect(
      resetPasswordRequestSchema.safeParse({
        newPassword: 'a'.repeat(129),
      }).success,
    ).toBe(false);
  });

  it('renew session contract는 renewalToken rotation transport만 받고 JWT-like access token을 거부한다', () => {
    const opaqueAccessToken = `v1.session-1.${'a'.repeat(43)}`;
    const opaqueRenewalToken = `v1.session-1.${'b'.repeat(43)}`;

    expect(
      renewSessionRequestSchema.parse({
        renewalToken: 'v1.session-1.renewal-token',
      }),
    ).toEqual({
      renewalToken: 'v1.session-1.renewal-token',
    });

    expect(
      renewSessionRequestSchema.safeParse({
        accessToken: 'short-access-jwt',
      }).success,
    ).toBe(false);

    expect(
      renewSessionResponseSchema.parse({
        success: true,
        accessToken: opaqueAccessToken,
        renewalToken: opaqueRenewalToken,
        rememberMe: false,
      }),
    ).toMatchObject({
      success: true,
      rememberMe: false,
    });

    expect(
      loginResponseSchema.safeParse({
        success: true,
        accessToken: opaqueAccessToken,
        renewalToken: opaqueRenewalToken,
        rememberMe: true,
      }).success,
    ).toBe(true);
    expect(
      changePasswordResponseSchema.safeParse({
        success: true,
        accessToken: opaqueAccessToken,
        renewalToken: opaqueRenewalToken,
        rememberMe: true,
      }).success,
    ).toBe(true);
    expect(
      signupResponseSchema.safeParse({
        success: true,
        accessToken: opaqueAccessToken,
        renewalToken: opaqueRenewalToken,
        rememberMe: false,
        user: {
          id: 'user-1',
          email: 'student@kangwon.ac.kr',
          nickname: '테스터',
          gender: 'M',
          campus: 'CHUNCHEON',
        },
      }).success,
    ).toBe(true);
    expect(
      signupResponseSchema.safeParse({
        success: false,
        code: ['AUTH', 'ACCOUNT', 'CREATED', 'LOGIN', 'REQUIRED'].join('_'),
        error: '계정만 생성된 부분 성공',
      }).success,
    ).toBe(false);
    expect(
      changePasswordResponseSchema.safeParse({
        success: false,
        code: ['AUTH', 'PASSWORD', 'CHANGED', 'LOGIN', 'REQUIRED'].join('_'),
        error: '비밀번호만 변경된 부분 성공',
      }).success,
    ).toBe(false);
    for (const schema of [
      loginResponseSchema,
      signupResponseSchema,
      changePasswordResponseSchema,
      renewSessionResponseSchema,
    ]) {
      expect(
        schema.safeParse({
          success: true,
          accessToken: 'eyJhbGciOiJIUzI1NiJ9.payload.signature',
        }).success,
      ).toBe(false);
    }
  });

  it('logout contract는 opaque renewal token 또는 빈 body만 허용한다', () => {
    const opaqueRenewalToken = `v1.session-1.${'b'.repeat(43)}`;

    expect(logoutRequestSchema.parse({})).toEqual({});
    expect(logoutRequestSchema.parse({ renewalToken: opaqueRenewalToken })).toEqual({
      renewalToken: opaqueRenewalToken,
    });
    expect(
      logoutRequestSchema.safeParse({
        renewalToken: opaqueRenewalToken,
        userId: 'forged-user-id',
      }).success,
    ).toBe(false);
    expect(logoutRequestSchema.safeParse({ renewalToken: 'legacy-token' }).success).toBe(false);
  });

  it('signup/change-password failure contract는 stable code만 받고 token field를 거부한다', () => {
    expect(
      signupFailureResponseSchema.safeParse({
        success: false,
        code: 'AUTH_NICKNAME_ALREADY_TAKEN',
        error: '이미 사용 중인 닉네임입니다.',
      }).success,
    ).toBe(true);
    expect(
      signupFailureResponseSchema.safeParse({
        success: false,
        code: 'AUTH_UNKNOWN_SIGNUP_FAILURE',
      }).success,
    ).toBe(false);
    expect(
      signupFailureResponseSchema.safeParse({
        success: false,
        code: 'AUTH_NICKNAME_ALREADY_TAKEN',
        accessToken: `v1.session-1.${'a'.repeat(43)}`,
      }).success,
    ).toBe(false);

    expect(
      changePasswordFailureResponseSchema.safeParse({
        success: false,
        code: 'AUTH_CURRENT_PASSWORD_INVALID',
        fieldErrors: { currentPassword: '현재 비밀번호가 올바르지 않습니다.' },
      }).success,
    ).toBe(true);
    expect(
      changePasswordFailureResponseSchema.safeParse({
        success: false,
        code: 'AUTH_CURRENT_PASSWORD_INVALID',
        renewalToken: `v1.session-1.${'b'.repeat(43)}`,
      }).success,
    ).toBe(false);
  });

  it('session contract는 API 인증 실패와 browser 가용성 실패를 서로 다른 축으로 표현한다', () => {
    expect(
      apiSessionResponseSchema.parse({
        authenticated: true,
        user: {
          id: 'user-1',
          email: 'student@kangwon.ac.kr',
          nickname: '테스터',
          gender: 'M',
          campus: 'CHUNCHEON',
        },
      }),
    ).toMatchObject({ authenticated: true });
    expect(
      apiSessionResponseSchema.parse({
        authenticated: false,
        reason: 'ACCESS_EXPIRED',
      }),
    ).toEqual({
      authenticated: false,
      reason: 'ACCESS_EXPIRED',
    });

    expect(
      browserSessionResolutionSchema.parse({
        status: 'unavailable',
        code: 'AUTH_SESSION_UNAVAILABLE',
      }),
    ).toEqual({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });
    expect(
      browserSessionResolutionSchema.safeParse({
        status: 'authenticated',
      }).success,
    ).toBe(false);
    expect(
      browserSessionResolutionSchema.safeParse({
        status: 'unauthenticated',
        user: {
          id: 'must-not-leak',
          email: 'student@kangwon.ac.kr',
          nickname: '테스터',
          gender: 'M',
          campus: 'CHUNCHEON',
        },
      }).success,
    ).toBe(false);
  });

  it('renewal stale contract는 retry budget을 millisecond 단위로 요구한다', () => {
    expect(authSessionRenewalFailureCodeSchema.parse('AUTH_SESSION_RENEWAL_STALE')).toBe(
      'AUTH_SESSION_RENEWAL_STALE',
    );
    expect(
      renewSessionStaleResponseSchema.parse({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_STALE',
        retryAfterMilliseconds: 50,
      }),
    ).toEqual({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_STALE',
      retryAfterMilliseconds: 50,
    });
    expect(
      renewSessionStaleResponseSchema.safeParse({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_STALE',
      }).success,
    ).toBe(false);
  });

  it('device list는 client 종류 둘과 표시 필드만 받고 원문 사용자 에이전트를 싣지 않는다', () => {
    const device = {
      id: 'session-1',
      clientKind: 'MOBILE',
      deviceName: 'Safari · iOS',
      createdAt: '2026-12-08T00:00:00.000Z',
      lastUsedAt: '2026-12-08T00:15:00.000Z',
      current: true,
    } as const;

    expect(authSessionListResponseSchema.parse({ sessions: [device] })).toEqual({
      sessions: [device],
    });
    expect(
      authSessionListResponseSchema.safeParse({ sessions: [{ ...device, clientKind: 'DESKTOP' }] })
        .success,
    ).toBe(false);
    expect(
      authSessionListResponseSchema.safeParse({
        sessions: [{ ...device, userAgent: 'Mozilla/5.0' }],
      }).success,
    ).toBe(false);
  });

  it('다른 기기 종료의 session id는 uuid만 받는다', () => {
    expect(authSessionIdSchema.safeParse('7d1d2f0e-3b8e-4c4a-9f0e-2a6b5c4d3e21').success).toBe(
      true,
    );
    for (const id of ['not-a-session-id', '', 'v1.session-1.token']) {
      expect(authSessionIdSchema.safeParse(id).success).toBe(false);
    }
    expect(AUTH_SESSION_ID_INVALID_CODE).toBe('AUTH_SESSION_ID_INVALID');
  });

  it('다른 기기 모두 로그아웃 응답은 성공과 끝낸 기기 수(0 이상 정수)만 받는다', () => {
    for (const revokedCount of [0, 2]) {
      expect(authSessionRevokeOthersResponseSchema.parse({ success: true, revokedCount })).toEqual({
        success: true,
        revokedCount,
      });
    }
    for (const body of [
      { success: true },
      { success: false, revokedCount: 1 },
      { success: true, revokedCount: -1 },
      { success: true, revokedCount: 1.5 },
      { success: true, revokedCount: 1, sessionIds: ['session-2'] },
    ]) {
      expect(authSessionRevokeOthersResponseSchema.safeParse(body).success).toBe(false);
    }
  });

  it('session·login 응답은 재동의가 필요할 때만 reconsentRequired: true를 싣는다', () => {
    const user = {
      id: 'user-1',
      email: 'student@kangwon.ac.kr',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
    } as const;

    expect(
      apiSessionResponseSchema.parse({ authenticated: true, user, reconsentRequired: true }),
    ).toEqual({ authenticated: true, user, reconsentRequired: true });
    expect(apiSessionResponseSchema.parse({ authenticated: true, user })).toEqual({
      authenticated: true,
      user,
    });
    for (const reconsentRequired of ['yes', false]) {
      expect(
        apiSessionResponseSchema.safeParse({ authenticated: true, user, reconsentRequired })
          .success,
      ).toBe(false);
    }
    expect(
      apiSessionResponseSchema.safeParse({
        authenticated: false,
        reason: 'MISSING_TOKEN',
        reconsentRequired: true,
      }).success,
    ).toBe(false);
    const accessToken = `v1.session-1.${'a'.repeat(43)}`;
    expect(
      loginResponseSchema.parse({ success: true, accessToken, reconsentRequired: true }),
    ).toMatchObject({ reconsentRequired: true });
    expect(
      loginResponseSchema.safeParse({ success: true, accessToken, reconsentRequired: false })
        .success,
    ).toBe(false);
    expect(AUTH_RECONSENT_REQUIRED_CODE).toBe('AUTH_RECONSENT_REQUIRED');
  });

  it('베타 허용 목록 밖 주소의 가입 거절 code는 가입 실패 contract가 받는다', () => {
    expect(AUTH_SIGNUP_NOT_INVITED_CODE).toBe('AUTH_SIGNUP_NOT_INVITED');
    expect(
      signupFailureResponseSchema.safeParse({
        success: false,
        code: AUTH_SIGNUP_NOT_INVITED_CODE,
        error: '베타 기간이라 초대된 계정만 가입할 수 있어요.',
        userActionable: false,
      }).success,
    ).toBe(true);
  });

  it('정지 계정 로그인 제한 응답은 상태와 끝 시각만 싣는다', () => {
    const restricted = {
      success: false,
      code: AUTH_ACCOUNT_RESTRICTED_CODE,
      error: '이용이 제한된 계정이에요.',
      userActionable: false,
    };
    const suspendedUntil = '2026-12-31T15:00:00.000Z';

    expect(AUTH_ACCOUNT_RESTRICTED_CODE).toBe('AUTH_ACCOUNT_RESTRICTED');
    expect(
      loginResponseSchema.parse({
        ...restricted,
        restriction: { status: 'SUSPENDED', suspendedUntil },
      }),
    ).toMatchObject({ restriction: { status: 'SUSPENDED', suspendedUntil } });
    expect(
      loginResponseSchema.parse({
        ...restricted,
        restriction: { status: 'SUSPENDED', suspendedUntil: null },
      }),
    ).toMatchObject({ restriction: { status: 'SUSPENDED', suspendedUntil: null } });
    expect(
      loginResponseSchema.parse({ ...restricted, restriction: { status: 'BANNED' } }),
    ).toMatchObject({ restriction: { status: 'BANNED' } });

    // A ban has no end, the restriction carries no appeal path (the screen shows it) and the state values stay bounded.
    for (const restriction of [
      { status: 'BANNED', suspendedUntil },
      { status: 'SUSPENDED', suspendedUntil, appealPath: '/support' },
      { status: 'ACTIVE' },
      { status: 'SUSPENDED' },
      { status: 'SUSPENDED', suspendedUntil: '2026-12-31' },
    ]) {
      expect(
        loginResponseSchema.safeParse({ ...restricted, restriction }).success,
        JSON.stringify(restriction),
      ).toBe(false);
    }
  });

  it('합성 계정 거부 code는 하나다', () => {
    expect(AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE).toBe('AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED');
  });

  it('session·login·browser session 결과는 이용이 정지된 동안에만 restriction을 싣는다', () => {
    const user = {
      id: 'user-1',
      email: 'student@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      nickname: '테스터',
    };
    const restrictions = [
      { status: 'SUSPENDED', suspendedUntil: '2026-12-15T03:00:00.000Z' },
      { status: 'SUSPENDED', suspendedUntil: null },
      { status: 'BANNED' },
    ];
    const accessToken = `v1.session-1.${'a'.repeat(43)}`;

    for (const restriction of restrictions) {
      const session = { authenticated: true, user, restriction };
      expect(apiSessionResponseSchema.parse(session)).toEqual(session);
      const browser = { status: 'authenticated', user, restriction };
      expect(browserSessionResolutionSchema.parse(browser)).toEqual(browser);
      expect(loginResponseSchema.parse({ success: true, accessToken, restriction })).toMatchObject({
        success: true,
        restriction,
      });
    }
    for (const restriction of [null, { status: 'ACTIVE' }, { status: 'SUSPENDED' }]) {
      expect(
        apiSessionResponseSchema.safeParse({ authenticated: true, user, restriction }).success,
      ).toBe(false);
    }
    expect(
      apiSessionResponseSchema.safeParse({
        authenticated: false,
        reason: 'SESSION_REVOKED',
        restriction: { status: 'BANNED' },
      }).success,
    ).toBe(false);
  });

  it('browser session 결과는 인증된 회원이 재동의를 기다릴 때만 reconsentRequired: true를 싣는다', () => {
    const user = {
      id: 'user-1',
      email: 'student@kangwon.ac.kr',
      nickname: '테스터',
      gender: 'M',
      campus: 'CHUNCHEON',
    } as const;

    expect(
      browserSessionResolutionSchema.parse({
        status: 'authenticated',
        user,
        reconsentRequired: true,
      }),
    ).toEqual({ status: 'authenticated', user, reconsentRequired: true });
    expect(browserSessionResolutionSchema.parse({ status: 'authenticated', user })).toEqual({
      status: 'authenticated',
      user,
    });
    for (const reconsentRequired of [false, 'yes', null]) {
      expect(
        browserSessionResolutionSchema.safeParse({
          status: 'authenticated',
          user,
          reconsentRequired,
        }).success,
      ).toBe(false);
    }
    expect(
      browserSessionResolutionSchema.safeParse({
        status: 'unauthenticated',
        reconsentRequired: true,
      }).success,
    ).toBe(false);
    expect(
      browserSessionResolutionSchema.safeParse({
        status: 'unavailable',
        code: 'AUTH_SESSION_UNAVAILABLE',
        reconsentRequired: true,
      }).success,
    ).toBe(false);
  });
});
