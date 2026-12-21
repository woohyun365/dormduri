import { hash as argonHash } from '@node-rs/argon2';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRowsFrom } from '../../accounts/test-support/account-row.mock.js';
import { SerializableTransactionRetryExhaustedError } from '../../platform/database/serializable-transaction-retry.js';
import { changePassword, changePasswordWithEmailCode } from './change-password.command.js';

const hashPasswordForTest = (password: string) =>
  argonHash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });

describe('changePassword command', () => {
  const databaseNow = new Date('2026-04-23T00:00:00.000Z');
  const preparedSession = {
    result: {
      accessToken: 'rotated-access-token',
      renewalToken: 'rotated-renewal-token',
      sessionId: 'session-new',
    },
    persistence: {
      sessionId: 'session-new',
      userId: 'user-1',
      rememberMe: true,
    },
  };
  let currentPasswordHash: string;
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
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
  };
  const sessionService = {
    prepareSessionIssue: vi.fn(),
    appendPreparedSession: vi.fn(),
    signalSessionEnd: vi.fn(),
  };
  const securityEvents = {
    recordInTransaction: vi.fn(),
  };
  const mailOutboxWriter = {
    appendPasswordChanged: vi.fn(),
  };
  const admission = { consume: vi.fn() };
  const passwordPolicy = { evaluateNewPassword: vi.fn() };
  const metrics = {
    recordPasswordPolicyRejected: vi.fn(),
    recordSensitiveMutation: vi.fn(),
  };
  const deps = {
    prisma,
    sessionService,
    securityEvents,
    mailOutboxWriter,
    admission,
    passwordPolicy,
    metrics,
  };
  const authUser = {
    id: 'user-1',
    sessionId: 'session-1',
    gender: 'M',
    campus: 'CHUNCHEON',
  } as const;

  beforeEach(async () => {
    vi.clearAllMocks();
    currentPasswordHash = await hashPasswordForTest('OldPass1234');
    prisma.getDatabaseNow.mockResolvedValue(databaseNow);
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      passwordHash: currentPasswordHash,
      deletedAt: null,
      displayIdentity: { nickname: '테스터' },
    });
    prisma.userPasswordCredential.updateMany.mockResolvedValue({ count: 1 });
    prisma.authSession.findFirst.mockResolvedValue({ id: 'session-1', rememberMe: true });
    prisma.authSession.updateMany.mockResolvedValue({ count: 2 });
    prisma.runSerializableTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({
        userPasswordCredential: { updateMany: prisma.userPasswordCredential.updateMany },
        accountChangeEvent: prisma.accountChangeEvent,
        authSession: {
          findFirst: prisma.authSession.findFirst,
          updateMany: prisma.authSession.updateMany,
        },
      }),
    );
    sessionService.prepareSessionIssue.mockResolvedValue(preparedSession);
    sessionService.appendPreparedSession.mockResolvedValue(undefined);
    securityEvents.recordInTransaction.mockResolvedValue(undefined);
    mailOutboxWriter.appendPasswordChanged.mockResolvedValue(undefined);
    admission.consume.mockResolvedValue(null);
    passwordPolicy.evaluateNewPassword.mockReturnValue({ ok: true });
  });

  it('현재 비밀번호 확인 후 기존 세션을 revoke하고 같은 transaction의 대체 세션을 반환한다', async () => {
    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234', {
        requestIp: '127.0.0.1',
        userAgent: 'vitest',
      }),
    ).resolves.toEqual({
      success: true,
      accessToken: 'rotated-access-token',
      renewalToken: 'rotated-renewal-token',
      rememberMe: true,
    });
    expect(metrics.recordPasswordPolicyRejected).not.toHaveBeenCalled();

    const passwordUpdate = prisma.userPasswordCredential.updateMany.mock
      .calls[0]?.[0] as unknown as
      | {
          where: { userId: string; passwordHash: string; user: { deletedAt: null } };
          data: { passwordHash: string; passwordChangedAt: Date };
        }
      | undefined;
    expect(passwordUpdate?.where).toEqual({
      userId: 'user-1',
      passwordHash: currentPasswordHash,
      user: { deletedAt: null },
    });
    expect(typeof passwordUpdate?.data.passwordHash).toBe('string');
    expect(passwordUpdate?.data.passwordChangedAt).toBe(databaseNow);
    expect(prisma.accountChangeEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        type: 'PASSWORD_CHANGED',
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
    expect(sessionService.prepareSessionIssue).toHaveBeenCalledWith(
      'user-1',
      'test@kangwon.ac.kr',
      true,
      { requestIp: '127.0.0.1', userAgent: 'vitest' },
    );
    expect(sessionService.appendPreparedSession).toHaveBeenCalledWith(
      expect.anything(),
      preparedSession,
    );
    expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledWith(expect.anything(), {
      targetUserId: 'user-1',
      email: 'test@kangwon.ac.kr',
      now: databaseNow,
    });
    expect(securityEvents.recordInTransaction).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      expect.objectContaining({
        type: 'SESSION_REVOKE_ALL',
        sessionId: 'session-1',
        requestIp: '127.0.0.1',
        userAgent: 'vitest',
        metadata: { reason: 'change_password', revokedCount: 2 },
      }),
    );
    expect(securityEvents.recordInTransaction).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      expect.objectContaining({
        type: 'CHANGE_PASSWORD_SUCCEEDED',
        sessionId: 'session-new',
      }),
    );
  });

  it('transaction에서 current session의 active 상태와 rememberMe를 다시 확인한다', async () => {
    await changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234');

    expect(prisma.authSession.findFirst).toHaveBeenNthCalledWith(1, {
      where: {
        id: 'session-1',
        userId: 'user-1',
        revokedAt: null,
        expiresAt: { gt: databaseNow },
      },
      select: { rememberMe: true },
    });
    expect(prisma.authSession.findFirst).toHaveBeenNthCalledWith(2, {
      where: {
        id: 'session-1',
        userId: 'user-1',
        rememberMe: true,
        revokedAt: null,
        expiresAt: { gt: databaseNow },
      },
      select: { id: true },
    });
  });

  it('대체 session과 필수 audit은 credential transaction이 열린 동안 append한다', async () => {
    let transactionOpen = false;
    prisma.runSerializableTransaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) => {
        transactionOpen = true;
        try {
          return await callback({
            userPasswordCredential: { updateMany: prisma.userPasswordCredential.updateMany },
            accountChangeEvent: prisma.accountChangeEvent,
            authSession: {
              findFirst: prisma.authSession.findFirst,
              updateMany: prisma.authSession.updateMany,
            },
          });
        } finally {
          transactionOpen = false;
        }
      },
    );
    sessionService.appendPreparedSession.mockImplementation(() => {
      expect(transactionOpen).toBe(true);
      return Promise.resolve();
    });
    securityEvents.recordInTransaction.mockImplementation(() => {
      expect(transactionOpen).toBe(true);
      return Promise.resolve();
    });

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).resolves.toMatchObject({ success: true });
  });

  it('auth context에 session id가 없으면 user/session을 조회하지 않고 재인증을 요구한다', async () => {
    await expect(
      changePassword(
        deps as never,
        { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
        'OldPass1234',
        'NewPass1234',
      ),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    });

    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(prisma.authSession.findFirst).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
    expect(admission.consume).not.toHaveBeenCalled();
  });

  it('session admission budget이 차단되면 password hash와 login lock 변경 없이 거부한다', async () => {
    admission.consume.mockResolvedValue(587);

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
      retryAfterSeconds: 587,
    });

    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
  });

  it('transaction 재검증에서 current session이 사라지면 다른 변경 없이 재인증을 요구한다', async () => {
    prisma.authSession.findFirst
      .mockResolvedValueOnce({ id: 'session-1', rememberMe: true })
      .mockResolvedValueOnce(null);

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    });

    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
  });

  it('현재 비밀번호가 틀리면 credential/session mutation을 시작하지 않는다', async () => {
    await expect(
      changePassword(deps as never, authUser, 'WrongPass1234', 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_CURRENT_PASSWORD_INVALID',
    });

    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
  });

  it('새 비밀번호 정책 위반은 신규 hash와 credential transaction 전에 거부한다', async () => {
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'TOO_SHORT',
      message: '비밀번호는 10자 이상이어야 합니다.',
      reason: 'too_short',
    });
    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'short'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
    });

    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    expect(prisma.authSession.findFirst).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).toHaveBeenCalledWith(
      'change_password',
      'too_short',
    );
  });

  it('취약 비밀번호는 same-password verify와 credential transaction 전에 generic하게 거부한다', async () => {
    const password = 'Password1!';
    passwordPolicy.evaluateNewPassword.mockReturnValue({
      ok: false,
      code: 'COMMON_VALUE',
      message: '다른 비밀번호를 입력해 주세요.',
      reason: 'common',
    });

    const result = await changePassword(deps as never, authUser, 'OldPass1234', password);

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
    expect(metrics.recordPasswordPolicyRejected).toHaveBeenCalledWith('change_password', 'common');
  });

  it('새 비밀번호가 현재 비밀번호와 같으면 거부한다', async () => {
    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'OldPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_UNCHANGED',
    });

    expect(prisma.userPasswordCredential.updateMany).not.toHaveBeenCalled();
    expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
    expect(metrics.recordPasswordPolicyRejected).not.toHaveBeenCalled();
  });

  it('observed password hash CAS가 실패하면 revoke/session/outbox/audit 없이 재인증을 요구한다', async () => {
    prisma.userPasswordCredential.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
    expect(mailOutboxWriter.appendPasswordChanged).not.toHaveBeenCalled();
    expect(securityEvents.recordInTransaction).not.toHaveBeenCalled();
  });

  it('replacement session append 실패는 command 실패로 전파한다', async () => {
    sessionService.appendPreparedSession.mockRejectedValue(
      new Error('replacement session unavailable'),
    );

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).rejects.toThrow('replacement session unavailable');

    expect(mailOutboxWriter.appendPasswordChanged).not.toHaveBeenCalled();
    expect(securityEvents.recordInTransaction).not.toHaveBeenCalled();
    expect(metrics.recordSensitiveMutation).toHaveBeenCalledWith(
      'change_password',
      'replacement_session_failed',
    );
  });

  it('transaction이 충돌 재시도를 다 쓰면 재인증 요구로 바꾸지 않고 재시도 소진 오류를 전파한다', async () => {
    const exhausted = new SerializableTransactionRetryExhaustedError(new Error('conflict'));
    prisma.runSerializableTransaction.mockRejectedValue(exhausted);

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).rejects.toBe(exhausted);

    expect(metrics.recordSensitiveMutation.mock.calls).toEqual([['change_password', 'failed']]);
  });

  it('필수 audit append 실패는 command 실패로 전파한다', async () => {
    securityEvents.recordInTransaction.mockRejectedValue(new Error('audit unavailable'));

    await expect(
      changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234'),
    ).rejects.toThrow('audit unavailable');

    expect(sessionService.appendPreparedSession).toHaveBeenCalledTimes(1);
    expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledTimes(1);
    expect(metrics.recordSensitiveMutation).toHaveBeenCalledWith(
      'change_password',
      'audit_append_failed',
    );
  });

  it('현재 비밀번호 변경의 보안 사건에는 확인 방법을 붙이지 않는다', async () => {
    await changePassword(deps as never, authUser, 'OldPass1234', 'NewPass1234');

    const [revokeAll, succeeded] = securityEvents.recordInTransaction.mock.calls.map(
      (call) => call[1] as { type: string; metadata?: Record<string, unknown> },
    );
    expect(revokeAll).toMatchObject({ type: 'SESSION_REVOKE_ALL' });
    expect(revokeAll?.metadata).toEqual({ reason: 'change_password', revokedCount: 2 });
    expect(succeeded).toMatchObject({ type: 'CHANGE_PASSWORD_SUCCEEDED' });
    expect(succeeded).not.toHaveProperty('metadata');
  });

  describe('email-code change (AU-R157)', () => {
    const resolvedGrant = {
      id: 'code-1',
      subjectKey: 'subject-key-1',
      purpose: 'CHANGE_PASSWORD',
      eligibleUserId: 'user-1',
      tokenHash: 'grant-token-hash',
      expiresAt: new Date('2026-04-23T00:15:00.000Z'),
    } as const;
    const verificationService = {
      resolveVerificationGrant: vi.fn(),
      matchesVerificationGrantSubject: vi.fn(),
    };
    const grantConsume = vi.fn();
    const queryRawTyped = vi.fn();
    const emailDeps = { ...deps, verificationService };
    const order: string[] = [];

    beforeEach(() => {
      order.length = 0;
      userSeed.mockResolvedValue({
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        emailNormalized: 'test@kangwon.ac.kr',
        passwordHash: currentPasswordHash,
        deletedAt: null,
        displayIdentity: { nickname: '테스터' },
      });
      verificationService.resolveVerificationGrant.mockResolvedValue(resolvedGrant);
      verificationService.matchesVerificationGrantSubject.mockReturnValue(true);
      queryRawTyped.mockImplementation(() => {
        order.push('lock');
        return Promise.resolve([]);
      });
      grantConsume.mockImplementation(() => {
        order.push('consume');
        return Promise.resolve({ count: 1 });
      });
      prisma.userPasswordCredential.updateMany.mockImplementation(() => {
        order.push('password');
        return Promise.resolve({ count: 1 });
      });
      prisma.runSerializableTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
        callback({
          $queryRawTyped: queryRawTyped,
          verificationCode: { updateMany: grantConsume },
          userPasswordCredential: { updateMany: prisma.userPasswordCredential.updateMany },
          accountChangeEvent: prisma.accountChangeEvent,
          authSession: {
            findFirst: prisma.authSession.findFirst,
            updateMany: prisma.authSession.updateMany,
          },
        }),
      );
    });

    it('변경 grant를 transaction 첫 단계에서 한 번 소비하고 보안 사건 둘에 email_code를 남긴다', async () => {
      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'NewPass1234', {
          requestIp: '127.0.0.1',
          userAgent: 'vitest',
        }),
      ).resolves.toEqual({
        success: true,
        accessToken: 'rotated-access-token',
        renewalToken: 'rotated-renewal-token',
        rememberMe: true,
      });

      expect(verificationService.resolveVerificationGrant).toHaveBeenCalledWith(
        'raw-grant',
        'CHANGE_PASSWORD',
      );
      expect(verificationService.matchesVerificationGrantSubject).toHaveBeenCalledWith(
        resolvedGrant,
        'test@kangwon.ac.kr',
      );
      expect(order).toEqual(['lock', 'consume', 'password']);
      expect(grantConsume).toHaveBeenCalledWith({
        where: {
          id: 'code-1',
          purpose: 'CHANGE_PASSWORD',
          grantTokenHash: 'grant-token-hash',
          verifiedAt: { not: null },
          grantExpiresAt: { gt: databaseNow },
          consumedAt: null,
        },
        data: { consumedAt: databaseNow },
      });
      const [revokeAll, succeeded] = securityEvents.recordInTransaction.mock.calls.map(
        (call) => call[1] as { type: string; metadata?: Record<string, unknown> },
      );
      expect(revokeAll).toMatchObject({
        type: 'SESSION_REVOKE_ALL',
        metadata: { reason: 'change_password', revokedCount: 2, method: 'email_code' },
      });
      expect(succeeded).toMatchObject({
        type: 'CHANGE_PASSWORD_SUCCEEDED',
        metadata: { method: 'email_code' },
      });
      expect(mailOutboxWriter.appendPasswordChanged).toHaveBeenCalledTimes(1);
      expect(metrics.recordSensitiveMutation).toHaveBeenCalledWith('change_password', 'committed');
    });

    it.each([
      [
        'grant가 없거나 풀리지 않음',
        () => verificationService.resolveVerificationGrant.mockResolvedValue(null),
      ],
      [
        '다른 회원에게 발급된 grant',
        () =>
          verificationService.resolveVerificationGrant.mockResolvedValue({
            ...resolvedGrant,
            eligibleUserId: 'user-2',
          }),
      ],
      [
        '다른 주소로 발급된 grant',
        () => verificationService.matchesVerificationGrantSubject.mockReturnValue(false),
      ],
    ])('%s이면 변경 없이 처음부터 다시 하게 한다', async (_label, arrange) => {
      arrange();

      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'NewPass1234'),
      ).resolves.toMatchObject({
        success: false,
        code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
      });
      expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
      expect(sessionService.prepareSessionIssue).not.toHaveBeenCalled();
    });

    it('같은 grant가 이미 소비됐으면 password·session 변경 없이 처음부터 다시 하게 한다', async () => {
      grantConsume.mockImplementation(() => {
        order.push('consume');
        return Promise.resolve({ count: 0 });
      });

      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'NewPass1234'),
      ).resolves.toMatchObject({
        success: false,
        code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
      });
      expect(order).toEqual(['lock', 'consume']);
      expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
      expect(sessionService.appendPreparedSession).not.toHaveBeenCalled();
      expect(mailOutboxWriter.appendPasswordChanged).not.toHaveBeenCalled();
      expect(securityEvents.recordInTransaction).not.toHaveBeenCalled();
      expect(metrics.recordSensitiveMutation).toHaveBeenCalledWith('change_password', 'stale');
    });

    it('현재 비밀번호 변경과 같은 admission을 먼저 쓴다 (AU-R116)', async () => {
      admission.consume.mockResolvedValue(42);

      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'NewPass1234'),
      ).resolves.toMatchObject({
        success: false,
        code: 'AUTH_CHANGE_PASSWORD_THROTTLED',
        retryAfterSeconds: 42,
      });
      expect(admission.consume).toHaveBeenCalledWith('user-1', 'session-1');
      expect(verificationService.resolveVerificationGrant).not.toHaveBeenCalled();
    });

    it('대체 session 실패는 grant 소비와 함께 transaction 밖으로 전파한다', async () => {
      sessionService.appendPreparedSession.mockRejectedValue(
        new Error('replacement session unavailable'),
      );

      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'NewPass1234'),
      ).rejects.toThrow('replacement session unavailable');
      expect(order).toEqual(['lock', 'consume', 'password']);
      expect(mailOutboxWriter.appendPasswordChanged).not.toHaveBeenCalled();
    });

    it('새 비밀번호가 지금 비밀번호와 같으면 grant를 소비하지 않고 거부한다', async () => {
      await expect(
        changePasswordWithEmailCode(emailDeps as never, authUser, 'raw-grant', 'OldPass1234'),
      ).resolves.toMatchObject({ success: false, code: 'AUTH_PASSWORD_UNCHANGED' });
      expect(grantConsume).not.toHaveBeenCalled();
    });
  });
});
