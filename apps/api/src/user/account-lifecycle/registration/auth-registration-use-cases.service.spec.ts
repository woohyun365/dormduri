import { UNKNOWN_ENTRY_SOURCE } from '@repo/product-metrics-contract';
import { LegalDocumentKind } from '@repo/legal-contract';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPasswordHasher } from '../../auth/application/auth-password-hasher.service.js';
import { AuthRegistrationUseCases } from './auth-registration-use-cases.service.js';
import { publishedLegalVersionRows } from '#compliance/legal/test-support/published-legal-version-rows.js';
import { accountRowsFrom } from '../../accounts/test-support/account-row.mock.js';

describe('AuthRegistrationUseCases', () => {
  const databaseNow = new Date('2026-04-23T00:00:00.000Z');
  const userCreate = vi.fn();
  const prisma = {
    getDatabaseNow: vi.fn(),
    runReadCommittedTransaction: vi.fn(),
    userAccount: {
      findUnique: vi.fn(),
      create: accountRowsFrom(userCreate),
    },
    accountChangeEvent: {
      create: vi.fn(),
    },
    userDisplayIdentity: {
      findUnique: vi.fn(),
    },
    collegeMaster: {
      findFirst: vi.fn(),
    },
    verificationCode: {
      updateMany: vi.fn(),
    },
    legalDocumentVersion: {
      findMany: vi.fn(),
    },
    legalAcceptanceRecord: {
      createMany: vi.fn(),
    },
    $queryRawTyped: vi.fn(),
  };
  const verificationService = {
    resolveVerificationGrant: vi.fn(),
    matchesVerificationGrantSubject: vi.fn(),
    isSignupAdmitted: vi.fn().mockReturnValue(true),
  };
  const sessionService = {
    prepareSessionIssue: vi.fn(),
    appendPreparedSession: vi.fn(),
  };
  const nicknamePolicy = { validate: vi.fn() };
  const passwordPolicy = { evaluateNewPassword: vi.fn() };
  const signupNicknameValidationQuery = { execute: vi.fn() };
  const signupSubmissionAdmission = { consume: vi.fn() };
  const securityEvents = { recordInTransaction: vi.fn() };
  const rejoin = { carryOverTx: vi.fn() };
  const signupSources = { record: vi.fn() };
  const useCases = new AuthRegistrationUseCases(
    prisma as never,
    verificationService as never,
    sessionService as never,
    passwordPolicy,
    new AuthPasswordHasher(),
    nicknamePolicy as never,
    signupNicknameValidationQuery as never,
    signupSubmissionAdmission as never,
    securityEvents as never,
    rejoin as never,
    signupSources as never,
  );
  const input = {
    email: 'test@kangwon.ac.kr',
    password: 'pass123456',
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

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(databaseNow);
    prisma.userAccount.findUnique.mockResolvedValue(null);
    prisma.userDisplayIdentity.findUnique.mockResolvedValue(null);
    prisma.collegeMaster.findFirst.mockResolvedValue({ code: 'CHUNCHEON_IT' });
    prisma.$queryRawTyped.mockResolvedValue([{ id: 'code-1' }]);
    prisma.verificationCode.updateMany.mockResolvedValue({ count: 1 });
    prisma.legalDocumentVersion.findMany.mockImplementation(
      publishedLegalVersionRows(
        (kind) =>
          ({
            [LegalDocumentKind.TERMS_OF_SERVICE]: input.legalAcceptances.termsVersionId,
            [LegalDocumentKind.PRIVACY_POLICY]: input.legalAcceptances.privacyPolicyVersionIdShown,
            [LegalDocumentKind.PERSONAL_DATA_COLLECTION_USE_CONSENT]:
              input.legalAcceptances.personalDataConsentVersionId,
            [LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE]: input.legalAcceptances.ageNoticeVersionId,
          })[kind],
      ),
    );
    prisma.legalAcceptanceRecord.createMany.mockResolvedValue({ count: 4 });
    prisma.runReadCommittedTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({
        $queryRawTyped: prisma.$queryRawTyped,
        collegeMaster: { findFirst: prisma.collegeMaster.findFirst },
        userAccount: { create: prisma.userAccount.create },
        accountChangeEvent: prisma.accountChangeEvent,
        verificationCode: { updateMany: prisma.verificationCode.updateMany },
        legalDocumentVersion: { findMany: prisma.legalDocumentVersion.findMany },
        legalAcceptanceRecord: { createMany: prisma.legalAcceptanceRecord.createMany },
        registrationBlock: { findFirst: vi.fn().mockResolvedValue(null) },
      }),
    );
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:signup-subject',
      purpose: 'SIGNUP',
      eligibleUserId: null,
      tokenHash: 'a'.repeat(64),
      expiresAt: new Date('2026-04-23T00:15:00.000Z'),
    });
    verificationService.matchesVerificationGrantSubject.mockReturnValue(true);
    nicknamePolicy.validate.mockResolvedValue({
      ok: true,
      value: '테스터',
      normalized: '테스터',
      script: 'HANGUL',
    });
    passwordPolicy.evaluateNewPassword.mockReturnValue({ ok: true });
    signupSubmissionAdmission.consume.mockResolvedValue(null);
    sessionService.prepareSessionIssue.mockResolvedValue({
      result: {
        accessToken: 'access-token',
        renewalToken: 'renewal-token',
        sessionId: 'session-1',
      },
      persistence: { sessionId: 'session-1' },
    });
    sessionService.appendPreparedSession.mockResolvedValue(undefined);
    securityEvents.recordInTransaction.mockResolvedValue(undefined);
  });

  it('validateSignupNickname은 전용 query로 nickname과 grant를 위임한다', async () => {
    signupNicknameValidationQuery.execute.mockResolvedValue({
      success: true,
      nickname: '테스터',
    });

    await expect(useCases.validateSignupNickname('테스터', 'signup-grant')).resolves.toEqual({
      success: true,
      nickname: '테스터',
    });

    expect(signupNicknameValidationQuery.execute).toHaveBeenCalledWith('테스터', 'signup-grant');
  });

  it('signup은 slice-local command dependencies를 조립해 session issue 결과를 반환한다', async () => {
    const requestContext = { requestIp: '127.0.0.1', userAgent: 'vitest' };
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
    });
    await expect(useCases.signup(input, null, requestContext)).resolves.toMatchObject({
      success: true,
      accessToken: 'access-token',
      renewalToken: 'renewal-token',
      rememberMe: false,
      user: { id: 'user-1', nickname: '테스터' },
    });

    expect(nicknamePolicy.validate).toHaveBeenCalledWith(input.nickname);
    expect(sessionService.prepareSessionIssue).toHaveBeenCalledWith(
      expect.any(String),
      'test@kangwon.ac.kr',
      false,
      requestContext,
    );
    expect(sessionService.appendPreparedSession).toHaveBeenCalledTimes(1);
    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'ACCOUNT_SIGNUP_SUCCEEDED',
        requestIp: '127.0.0.1',
        userAgent: 'vitest',
      }),
    );
  });

  it('가입이 끝난 뒤에만 그 회원의 가입 경로를 넘기고, 받지 못한 경로는 알 수 없음이다', async () => {
    const requestContext = { requestIp: '127.0.0.1', userAgent: 'vitest' };
    const source = { channel: 'SEARCH', entryPage: 'NOTICE', linkId: null } as const;
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
    });

    await useCases.signup(input, null, requestContext, source);
    await useCases.signup(input, null, requestContext);
    prisma.runReadCommittedTransaction.mockRejectedValue(new Error('commit failed'));
    await expect(useCases.signup(input, null, requestContext, source)).rejects.toThrow();

    expect(signupSources.record.mock.calls).toEqual([
      [{ userId: 'user-1', source }],
      [{ userId: 'user-1', source: UNKNOWN_ENTRY_SOURCE }],
    ]);
  });
});
