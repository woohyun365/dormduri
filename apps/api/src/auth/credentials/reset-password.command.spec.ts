import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRowsFrom } from '../../accounts/test-support/account-row.mock.js';
import { hash as argonHash } from '@node-rs/argon2';
import { SerializableTransactionRetryExhaustedError } from '../../platform/database/serializable-transaction-retry.js';
import { resetPassword } from './reset-password.command.js';

const hashPasswordForTest = (password: string) =>
  argonHash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });

describe('resetPassword command', () => {
  const databaseNow = new Date('2026-04-23T00:00:00.000Z');
  const verificationGrant = `v1.code-1.${'g'.repeat(43)}`;
  const userSeed = vi.fn();
  const prisma = {
    getDatabaseNow: vi.fn(),
    runSerializableTransaction: vi.fn(),
    userAccount: {
      findUnique: accountRowsFrom(userSeed),
    },
    userPasswordCredential: {
      updateMany: vi.fn(),
    },
    accountChangeEvent: {
      create: vi.fn(),
    },
    authSession: {
      updateMany: vi.fn(),
    },
    loginAttempt: {
      deleteMany: vi.fn(),
    },
    verificationCode: {
      updateMany: vi.fn(),
    },
    $queryRawTyped: vi.fn(),
  };
  const verificationService = {
    resolveVerificationGrant: vi.fn(),
    matchesVerificationGrantSubject: vi.fn(),
  };
  const passwordPolicy = {
    evaluateNewPassword: vi.fn(),
  };
  const sessionService = {
    signalSessionEnd: vi.fn(),
  };
  const loginAttemptService = {
    clearFailuresInTransaction: vi.fn(),
  };
  const securityEvents = {
    recordInTransaction: vi.fn().mockResolvedValue(undefined),
  };
  const mailOutboxWriter = {
    appendPasswordChanged: vi.fn().mockResolvedValue(undefined),
  };
  const metrics = {
    recordPasswordPolicyRejected: vi.fn(),
  };
  const deps = {
    prisma,
    verificationService,
    passwordPolicy,
    sessionService,
    loginAttemptService,
    securityEvents,
    mailOutboxWriter,
    metrics,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    passwordPolicy.evaluateNewPassword.mockReturnValue({ ok: true });
    verificationService.matchesVerificationGrantSubject.mockReturnValue(true);
    prisma.getDatabaseNow.mockResolvedValue(databaseNow);
    prisma.userPasswordCredential.updateMany.mockResolvedValue({ count: 1 });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });
    prisma.$queryRawTyped.mockResolvedValue([{ lockAcquired: null }]);
    prisma.verificationCode.updateMany.mockResolvedValue({ count: 1 });
    prisma.runSerializableTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({
        $queryRawTyped: prisma.$queryRawTyped,
        userPasswordCredential: { updateMany: prisma.userPasswordCredential.updateMany },
        accountChangeEvent: prisma.accountChangeEvent,
        authSession: { updateMany: prisma.authSession.updateMany },
        loginAttempt: { deleteMany: prisma.loginAttempt.deleteMany },
        verificationCode: { updateMany: prisma.verificationCode.updateMany },
      }),
    );
  });

  it('유효한 reset grant가 없으면 user 조회와 password hash 작업 전에 중단한다', async () => {
    verificationService.resolveVerificationGrant.mockResolvedValue(null);

    await expect(resetPassword(deps as never, null, 'NewPass1234')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_RESET_RESTART_REQUIRED',
    });

    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('비밀번호 정책 위반은 verify/hash와 reset transaction 전에 거부한다', async () => {
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'TOO_SHORT',
      message: '비밀번호는 10자 이상이어야 합니다.',
      reason: 'too_short',
    });
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: 'invalid-hash-must-not-be-verified',
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });

    await expect(resetPassword(deps as never, verificationGrant, 'short')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
    });

    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).toHaveBeenCalledWith(
      'reset_password',
      'too_short',
    );
  });

  it('취약 비밀번호는 same-password verify와 reset transaction 전에 generic하게 거부한다', async () => {
    const password = 'Password1!';
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: 'invalid-hash-must-not-be-verified',
      deletedAt: null,
      emailVerifiedAt: databaseNow,
      displayIdentity: { nickname: '테스터' },
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'COMMON_VALUE',
      message: '다른 비밀번호를 입력해 주세요.',
      reason: 'common',
    });

    const result = await resetPassword(deps as never, verificationGrant, password);

    expect(result).toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
      fieldErrors: {
        newPassword: '다른 비밀번호를 입력해 주세요.',
      },
    });
    expect(JSON.stringify(result)).not.toContain(password);
    expect(passwordPolicy.evaluateNewPassword).toHaveBeenCalledWith(password, {
      email: 'test@kangwon.ac.kr',
      nickname: '테스터',
    });
    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).toHaveBeenCalledWith('reset_password', 'common');
  });

  it('verified proof consume, password update, session revoke를 serializable transaction으로 처리한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });

    await expect(
      resetPassword(deps as never, verificationGrant, 'NewPass1234', {
        requestIp: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).resolves.toEqual({ success: true });

    expect(prisma.runSerializableTransaction).toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).not.toHaveBeenCalled();
    expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(prisma.verificationCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-1',
        purpose: 'RESET_PASSWORD',
        grantTokenHash: 'a'.repeat(64),
        verifiedAt: { not: null },
        grantExpiresAt: { gt: databaseNow },
        consumedAt: null,
      },
      data: { consumedAt: databaseNow },
    });
    const updateUserCalls = prisma.userPasswordCredential.updateMany.mock.calls as unknown as Array<
      [
        {
          where: {
            userId: string;
            passwordHash: string;
            user: { emailNormalized: string; deletedAt: null; emailVerifiedAt: { not: null } };
          };
          data: { passwordHash: unknown; passwordChangedAt: Date };
        },
      ]
    >;
    const updateUserCall = updateUserCalls[0]?.[0];
    expect(updateUserCall?.where).toEqual({
      userId: 'user-1',
      passwordHash: currentPasswordHash,
      user: {
        emailNormalized: 'test@kangwon.ac.kr',
        deletedAt: null,
        emailVerifiedAt: { not: null },
      },
    });
    expect(typeof updateUserCall?.data.passwordHash).toBe('string');
    expect(updateUserCall?.data.passwordChangedAt).toBe(databaseNow);
    expect(prisma.accountChangeEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        type: 'PASSWORD_RESET',
        actorType: 'USER',
        actorUserId: 'user-1',
        reason: null,
      },
      select: { id: true },
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: databaseNow },
    });
    expect(sessionService.signalSessionEnd).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ accountChangeEvent: prisma.accountChangeEvent }),
      'user-1',
    );
    expect(loginAttemptService.clearFailuresInTransaction).toHaveBeenCalledTimes(1);
    const clearFailureCalls = loginAttemptService.clearFailuresInTransaction.mock
      .calls as unknown as Array<[{ loginAttempt: { deleteMany: unknown } }, string]>;
    const clearFailureCall = clearFailureCalls[0];
    expect(clearFailureCall?.[0].loginAttempt.deleteMany).toBe(prisma.loginAttempt.deleteMany);
    expect(clearFailureCall?.[1]).toBe('test@kangwon.ac.kr');
    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'SESSION_REVOKE_ALL',
        targetUserId: 'user-1',
        emailNormalized: 'test@kangwon.ac.kr',
        requestIp: '127.0.0.1',
        userAgent: 'jest',
        metadata: { reason: 'reset_password', revokedCount: 1 },
      }),
    );
    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'PASSWORD_RESET_SUCCEEDED',
        targetUserId: 'user-1',
        emailNormalized: 'test@kangwon.ac.kr',
        metadata: { loginAttemptState: 'cleared' },
      }),
    );
    expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledWith(expect.anything(), {
      targetUserId: 'user-1',
      email: 'test@kangwon.ac.kr',
      now: databaseNow,
    });
  });

  it('새 비밀번호가 현재 비밀번호와 같으면 grant 소비와 password update 전에 거부한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('SamePass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });

    await expect(
      resetPassword(deps as never, verificationGrant, 'SamePass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_UNCHANGED',
      fieldErrors: {
        newPassword: '현재 비밀번호와 동일한 비밀번호는 사용할 수 없습니다.',
      },
    });

    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).not.toHaveBeenCalled();
  });

  it('credential 변경 감사 이력과 보안 알림 outbox를 password transaction에 append한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });

    await resetPassword(deps as never, verificationGrant, 'NewPass1234');

    expect(securityEvents.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: 'PASSWORD_RESET_SUCCEEDED',
        targetUserId: 'user-1',
      }),
    );
    expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledTimes(1);
  });

  it('reset verification proof가 먼저 소비되면 reset restart required를 반환한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    prisma.verificationCode.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      resetPassword(deps as never, verificationGrant, 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_RESET_RESTART_REQUIRED',
    });

    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('transaction 진입 뒤 user password hash가 바뀌면 stale reset으로 수렴한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    prisma.userPasswordCredential.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      resetPassword(deps as never, verificationGrant, 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_RESET_RESTART_REQUIRED',
    });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(loginAttemptService.clearFailuresInTransaction).not.toHaveBeenCalled();
    expect(securityEvents.recordInTransaction).not.toHaveBeenCalled();
    expect(mailOutboxWriter.appendPasswordChanged).not.toHaveBeenCalled();
  });

  it('transaction이 충돌 재시도를 다 쓰면 재설정 재시작으로 바꾸지 않고 재시도 소진 오류를 전파한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    const exhausted = new SerializableTransactionRetryExhaustedError(new Error('conflict'));
    prisma.runSerializableTransaction.mockRejectedValueOnce(exhausted);

    await expect(resetPassword(deps as never, verificationGrant, 'NewPass1234')).rejects.toBe(
      exhausted,
    );
  });

  it('audit 또는 outbox append 실패는 reset transaction 실패로 전파한다', async () => {
    const currentPasswordHash = await hashPasswordForTest('OldPass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      emailNormalized: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:reset-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    mailOutboxWriter.appendPasswordChanged.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(resetPassword(deps as never, verificationGrant, 'NewPass1234')).rejects.toThrow(
      'outbox unavailable',
    );

    expect(securityEvents.recordInTransaction).toHaveBeenCalledTimes(2);
    expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledTimes(1);
  });

  it('삭제/미인증 계정도 reset restart required로 중립 처리하고 세션을 건드리지 않는다', async () => {
    for (const user of [
      {
        id: 'user-deleted',
        email: 'deleted@kangwon.ac.kr',
        emailNormalized: 'deleted@kangwon.ac.kr',
        passwordHash: 'hash',
        deletedAt: new Date('2026-05-12T00:00:00.000Z'),
        emailVerifiedAt: databaseNow,
      },
      {
        id: 'user-unverified',
        email: 'unverified@kangwon.ac.kr',
        emailNormalized: 'unverified@kangwon.ac.kr',
        passwordHash: 'hash',
        deletedAt: null,
        emailVerifiedAt: null,
      },
    ]) {
      vi.clearAllMocks();
      userSeed.mockResolvedValue(user);
      verificationService.resolveVerificationGrant.mockResolvedValue({
        id: 'code-1',
        subjectKey: 'v1:reset-subject',
        purpose: 'RESET_PASSWORD',
        eligibleUserId: user.id,
        tokenHash: 'a'.repeat(64),
      });

      await expect(
        resetPassword(deps as never, verificationGrant, 'NewPass1234'),
      ).resolves.toMatchObject({
        success: false,
        code: 'AUTH_RESET_RESTART_REQUIRED',
      });

      expect(verificationService.resolveVerificationGrant).toHaveBeenCalledWith(
        verificationGrant,
        'RESET_PASSWORD',
      );
      expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
      expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
      expect(loginAttemptService.clearFailuresInTransaction).not.toHaveBeenCalled();
    }
  });

  it('grant에 귀속된 user와 email subject가 다르면 password를 변경하지 않는다', async () => {
    verificationService.resolveVerificationGrant.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:owner-subject',
      purpose: 'RESET_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'a'.repeat(64),
    });
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'other@kangwon.ac.kr',
      emailNormalized: 'other@kangwon.ac.kr',
      passwordHash: 'hash',
      deletedAt: null,
      emailVerifiedAt: databaseNow,
    });
    verificationService.matchesVerificationGrantSubject.mockReturnValue(false);

    await expect(
      resetPassword(deps as never, verificationGrant, 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_RESET_RESTART_REQUIRED',
    });

    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
  });
});
