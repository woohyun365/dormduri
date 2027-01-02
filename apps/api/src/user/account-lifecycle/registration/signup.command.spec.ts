import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRowsFrom } from '../../accounts/test-support/account-row.mock.js';
import { LegalDocumentKind } from '@repo/legal-contract';
import { parseDisplayIdentityNickname } from '@repo/account-contract';
import { DisplayIdentityNicknamePolicyError } from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import { SerializableTransactionRetryExhaustedError } from '#platform/database/serializable-transaction-retry.js';
import { signup } from './signup.command.js';
import { publishedLegalVersionRows } from '#compliance/legal/test-support/published-legal-version-rows.js';

// Stands in for auth's password hash capacity rejection; the signup command reads it only through the
// auth hash port (AuthPasswordHasher maps the real error, covered by its own spec).
class PasswordHashCapacityUnavailable extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('password hash capacity unavailable');
  }
}

const activeLegalDocumentIds: Record<LegalDocumentKind, string> = {
  [LegalDocumentKind.TERMS_OF_SERVICE]: 'terms-of-service-2026-06-22',
  [LegalDocumentKind.PRIVACY_POLICY]: 'privacy-policy-2026-06-22',
  [LegalDocumentKind.PERSONAL_DATA_COLLECTION_USE_CONSENT]:
    'personal-data-collection-use-consent-2026-06-22',
  [LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE]: 'age-14-or-above-notice-2026-06-22',
};

