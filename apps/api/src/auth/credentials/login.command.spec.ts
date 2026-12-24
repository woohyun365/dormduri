import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountRowsFrom } from '../../accounts/test-support/account-row.mock.js';
import { hash as argonHash } from '@node-rs/argon2';
import { login } from './login.command.js';
import { verifyPasswordHash } from './password-hashing/password-hash.js';
import type { AuthSecurityEventInput } from '../security-events/auth-security-event.types.js';
import { PasswordHashCapacityUnavailableError } from './password-hashing/password-hash-admission.service.js';

const hashPasswordForTest = (password: string) =>
  argonHash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });

describe('login command', () => {
  const userSeed = vi.fn();
  const prisma = {
    userAccount: {
      findUnique: accountRowsFrom(userSeed),
    },
    getDatabaseNow: vi.fn<() => Promise<Date>>(),
  };
  const loginAttemptService = {
    getActiveLock: vi.fn(),
    clearFailures: vi.fn(),
    recordLoginFailure: vi.fn(),
  };
  const sessionService = {
    issueAuthResult: vi.fn(),
  };
  const loginMetrics = {
    recordAttempt: vi.fn(),
  };
  const passwordHashPolicy = {
    verifyLoginPassword: vi.fn(),
    verifyUnavailableLogin: vi.fn(),
  };
  const securityEvents = {
    recordSafely: vi
      .fn<(arg0: AuthSecurityEventInput) => Promise<void>>()
      .mockResolvedValue(undefined),
  };

  const deps = {
    prisma,
    loginAttemptService,
    loginMetrics,
    passwordHashPolicy,
    sessionService,
    securityEvents,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    loginAttemptService.getActiveLock.mockResolvedValue(null);
    loginAttemptService.recordLoginFailure.mockResolvedValue({
      success: false,
      error: '이메일 또는 비밀번호가 올바르지 않습니다.',
      code: 'AUTH_INVALID_CREDENTIALS',
      userActionable: true,
    });
    passwordHashPolicy.verifyUnavailableLogin.mockResolvedValue(undefined);
    passwordHashPolicy.verifyLoginPassword.mockImplementation(
      (passwordHash: string, password: string) => verifyPasswordHash(passwordHash, password),
    );
  });

  it('존재하지 않는 계정 login은 로그인 실패 기록 서비스로 위임한다', async () => {
    userSeed.mockResolvedValue(null);

    await expect(login(deps as never, 'missing@kangwon.ac.kr', 'pw', false)).resolves.toEqual({
      success: false,
      error: '이메일 또는 비밀번호가 올바르지 않습니다.',
      code: 'AUTH_INVALID_CREDENTIALS',
      userActionable: true,
    });

    expect(loginAttemptService.recordLoginFailure).toHaveBeenCalledWith('missing@kangwon.ac.kr');
    expect(passwordHashPolicy.verifyUnavailableLogin).toHaveBeenCalledWith('pw');
    expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('invalid');
    expect(sessionService.issueAuthResult).not.toHaveBeenCalled();
  });

  it('존재하지 않는 계정도 고정 dummy password hash를 검증한다', async () => {
    userSeed.mockResolvedValue(null);

    await login(deps as never, 'missing@kangwon.ac.kr', 'WrongPass1234', false);

    expect(passwordHashPolicy.verifyUnavailableLogin).toHaveBeenCalledWith('WrongPass1234');
  });

  it('password verify capacity 초과는 login failure count를 늘리지 않는다', async () => {
    userSeed.mockResolvedValue(null);
    passwordHashPolicy.verifyUnavailableLogin.mockRejectedValueOnce(
      new PasswordHashCapacityUnavailableError(2),
    );

    await expect(
      login(deps as never, 'missing@kangwon.ac.kr', 'Password1234', false),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE',
      retryAfterSeconds: 2,
    });
    expect(loginAttemptService.recordLoginFailure).not.toHaveBeenCalled();
    expect(sessionService.issueAuthResult).not.toHaveBeenCalled();
  });

  it('삭제 처리된 계정 login은 실패 기록으로 위임하고 세션을 발급하지 않는다', async () => {
    userSeed.mockResolvedValue({
      id: 'user-deleted',
      email: 'deleted@kangwon.ac.kr',
      passwordHash: 'deleted-password-hash',
      deletedAt: new Date('2026-05-12T00:00:00.000Z'),
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: '탈퇴한 사용자',
      },
    });

    await expect(login(deps as never, 'deleted@kangwon.ac.kr', 'Pass1234', false)).resolves.toEqual(
      {
        success: false,
        error: '이메일 또는 비밀번호가 올바르지 않습니다.',
        code: 'AUTH_INVALID_CREDENTIALS',
        userActionable: true,
      },
    );

    expect(loginAttemptService.recordLoginFailure).toHaveBeenCalledWith('deleted@kangwon.ac.kr');
    expect(passwordHashPolicy.verifyUnavailableLogin).toHaveBeenCalledWith('Pass1234');
    expect(loginAttemptService.clearFailures).not.toHaveBeenCalled();
    expect(sessionService.issueAuthResult).not.toHaveBeenCalled();
  });

  it('활성 잠금이 있으면 login은 즉시 잠금 응답을 반환한다', async () => {
    loginAttemptService.getActiveLock.mockResolvedValue({
      success: false,
      error: '반복된 로그인 실패로 계정이 잠겼어요.',
      code: 'AUTH_LOGIN_LOCKED',
      userActionable: false,
      locked: true,
      remainingSeconds: 120,
    });

    await expect(
      login(deps as never, 'test@kangwon.ac.kr', 'pass1234', false),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_LOGIN_LOCKED',
      locked: true,
      remainingSeconds: 120,
    });

    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(passwordHashPolicy.verifyUnavailableLogin).not.toHaveBeenCalled();
    expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('locked');
  });

  it('display identity가 없는 계정 login은 인증 성공으로 보지 않고 실패 횟수를 기록한다', async () => {
    const passwordHash = await hashPasswordForTest('Pass1234');
    userSeed.mockResolvedValue({
      id: 'user-missing-identity',
      email: 'missing-identity@kangwon.ac.kr',
      passwordHash,
      deletedAt: null,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: null,
    });

    await expect(
      login(deps as never, 'missing-identity@kangwon.ac.kr', 'Pass1234', false),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
    });

    expect(sessionService.issueAuthResult).not.toHaveBeenCalled();
    expect(passwordHashPolicy.verifyUnavailableLogin).toHaveBeenCalledWith('Pass1234');
    expect(loginAttemptService.recordLoginFailure).toHaveBeenCalledWith(
      'missing-identity@kangwon.ac.kr',
    );
    expect(loginAttemptService.clearFailures).not.toHaveBeenCalled();
  });

  it('정상 login은 failure를 clear하고 세션을 발급하며 success event를 남긴다', async () => {
    const passwordHash = await hashPasswordForTest('Pass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      passwordHash,
      deletedAt: null,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: {
        nickname: '테스터',
      },
    });
    sessionService.issueAuthResult.mockResolvedValue({
      accessToken: 'token',
      renewalToken: 'renewal-token',
      sessionId: 'session-1',
    });

    await expect(
      login(deps as never, 'test@kangwon.ac.kr', 'Pass1234', true, {
        requestIp: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).resolves.toMatchObject({
      success: true,
      accessToken: 'token',
      renewalToken: 'renewal-token',
      user: {
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        nickname: '테스터',
      },
    });

    expect(loginAttemptService.clearFailures).toHaveBeenCalledWith('test@kangwon.ac.kr');
    expect(sessionService.issueAuthResult).toHaveBeenCalledWith(
      'user-1',
      'test@kangwon.ac.kr',
      true,
      { requestIp: '127.0.0.1', userAgent: 'jest' },
    );
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'LOGIN_SUCCESS',
        actorUserId: 'user-1',
        targetUserId: 'user-1',
        sessionId: 'session-1',
        emailNormalized: 'test@kangwon.ac.kr',
        requestIp: '127.0.0.1',
        userAgent: 'jest',
        metadata: { rememberMe: true },
      }),
    );
    expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('success');
  });

  it('기존 계정 login은 신규 비밀번호 blocklist를 재강제하지 않는다', async () => {
    const passwordHash = await hashPasswordForTest('Password1!');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      passwordHash,
      deletedAt: null,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
    });
    sessionService.issueAuthResult.mockResolvedValue({
      accessToken: 'token',
      renewalToken: 'renewal-token',
      sessionId: 'session-1',
    });

    await expect(
      login(deps as never, 'test@kangwon.ac.kr', 'Password1!', false),
    ).resolves.toMatchObject({ success: true });

    expect(passwordHashPolicy.verifyLoginPassword).toHaveBeenCalledWith(passwordHash, 'Password1!');
  });

  it('ASCII 외 문자나 공백이 있는 login 입력은 account lookup과 Argon 전에 거절한다', async () => {
    await expect(
      login(deps as never, 'test@kangwon.ac.kr', 'Password 한글2026', false),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
    });

    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(passwordHashPolicy.verifyLoginPassword).not.toHaveBeenCalled();
    expect(passwordHashPolicy.verifyUnavailableLogin).not.toHaveBeenCalled();
  });

  it('기존 계정의 잘못된 비밀번호는 real hash를 검증하고 invalid metric을 남긴다', async () => {
    const passwordHash = await hashPasswordForTest('Pass1234');
    userSeed.mockResolvedValue({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      passwordHash,
      deletedAt: null,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
    });

    await expect(
      login(deps as never, 'test@kangwon.ac.kr', 'WrongPass1234', false),
    ).resolves.toMatchObject({
      success: false,
      code: 'AUTH_INVALID_CREDENTIALS',
    });

    expect(passwordHashPolicy.verifyLoginPassword).toHaveBeenCalledWith(
      passwordHash,
      'WrongPass1234',
    );
    expect(passwordHashPolicy.verifyUnavailableLogin).not.toHaveBeenCalled();
    expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('invalid');
  });
  describe('restricted accounts (D-AST14)', () => {
    const databaseNow = new Date('2026-12-12T03:00:00.000Z');
    const restrictedSeed = async (status: string, suspendedUntil: Date | null) => ({
      id: 'user-restricted',
      email: 'restricted@kangwon.ac.kr',
      passwordHash: await hashPasswordForTest('Pass1234'),
      deletedAt: null,
      status,
      suspendedUntil,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '정지회원' },
    });

    beforeEach(() => {
      prisma.getDatabaseNow.mockResolvedValue(databaseNow);
      sessionService.issueAuthResult.mockResolvedValue({
        accessToken: 'token',
        renewalToken: 'renewal-token',
        sessionId: 'session-1',
      });
    });

    it('answers the right password with the restriction, clears failures and issues no session', async () => {
      const suspendedUntil = new Date('2026-12-15T03:00:00.000Z');
      userSeed.mockResolvedValue(await restrictedSeed('SUSPENDED', suspendedUntil));

      await expect(
        login(deps as never, 'restricted@kangwon.ac.kr', 'Pass1234', false, {
          requestIp: '127.0.0.1',
          userAgent: 'vitest',
        }),
      ).resolves.toEqual({
        success: false,
        error: '이용이 제한된 계정이에요.',
        code: 'AUTH_ACCOUNT_RESTRICTED',
        userActionable: false,
        restriction: { status: 'SUSPENDED', suspendedUntil: '2026-12-15T03:00:00.000Z' },
      });

      expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(1);
      expect(loginAttemptService.clearFailures).toHaveBeenCalledWith('restricted@kangwon.ac.kr');
      expect(loginAttemptService.recordLoginFailure).not.toHaveBeenCalled();
      expect(sessionService.issueAuthResult).not.toHaveBeenCalled();
      expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('restricted');
      expect(securityEvents.recordSafely).toHaveBeenCalledWith({
        type: 'LOGIN_FAILURE',
        severity: 'WARNING',
        actorUserId: 'user-restricted',
        targetUserId: 'user-restricted',
        emailNormalized: 'restricted@kangwon.ac.kr',
        requestIp: '127.0.0.1',
        userAgent: 'vitest',
        metadata: {
          metricName: 'auth.login.failure',
          reason: 'account_restricted',
          accountStatus: 'SUSPENDED',
        },
      });
    });

    it('opens a session that carries the restriction for a client that takes one (AU-R164)', async () => {
      const suspendedUntil = new Date('2026-12-15T03:00:00.000Z');
      userSeed.mockResolvedValue(await restrictedSeed('SUSPENDED', suspendedUntil));

      await expect(
        login(deps as never, 'restricted@kangwon.ac.kr', 'Pass1234', false, {
          requestIp: '127.0.0.1',
          userAgent: 'vitest',
          acceptsRestrictedSession: true,
        }),
      ).resolves.toMatchObject({
        success: true,
        accessToken: 'token',
        restriction: { status: 'SUSPENDED', suspendedUntil: '2026-12-15T03:00:00.000Z' },
      });

      expect(sessionService.issueAuthResult).toHaveBeenCalledTimes(1);
      expect(loginMetrics.recordAttempt).toHaveBeenCalledExactlyOnceWith('restricted');
      expect(securityEvents.recordSafely).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          type: 'LOGIN_SUCCESS',
          metadata: { rememberMe: false, accountStatus: 'SUSPENDED' },
        }),
      );
    });

    it('answers a ban without an end time whatever end time the row carries', async () => {
      userSeed.mockResolvedValue(
        await restrictedSeed('BANNED', new Date('2026-12-15T03:00:00.000Z')),
      );

      await expect(
        login(deps as never, 'restricted@kangwon.ac.kr', 'Pass1234', false),
      ).resolves.toMatchObject({
        code: 'AUTH_ACCOUNT_RESTRICTED',
        restriction: { status: 'BANNED' },
      });
    });

    it('answers a wrong password on a restricted account as on any account', async () => {
      userSeed.mockResolvedValue(await restrictedSeed('SUSPENDED', null));

      await expect(
        login(deps as never, 'restricted@kangwon.ac.kr', 'WrongPass1234', false),
      ).resolves.toEqual({
        success: false,
        error: '이메일 또는 비밀번호가 올바르지 않습니다.',
        code: 'AUTH_INVALID_CREDENTIALS',
        userActionable: true,
      });
      expect(loginAttemptService.recordLoginFailure).toHaveBeenCalledWith(
        'restricted@kangwon.ac.kr',
      );
      expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('invalid');
      expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
    });

    it('signs in once the suspension end time is reached by the database clock', async () => {
      userSeed.mockResolvedValue(await restrictedSeed('SUSPENDED', databaseNow));

      await expect(
        login(deps as never, 'restricted@kangwon.ac.kr', 'Pass1234', false),
      ).resolves.toMatchObject({ success: true, accessToken: 'token' });
      expect(loginMetrics.recordAttempt).toHaveBeenCalledWith('success');
    });
  });

  describe('product journey counter (D-PO7)', () => {
    const journeyMetrics = { recordLoginResult: vi.fn() };
    const journeyDeps = { ...deps, journeyMetrics };
    const memberSeed = async (kind = 'MEMBER') => ({
      id: 'user-1',
      email: 'test@kangwon.ac.kr',
      passwordHash: await hashPasswordForTest('Pass1234'),
      deletedAt: null,
      kind,
      gender: 'M',
      campus: 'CHUNCHEON',
      displayIdentity: { nickname: '테스터' },
    });

    beforeEach(() => {
      sessionService.issueAuthResult.mockResolvedValue({
        accessToken: 'token',
        renewalToken: 'renewal-token',
        sessionId: 'session-1',
      });
    });

    it('passes the account kind with a successful login', async () => {
      userSeed.mockResolvedValue(await memberSeed());

      await expect(
        login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass1234', false),
      ).resolves.toMatchObject({ success: true });
      expect(journeyMetrics.recordLoginResult).toHaveBeenCalledTimes(1);
      expect(journeyMetrics.recordLoginResult).toHaveBeenCalledWith('success', 'MEMBER');
    });

    it('passes a synthetic account kind so the counter can leave it out', async () => {
      userSeed.mockResolvedValue(await memberSeed('SYNTHETIC_UNATTENDED'));

      await login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass1234', false);
      expect(journeyMetrics.recordLoginResult).toHaveBeenCalledWith(
        'success',
        'SYNTHETIC_UNATTENDED',
      );
    });

    it('passes the account kind with a wrong password on a known account', async () => {
      userSeed.mockResolvedValue(await memberSeed('SYNTHETIC_OWNER_CHECK'));

      await login(journeyDeps as never, 'test@kangwon.ac.kr', 'WrongPass1234', false);
      expect(journeyMetrics.recordLoginResult).toHaveBeenCalledWith(
        'failure',
        'SYNTHETIC_OWNER_CHECK',
      );
    });

    it('counts failures before the account is known without a kind', async () => {
      userSeed.mockResolvedValue(null);
      await login(journeyDeps as never, 'missing@kangwon.ac.kr', 'Pass1234', false);
      await login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass 1234', false);
      loginAttemptService.getActiveLock.mockResolvedValueOnce({
        success: false,
        error: '잠김',
        code: 'AUTH_LOGIN_LOCKED',
        userActionable: true,
      });
      await login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass1234', false);

      expect(journeyMetrics.recordLoginResult.mock.calls).toEqual([
        ['failure', null],
        ['failure', null],
        ['failure', null],
      ]);
    });

    it('passes the account kind with a restricted account', async () => {
      userSeed.mockResolvedValue({
        ...(await memberSeed()),
        status: 'BANNED',
        suspendedUntil: null,
      });
      prisma.getDatabaseNow.mockResolvedValue(new Date('2026-12-12T03:00:00.000Z'));

      await expect(
        login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass1234', false),
      ).resolves.toMatchObject({ code: 'AUTH_ACCOUNT_RESTRICTED' });
      expect(journeyMetrics.recordLoginResult).toHaveBeenCalledWith('failure', 'MEMBER');
    });

    it('does not count a password check that ran out of capacity', async () => {
      userSeed.mockResolvedValue(await memberSeed());
      passwordHashPolicy.verifyLoginPassword.mockRejectedValueOnce(
        new PasswordHashCapacityUnavailableError(3),
      );

      await login(journeyDeps as never, 'test@kangwon.ac.kr', 'Pass1234', false);
      expect(journeyMetrics.recordLoginResult).not.toHaveBeenCalled();
    });
  });
});
