import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthVerificationUseCases } from './auth-verification-use-cases.service.js';

describe('AuthVerificationUseCases', () => {
  const verificationService = {
    maybeSendSignupCode: vi.fn(),
    maybeSendResetCode: vi.fn(),
    verifyEmailCode: vi.fn(),
    verifyResetCode: vi.fn(),
    maybeSendChangePasswordCode: vi.fn(),
    verifyChangePasswordCode: vi.fn(),
  };
  const verificationEligibilityQuery = {
    signupUserExists: vi.fn(),
    signupBlocked: vi.fn().mockResolvedValue(false),
    passwordResetEligible: vi.fn(),
    findPasswordResetEligibleUserId: vi.fn(),
    findChangePasswordEmail: vi.fn(),
  };
  const useCases = new AuthVerificationUseCases(
    verificationService as never,
    verificationEligibilityQuery as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invalid KNU signup email은 eligibility/service 조회 없이 실패한다', async () => {
    await expect(useCases.sendSignupCode('test@example.com', '127.0.0.1')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_INVALID_EMAIL_FORMAT',
    });

    expect(verificationEligibilityQuery.signupUserExists).not.toHaveBeenCalled();
    expect(verificationService.maybeSendSignupCode).not.toHaveBeenCalled();
  });

  it('signup/reset code request는 eligibility query 결과를 verification service로 넘긴다', async () => {
    verificationEligibilityQuery.signupUserExists.mockResolvedValueOnce(true);
    verificationEligibilityQuery.passwordResetEligible.mockResolvedValueOnce(false);
    verificationService.maybeSendSignupCode.mockResolvedValueOnce({ success: true });
    verificationService.maybeSendResetCode.mockResolvedValueOnce({ success: true });

    await expect(useCases.sendSignupCode('TEST@kangwon.ac.kr', '127.0.0.1')).resolves.toEqual({
      success: true,
    });
    await expect(useCases.sendResetCode('RESET@kangwon.ac.kr', '127.0.0.1')).resolves.toEqual({
      success: true,
    });

    expect(verificationService.maybeSendSignupCode).toHaveBeenCalledWith(
      'test@kangwon.ac.kr',
      true,
      '127.0.0.1',
    );
    expect(verificationService.maybeSendResetCode).toHaveBeenCalledWith(
      'reset@kangwon.ac.kr',
      false,
      '127.0.0.1',
    );
  });

  it('재가입이 제한된 이메일의 signup code request는 이미 가입된 이메일처럼 넘긴다', async () => {
    verificationEligibilityQuery.signupUserExists.mockResolvedValueOnce(false);
    verificationEligibilityQuery.signupBlocked.mockResolvedValueOnce(true);
    verificationService.maybeSendSignupCode.mockResolvedValueOnce({ success: true });

    await expect(useCases.sendSignupCode('TEST@kangwon.ac.kr', '127.0.0.1')).resolves.toEqual({
      success: true,
    });

    expect(verificationEligibilityQuery.signupBlocked).toHaveBeenCalledWith('test@kangwon.ac.kr');
    expect(verificationService.maybeSendSignupCode).toHaveBeenCalledWith(
      'test@kangwon.ac.kr',
      true,
      '127.0.0.1',
    );
  });

  it('verifyResetCode는 reset-eligible 계정이 아니면 neutral invalid-code로 fail-closed 한다', async () => {
    verificationEligibilityQuery.findPasswordResetEligibleUserId.mockResolvedValueOnce(null);

    await expect(
      useCases.verifyResetCode('missing@kangwon.ac.kr', '123456'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_VERIFICATION_CODE_INVALID',
    });

    expect(verificationService.verifyResetCode).not.toHaveBeenCalled();
  });

  it('verify methods는 request context가 있을 때만 context argument를 전달한다', async () => {
    verificationEligibilityQuery.findPasswordResetEligibleUserId.mockResolvedValue('user-1');
    verificationService.verifyEmailCode.mockResolvedValue({ success: true });
    verificationService.verifyResetCode.mockResolvedValue({ success: true });

    await expect(useCases.verifyEmailCode('test@kangwon.ac.kr', '123456')).resolves.toEqual({
      success: true,
    });
    await expect(
      useCases.verifyResetCode('test@kangwon.ac.kr', '123456', {
        requestIp: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).resolves.toEqual({ success: true });

    expect(verificationService.verifyEmailCode).toHaveBeenCalledWith(
      'test@kangwon.ac.kr',
      '123456',
    );
    expect(verificationService.verifyResetCode).toHaveBeenCalledWith(
      'test@kangwon.ac.kr',
      '123456',
      'user-1',
      { requestIp: '127.0.0.1', userAgent: 'jest' },
    );
  });

  describe('email-code password change (AU-R157)', () => {
    const member = { id: 'user-1', accountKind: 'MEMBER' } as never;
    const context = { requestIp: '127.0.0.1', userAgent: 'vitest' };

    it('변경 code는 session 계정의 확인된 주소로만 보낸다', async () => {
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValueOnce(
        'member@kangwon.ac.kr',
      );
      verificationService.maybeSendChangePasswordCode.mockResolvedValueOnce({ success: true });

      await expect(useCases.sendChangePasswordCode(member, context)).resolves.toEqual({
        success: true,
      });

      expect(verificationEligibilityQuery.findChangePasswordEmail).toHaveBeenCalledWith('user-1');
      expect(verificationService.maybeSendChangePasswordCode).toHaveBeenCalledWith(
        'member@kangwon.ac.kr',
        context,
      );
    });

    it('쓸 주소가 없는 session은 code 없이 다시 로그인하게 한다', async () => {
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValueOnce(null);

      await expect(useCases.sendChangePasswordCode(member, context)).resolves.toMatchObject({
        success: false,
        code: 'AUTH_REAUTHENTICATION_REQUIRED',
      });
      expect(verificationService.maybeSendChangePasswordCode).not.toHaveBeenCalled();
    });

    it('변경 code 확인은 session 계정 id를 grant 대상으로 넘긴다', async () => {
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValueOnce(
        'member@kangwon.ac.kr',
      );
      verificationService.verifyChangePasswordCode.mockResolvedValueOnce({
        success: true,
        changePasswordGrant: 'grant-1',
        grantExpiresInSeconds: 900,
      });

      await expect(useCases.verifyChangePasswordCode(member, '123456', context)).resolves.toEqual({
        success: true,
        changePasswordGrant: 'grant-1',
        grantExpiresInSeconds: 900,
      });
      expect(verificationService.verifyChangePasswordCode).toHaveBeenCalledWith(
        'member@kangwon.ac.kr',
        '123456',
        'user-1',
        context,
      );
    });

    it('쓸 주소가 없는 session의 code 확인은 중립 invalid-code로 닫는다', async () => {
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValueOnce(null);

      await expect(
        useCases.verifyChangePasswordCode(member, '123456', context),
      ).resolves.toMatchObject({ success: false, code: 'AUTH_VERIFICATION_CODE_INVALID' });
      expect(verificationService.verifyChangePasswordCode).not.toHaveBeenCalled();
    });
  });

  describe('product journey counter (D-PO7)', () => {
    const journeyMetrics = { recordSignupStep: vi.fn(), recordPasswordChangeStep: vi.fn() };
    const journeyUseCases = new AuthVerificationUseCases(
      verificationService as never,
      verificationEligibilityQuery as never,
      journeyMetrics as never,
    );

    it('가입 code 발송 요청이 성공 응답이면 code 발송 단계를 센다', async () => {
      verificationEligibilityQuery.signupUserExists.mockResolvedValueOnce(false);
      verificationService.maybeSendSignupCode.mockResolvedValueOnce({ success: true });

      await journeyUseCases.sendSignupCode('test@kangwon.ac.kr', '127.0.0.1');

      expect(journeyMetrics.recordSignupStep).toHaveBeenCalledTimes(1);
      expect(journeyMetrics.recordSignupStep).toHaveBeenCalledWith('code_send');
    });

    it('가입 code 확인이 성공하면 code 확인 단계를 센다', async () => {
      verificationService.verifyEmailCode.mockResolvedValueOnce({ success: true });

      await journeyUseCases.verifyEmailCode('test@kangwon.ac.kr', '123456');

      expect(journeyMetrics.recordSignupStep).toHaveBeenCalledTimes(1);
      expect(journeyMetrics.recordSignupStep).toHaveBeenCalledWith('code_verify');
    });

    it('실패한 가입 code 발송·확인과 비밀번호 재설정 code는 세지 않는다', async () => {
      await journeyUseCases.sendSignupCode('test@example.com', '127.0.0.1');
      verificationEligibilityQuery.signupUserExists.mockResolvedValueOnce(false);
      verificationService.maybeSendSignupCode.mockResolvedValueOnce({ success: false });
      await journeyUseCases.sendSignupCode('test@kangwon.ac.kr', '127.0.0.1');
      verificationService.verifyEmailCode.mockResolvedValueOnce({ success: false });
      await journeyUseCases.verifyEmailCode('test@kangwon.ac.kr', '000000');
      verificationEligibilityQuery.passwordResetEligible.mockResolvedValueOnce(true);
      verificationService.maybeSendResetCode.mockResolvedValueOnce({ success: true });
      await journeyUseCases.sendResetCode('test@kangwon.ac.kr', '127.0.0.1');

      expect(journeyMetrics.recordSignupStep).not.toHaveBeenCalled();
    });

    it('비밀번호 변경 code 발송·확인이 성공하면 변경 여정의 두 단계를 계정 종류와 센다', async () => {
      const member = { id: 'user-1', accountKind: 'MEMBER' } as never;
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValue(
        'member@kangwon.ac.kr',
      );
      verificationService.maybeSendChangePasswordCode.mockResolvedValueOnce({ success: true });
      verificationService.verifyChangePasswordCode.mockResolvedValueOnce({
        success: true,
        changePasswordGrant: 'grant-1',
        grantExpiresInSeconds: 900,
      });

      await journeyUseCases.sendChangePasswordCode(member);
      await journeyUseCases.verifyChangePasswordCode(member, '123456');

      expect(journeyMetrics.recordPasswordChangeStep.mock.calls).toEqual([
        ['code_send', 'MEMBER'],
        ['code_verify', 'MEMBER'],
      ]);
      expect(journeyMetrics.recordSignupStep).not.toHaveBeenCalled();
    });

    it('실패한 비밀번호 변경 code 발송·확인은 세지 않는다', async () => {
      const member = { id: 'user-1', accountKind: 'MEMBER' } as never;
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValueOnce(null);
      await journeyUseCases.sendChangePasswordCode(member);
      verificationEligibilityQuery.findChangePasswordEmail.mockResolvedValue(
        'member@kangwon.ac.kr',
      );
      verificationService.maybeSendChangePasswordCode.mockResolvedValueOnce({ success: false });
      await journeyUseCases.sendChangePasswordCode(member);
      verificationService.verifyChangePasswordCode.mockResolvedValueOnce({ success: false });
      await journeyUseCases.verifyChangePasswordCode(member, '000000');

      expect(journeyMetrics.recordPasswordChangeStep).not.toHaveBeenCalled();
    });
  });
});