describe('signup command', () => {
  const databaseNow = new Date('2026-04-23T00:00:00.000Z');
  const userCreate = vi.fn();
  const prisma = {
    getDatabaseNow: vi.fn(),
    runReadCommittedTransaction: vi.fn(),
    userAccount: {
      create: accountRowsFrom(userCreate),
      findUnique: vi.fn(),
    },
    accountChangeEvent: {
      create: vi.fn(),
    },
    collegeMaster: {
      findFirst: vi.fn(),
    },
    legalDocumentVersion: {
      findMany: vi.fn(),
    },
    legalAcceptanceRecord: {
      createMany: vi.fn(),
    },
    verificationCode: {
      updateMany: vi.fn(),
    },
    registrationBlock: {
      findFirst: vi.fn(),
    },
    $queryRawTyped: vi.fn(),
  };
  const verificationService = {
    resolveVerificationGrant: vi.fn(),
    matchesVerificationGrantSubject: vi.fn(),
    wasVerificationGrantIssuedFor: vi.fn(),
    isSignupAdmitted: vi.fn(),
  };
  const sessionService = {
    prepareSessionIssue: vi.fn(),
    appendPreparedSession: vi.fn(),
  };
  const submissionAdmission = { consume: vi.fn() };
  const passwordPolicy = { evaluateNewPassword: vi.fn() };
  const securityEvents = { recordInTransaction: vi.fn() };
  const credentialMetrics = {
    recordPasswordPolicyRejected: vi.fn(),
    recordSensitiveMutation: vi.fn(),
  };
  const registrationMetrics = {
    recordFinalAdmission: vi.fn(),
    recordPasswordHash: vi.fn(),
  };
  const nicknamePolicy = {
    validate: vi.fn(),
  };
  const passwordHasher = {
    hashSignupPassword: vi.fn(),
    capacityUnavailableRetryAfterSeconds: vi.fn((error: unknown) =>
      error instanceof PasswordHashCapacityUnavailable ? error.retryAfterSeconds : null,
    ),
  };
  const rejoin = { carryOverTx: vi.fn() };
  const deps = {
    prisma,
    verificationService,
    sessionService,
    passwordPolicy,
    passwordHasher,
    nicknamePolicy,
    submissionAdmission,
    securityEvents,
    rejoin,
    credentialMetrics,
    registrationMetrics,
  };
  const resolvedGrant = {
    id: 'code-1',
    subjectKey: 'v1:signup-subject',
    purpose: 'SIGNUP',
    eligibleUserId: null,
    tokenHash: 'a'.repeat(64),
    expiresAt: new Date('2026-04-23T00:15:00.000Z'),
  } as const;
  const verificationGrant = `v1.code-1.${'g'.repeat(43)}`;
  const input = {
    email: 'test@kangwon.ac.kr',
    password: 'pass123456',
    nickname: '테스터',
    gender: 'M',
    campus: 'CHUNCHEON',
    collegeCode: 'CHUNCHEON_IT',
    birthYear: 2002,
    legalAcceptances: {
      termsVersionId: activeLegalDocumentIds.TERMS_OF_SERVICE,
      personalDataConsentVersionId: activeLegalDocumentIds.PERSONAL_DATA_COLLECTION_USE_CONSENT,
      ageNoticeVersionId: activeLegalDocumentIds.AGE_14_OR_ABOVE_NOTICE,
      privacyPolicyVersionIdShown: activeLegalDocumentIds.PRIVACY_POLICY,
    },
  } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(databaseNow);
    prisma.collegeMaster.findFirst.mockResolvedValue({ code: 'CHUNCHEON_IT' });
    prisma.legalDocumentVersion.findMany.mockImplementation(
      publishedLegalVersionRows((kind) => activeLegalDocumentIds[kind]),
    );
    prisma.legalAcceptanceRecord.createMany.mockResolvedValue({ count: 4 });
    prisma.$queryRawTyped.mockResolvedValue([{ id: 'code-1' }]);
    prisma.verificationCode.updateMany.mockResolvedValue({ count: 1 });
    prisma.registrationBlock.findFirst.mockResolvedValue(null);
    prisma.runReadCommittedTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({
        $queryRawTyped: prisma.$queryRawTyped,
        collegeMaster: { findFirst: prisma.collegeMaster.findFirst },
        userAccount: { create: prisma.userAccount.create },
        accountChangeEvent: prisma.accountChangeEvent,
        legalDocumentVersion: { findMany: prisma.legalDocumentVersion.findMany },
        legalAcceptanceRecord: { createMany: prisma.legalAcceptanceRecord.createMany },
        verificationCode: { updateMany: prisma.verificationCode.updateMany },
        registrationBlock: prisma.registrationBlock,
      }),
    );
    verificationService.resolveVerificationGrant.mockResolvedValue(resolvedGrant);
    verificationService.matchesVerificationGrantSubject.mockReturnValue(true);
    verificationService.isSignupAdmitted.mockReturnValue(true);
    nicknamePolicy.validate.mockImplementation((nickname: string) => {
      const parsed = parseDisplayIdentityNickname(nickname);
      if (!parsed.ok) {
        throw new DisplayIdentityNicknamePolicyError('INVALID_FORMAT', parsed.message);
      }
      return Promise.resolve(parsed);
    });
    passwordHasher.hashSignupPassword.mockResolvedValue('hashed-password');
    passwordPolicy.evaluateNewPassword.mockReturnValue({ ok: true });
    submissionAdmission.consume.mockResolvedValue(null);
    sessionService.prepareSessionIssue.mockImplementation((userId: string) =>
      Promise.resolve({
        result: {
          accessToken: 'token',
          renewalToken: 'renewal-token',
          sessionId: 'session-1',
        },
        persistence: {
          sessionId: 'session-1',
          userId,
          rememberMe: false,
        },
      }),
    );
    sessionService.appendPreparedSession.mockResolvedValue(undefined);
    securityEvents.recordInTransaction.mockResolvedValue(undefined);
  });

  it('베타 허용 목록 밖 주소는 grant를 보기 전에 가입 거절 code로 막는다', async () => {
    verificationService.isSignupAdmitted.mockReturnValue(false);

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_NOT_INVITED',
      userActionable: false,
    });
    expect(verificationService.isSignupAdmitted).toHaveBeenCalledWith(input.email.toLowerCase());
    expect(verificationService.resolveVerificationGrant).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
  });

  it('signup grant의 email subject가 입력 email과 다르면 가입 검증 전에 거부한다', async () => {
    verificationService.matchesVerificationGrantSubject.mockReturnValue(false);

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
    });

    expect(nicknamePolicy.validate).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
  });

  it('그 메일로 인증됐지만 이미 쓰였거나 밀린 grant이고 계정이 있으면 가입됨으로 답한다', async () => {
    verificationService.resolveVerificationGrant.mockResolvedValue(null);
    verificationService.wasVerificationGrantIssuedFor.mockResolvedValue(true);
    prisma.userAccount.findUnique.mockResolvedValue({ id: 'user-1' });

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
    });

    expect(verificationService.wasVerificationGrantIssuedFor).toHaveBeenCalledWith(
      verificationGrant,
      'SIGNUP',
      'test@kangwon.ac.kr',
    );
    expect(prisma.userAccount.findUnique).toHaveBeenCalledWith({
      where: { emailNormalized: 'test@kangwon.ac.kr' },
      select: { id: true },
    });
    expect(submissionAdmission.consume).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
  });

  it.each([
    { name: '그 메일 계정이 없으면', issuedFor: true, user: null },
    { name: '그 메일로 인증된 grant가 아니면', issuedFor: false, user: { id: 'user-1' } },
  ])('쓸 수 없는 grant는 $name 인증을 다시 요구한다', async ({ issuedFor, user }) => {
    verificationService.resolveVerificationGrant.mockResolvedValue(null);
    verificationService.wasVerificationGrantIssuedFor.mockResolvedValue(issuedFor);
    prisma.userAccount.findUnique.mockResolvedValue(user);

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
    });
    if (!issuedFor) {
      expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    }
  });

  it('쓸 수 있지만 다른 메일의 grant는 계정 존재를 보지 않고 인증을 다시 요구한다', async () => {
    verificationService.resolveVerificationGrant.mockResolvedValue(resolvedGrant);
    verificationService.matchesVerificationGrantSubject.mockReturnValue(false);
    prisma.userAccount.findUnique.mockResolvedValue({ id: 'user-1' });

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
    });
    expect(verificationService.wasVerificationGrantIssuedFor).not.toHaveBeenCalled();
    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
  });

  it('campus와 college code 조합이 catalog와 다르면 가입 검증 전에 거부한다', async () => {
    await expect(
      signup(
        deps as never,
        {
          ...input,
          campus: 'SAMCHEOK',
        },
        verificationGrant,
      ),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE',
      fieldErrors: {
        collegeCode: '선택한 캠퍼스의 단과대를 다시 선택해 주세요.',
      },
    });

    expect(nicknamePolicy.validate).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
  });

  it('비밀번호 정책 위반은 hash와 signup transaction 전에 거부한다', async () => {
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'TOO_SHORT',
      message: '비밀번호는 10자 이상이어야 합니다.',
      reason: 'too_short',
    });

    await expect(
      signup(
        deps as never,
        {
          ...input,
          password: 'short',
        },
        verificationGrant,
      ),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
    });

    expect(passwordHasher.hashSignupPassword).not.toHaveBeenCalled();
    expect(nicknamePolicy.validate).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
    expect(credentialMetrics.recordPasswordPolicyRejected).toHaveBeenCalledWith(
      'signup',
      'too_short',
    );
  });

  it('password hash capacity 초과는 transaction을 열지 않고 bounded retry로 반환한다', async () => {
    passwordHasher.hashSignupPassword.mockRejectedValueOnce(new PasswordHashCapacityUnavailable(2));

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      retryAfterSeconds: 2,
    });
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
    expect(credentialMetrics.recordPasswordPolicyRejected).not.toHaveBeenCalled();
  });

  it('취약 비밀번호는 nickname policy와 hash 전에 generic하게 거부한다', async () => {
    const password = 'Password1!';
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'COMMON_VALUE',
      message: '다른 비밀번호를 입력해 주세요.',
      reason: 'common',
    });

    const result = await signup(
      deps as never,
      {
        ...input,
        password,
      },
      verificationGrant,
    );

    expect(result).toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
      fieldErrors: {
        password: '다른 비밀번호를 입력해 주세요.',
      },
    });
    expect(JSON.stringify(result)).not.toContain(password);
    expect(passwordPolicy.evaluateNewPassword).toHaveBeenCalledWith(password, {
      email: 'test@kangwon.ac.kr',
      nickname: '테스터',
    });
    expect(nicknamePolicy.validate).not.toHaveBeenCalled();
    expect(passwordHasher.hashSignupPassword).not.toHaveBeenCalled();
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
    expect(credentialMetrics.recordPasswordPolicyRejected).toHaveBeenCalledWith('signup', 'common');
  });

  it('transaction 시점에 active college가 아니면 계정을 생성하지 않는다', async () => {
    prisma.collegeMaster.findFirst.mockResolvedValue(null);

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE',
    });

    expect(prisma.collegeMaster.findFirst).toHaveBeenCalledWith({
      where: {
        code: 'CHUNCHEON_IT',
        campusCode: 'CHUNCHEON',
        isActive: true,
      },
      select: { code: true },
    });
    expect(prisma.userAccount.create).not.toHaveBeenCalled();
    expect(prisma.verificationCode.updateMany).toHaveBeenCalledTimes(1);
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('display identity policy로 nickname을 검증하고 실패 시 DB mutation을 시작하지 않는다', async () => {
    nicknamePolicy.validate.mockRejectedValue(
      new DisplayIdentityNicknamePolicyError(
        'MODERATION_REJECTED',
        '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
      ),
    );

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_VALIDATION_FAILED',
      fieldErrors: { nickname: '닉네임에 사용할 수 없는 단어가 포함되어 있어요.' },
    });

    expect(nicknamePolicy.validate).toHaveBeenCalledWith(input.nickname);
    expect(prisma.runReadCommittedTransaction).not.toHaveBeenCalled();
    expect(prisma.legalDocumentVersion.findMany).not.toHaveBeenCalled();
    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
  });

  it('검증 완료된 최신 signup code를 소비하고 legal acceptance 4건과 세션 발급 결과를 반환한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: '테스터',
      },
      academicIdentity: {
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2002,
      },
    });
    const result = await signup(deps as never, input, verificationGrant);

    expect(nicknamePolicy.validate).toHaveBeenCalledWith('테스터');
    expect(prisma.runReadCommittedTransaction).toHaveBeenCalled();
    expect(prisma.legalDocumentVersion.findMany).toHaveBeenCalledTimes(4);
    expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(1);
    const createUserCalls = prisma.userAccount.create.mock.calls as unknown as Array<
      [
        {
          data: {
            emailVerifiedAt: Date;
            passwordCredential: { create: { passwordHash: string } };
            profileBasics: { create: { gender: string; campus: string } };
            displayIdentity: { create: { nickname: string; nicknameNormalized: string } };
            academicIdentity: { create: { collegeCode: string; birthYear: number } };
          };
        },
      ]
    >;
    const createUserCall = createUserCalls[0]?.[0];
    expect(createUserCall?.data.emailVerifiedAt).toBe(databaseNow);
    expect(createUserCall?.data.passwordCredential.create).toEqual({
      passwordHash: 'hashed-password',
    });
    expect(createUserCall?.data.profileBasics.create).toEqual({
      gender: 'M',
      campus: 'CHUNCHEON',
    });
    expect(prisma.accountChangeEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        type: 'ACCOUNT_CREATED',
        actorType: 'USER',
        actorUserId: 'user-1',
        reason: null,
      },
      select: { id: true },
    });
    expect(createUserCall?.data.displayIdentity.create).toEqual({
      nickname: '테스터',
      nicknameNormalized: '테스터',
    });
    expect(createUserCall?.data.academicIdentity.create).toEqual({
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2002,
    });
    const legalAcceptanceCalls = prisma.legalAcceptanceRecord.createMany.mock
      .calls as unknown as Array<
      [
        {
          data: Array<{
            userId: string;
            documentVersionId: string;
            kind: LegalDocumentKind;
            action: 'AGREE' | 'SHOW';
            acceptedAt: Date;
            source: 'SIGNUP';
          }>;
        },
      ]
    >;
    expect(legalAcceptanceCalls[0]?.[0].data).toEqual([
      {
        userId: 'user-1',
        documentVersionId: activeLegalDocumentIds.TERMS_OF_SERVICE,
        kind: LegalDocumentKind.TERMS_OF_SERVICE,
        action: 'AGREE',
        acceptedAt: databaseNow,
        source: 'SIGNUP',
      },
      {
        userId: 'user-1',
        documentVersionId: activeLegalDocumentIds.PERSONAL_DATA_COLLECTION_USE_CONSENT,
        kind: LegalDocumentKind.PERSONAL_DATA_COLLECTION_USE_CONSENT,
        action: 'AGREE',
        acceptedAt: databaseNow,
        source: 'SIGNUP',
      },
      {
        userId: 'user-1',
        documentVersionId: activeLegalDocumentIds.AGE_14_OR_ABOVE_NOTICE,
        kind: LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE,
        action: 'AGREE',
        acceptedAt: databaseNow,
        source: 'SIGNUP',
      },
      {
        userId: 'user-1',
        documentVersionId: activeLegalDocumentIds.PRIVACY_POLICY,
        kind: LegalDocumentKind.PRIVACY_POLICY,
        action: 'SHOW',
        acceptedAt: databaseNow,
        source: 'SIGNUP',
      },
    ]);
    expect(sessionService.prepareSessionIssue).toHaveBeenCalledWith(
      expect.any(String),
      'test@kangwon.ac.kr',
      false,
      {},
    );
    expect(sessionService.appendPreparedSession).toHaveBeenCalledTimes(1);
    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'ACCOUNT_SIGNUP_SUCCEEDED',
        actorUserId: 'user-1',
        targetUserId: 'user-1',
        sessionId: 'session-1',
        emailNormalized: 'test@kangwon.ac.kr',
      }),
    );
    expect(rejoin.carryOverTx).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      userId: 'user-1',
      email: 'test@kangwon.ac.kr',
      now: databaseNow,
    });
    expect(result).toMatchObject({
      success: true,
      accessToken: 'token',
      renewalToken: 'renewal-token',
      rememberMe: false,
      user: {
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        nickname: '테스터',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });
  });

  it('signup 최초 session은 account와 같은 transaction에서 생성한다', async () => {
    let transactionOpen = false;
    prisma.runReadCommittedTransaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => {
        transactionOpen = true;
        try {
          return await callback({
            $queryRawTyped: prisma.$queryRawTyped,
            collegeMaster: { findFirst: prisma.collegeMaster.findFirst },
            userAccount: { create: prisma.userAccount.create },
            registrationBlock: prisma.registrationBlock,
            accountChangeEvent: prisma.accountChangeEvent,
            legalDocumentVersion: { findMany: prisma.legalDocumentVersion.findMany },
            legalAcceptanceRecord: { createMany: prisma.legalAcceptanceRecord.createMany },
            verificationCode: { updateMany: prisma.verificationCode.updateMany },
          });
        } finally {
          transactionOpen = false;
        }
      },
    );
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
    });
    sessionService.appendPreparedSession.mockImplementation(() => {
      expect(transactionOpen).toBe(true);
      return Promise.resolve();
    });

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: true,
      accessToken: 'token',
    });
  });

  it('signup transaction은 account insert보다 grant purpose lock과 consume을 먼저 수행한다', async () => {
    const mutationOrder: string[] = [];
    prisma.$queryRawTyped.mockImplementation(() => {
      mutationOrder.push('grant-lock');
      return Promise.resolve([{ id: 'code-1' }]);
    });
    prisma.verificationCode.updateMany.mockImplementation(() => {
      mutationOrder.push('grant-consume');
      return Promise.resolve({ count: 1 });
    });
    userCreate.mockImplementation(() => {
      mutationOrder.push('account-insert');
      return Promise.resolve({
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        gender: 'M',
        campus: 'CHUNCHEON',
        displayIdentity: { nickname: '테스터' },
        academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
      });
    });
    await signup(deps as never, input, verificationGrant);

    expect(mutationOrder).toEqual(['grant-lock', 'grant-consume', 'account-insert']);
  });

  it('같은 active signup grant의 반복 제출은 Argon hash 전에 제한한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
    });
    submissionAdmission.consume.mockImplementation(() =>
      Promise.resolve(submissionAdmission.consume.mock.calls.length > 5 ? 600 : null),
    );

    const results = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      results.push(await signup(deps as never, input, verificationGrant));
    }

    expect(passwordHasher.hashSignupPassword).toHaveBeenCalledTimes(5);
    expect(results.at(-1)).toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_SUBMISSION_THROTTLED',
    });
  });

  it('회원가입 write에는 shared parser의 NFKC display value와 lowercase key를 사용한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: 'NiceGuy',
      },
      academicIdentity: {
        collegeCode: 'CHUNCHEON_IT',
        birthYear: 2002,
      },
    });
    await signup(
      deps as never,
      {
        ...input,
        nickname: '  ＮiceＧuy  ',
      },
      verificationGrant,
    );

    const createUserCall = prisma.userAccount.create.mock.calls[0]?.[0] as
      | {
          data: {
            displayIdentity: { create: { nickname: string; nicknameNormalized: string } };
          };
        }
      | undefined;
    expect(createUserCall?.data.displayIdentity.create).toEqual({
      nickname: 'NiceGuy',
      nicknameNormalized: 'niceguy',
    });
  });

  it('active legal document version이 바뀌면 계정 생성 전에 stale failure를 반환한다', async () => {
    await expect(
      signup(
        deps as never,
        {
          ...input,
          legalAcceptances: {
            ...input.legalAcceptances,
            termsVersionId: 'old-terms-document-id',
          },
        },
        verificationGrant,
      ),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_LEGAL_ACCEPTANCE_STALE',
      fieldErrors: {
        legalAcceptances:
          '약관 또는 개인정보 동의 내용이 변경되었습니다. 화면을 새로고침한 뒤 다시 확인해주세요.',
      },
    });

    expect(prisma.legalDocumentVersion.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.userAccount.create).not.toHaveBeenCalled();
    expect(prisma.verificationCode.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('signup verification proof가 동시 소모됐고 그 메일 계정이 없으면 계정 생성 대신 verification required를 반환한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: '테스터',
      },
    });
    prisma.verificationCode.updateMany.mockResolvedValueOnce({ count: 0 });
    verificationService.wasVerificationGrantIssuedFor.mockResolvedValue(true);
    prisma.userAccount.findUnique.mockResolvedValue(null);

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
    });

    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('같은 grant의 동시 제출이 먼저 소모해 그 메일 계정을 만들었으면 늦은 제출은 가입됨으로 답한다', async () => {
    prisma.verificationCode.updateMany.mockResolvedValueOnce({ count: 0 });
    verificationService.wasVerificationGrantIssuedFor.mockResolvedValue(true);
    prisma.userAccount.findUnique.mockResolvedValue({ id: 'user-1' });

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
    });

    expect(verificationService.wasVerificationGrantIssuedFor).toHaveBeenCalledWith(
      verificationGrant,
      'SIGNUP',
      'test@kangwon.ac.kr',
    );
    expect(prisma.userAccount.create).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('재가입이 제한된 이메일의 가입은 transaction 전체를 되돌리고 가입됨으로 답한다', async () => {
    prisma.registrationBlock.findFirst.mockResolvedValue({ id: 'block-1' });

    await expect(signup(deps as never, input, verificationGrant)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_EMAIL_ALREADY_REGISTERED',
    });

    await expect(prisma.runReadCommittedTransaction.mock.results[0]?.value).rejects.toThrow();
    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('signup transaction에서 profile basics가 생성되지 않으면 account change event와 acceptance 저장, 세션 발급을 중단한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      profileBasics: null,
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
    });

    await expect(signup(deps as never, input, verificationGrant)).rejects.toThrow(
      '[AuthSignupOwner] user profile basics row is required',
    );

    expect(prisma.accountChangeEvent.create).not.toHaveBeenCalled();
    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('signup transaction에서 display identity가 생성되지 않으면 verification consume과 acceptance 저장, 세션 발급을 중단한다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: null,
    });

    await expect(signup(deps as never, input, verificationGrant)).rejects.toThrow(
      '[AuthSignupOwner] user display identity row is required',
    );

    expect(prisma.runReadCommittedTransaction).toHaveBeenCalled();
    expect(prisma.verificationCode.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.legalAcceptanceRecord.createMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('legal acceptance 저장 실패 시 세션을 발급하지 않는다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: '테스터',
      },
    });
    prisma.legalAcceptanceRecord.createMany.mockRejectedValue(
      new Error('legal acceptance persistence failed'),
    );

    await expect(signup(deps as never, input, verificationGrant)).rejects.toThrow(
      'legal acceptance persistence failed',
    );

    expect(prisma.legalAcceptanceRecord.createMany).toHaveBeenCalledTimes(1);
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('transaction 내부 session append 실패는 가입 전체를 실패시킨다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
    });
    sessionService.appendPreparedSession.mockRejectedValue(new Error('session store unavailable'));

    await expect(signup(deps as never, input, verificationGrant)).rejects.toThrow(
      'session store unavailable',
    );

    expect(prisma.runReadCommittedTransaction).toHaveBeenCalledTimes(1);
    expect(sessionService.appendPreparedSession).toHaveBeenCalledTimes(1);
    expect(securityEvents.recordInTransaction).not.toHaveBeenCalled();
  });

  it('transaction이 충돌 재시도를 다 쓰면 가입 실패 응답으로 바꾸지 않고 재시도 소진 오류를 전파한다', async () => {
    const exhausted = new SerializableTransactionRetryExhaustedError(new Error('conflict'));
    prisma.runReadCommittedTransaction.mockRejectedValue(exhausted);

    await expect(signup(deps as never, input, verificationGrant)).rejects.toBe(exhausted);

    expect(credentialMetrics.recordSensitiveMutation.mock.calls).toEqual([['signup', 'failed']]);
  });

  it('필수 signup audit append 실패는 가입 transaction을 실패시킨다', async () => {
    userCreate.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
      academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2002 },
    });
    securityEvents.recordInTransaction.mockRejectedValue(
      new Error('signup audit persistence failed'),
    );

    await expect(
      signup(deps as never, input, verificationGrant, {
        requestIp: '203.0.113.10',
        userAgent: 'vitest',
      }),
    ).rejects.toThrow('signup audit persistence failed');

    expect(sessionService.appendPreparedSession).toHaveBeenCalledTimes(1);
    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'ACCOUNT_SIGNUP_SUCCEEDED',
        requestIp: '203.0.113.10',
        userAgent: 'vitest',
      }),
    );
  });
});
