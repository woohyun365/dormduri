import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { deriveRenewedTokens } from './renewed-tokens.js';
import { AuthSessionService } from './auth-session.service.js';
import { AuthSessionRepository } from './auth-session.repository.js';
import { CurrentSessionQuery } from './current-session.query.js';
import { IssueSessionCommand } from './issue-session.command.js';
import { LogoutSessionCommand } from './logout-session.command.js';
import { RenewSessionCommand } from './renew-session.command.js';
import { RevokeSessionsCommand } from './revoke-sessions.command.js';
import { ListSessionsQuery } from './list-sessions.query.js';
import { RevokeOtherSessionCommand } from './revoke-other-session.command.js';
import { RevokeOtherDevicesCommand } from './revoke-other-devices.command.js';
import { SerializableTransactionRetryExhaustedError } from '#platform/database/serializable-transaction-retry.js';
import type { AuthSecurityEventInput } from '../security-events/auth-security-event.types.js';

function hashTokenForTest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function makeOpaqueToken(sessionId: string, secret: string = 'a'.repeat(43)) {
  return `v1.${sessionId}.${secret}`;
}

const activeSessionUser = {
  id: 'user-1',
  email: 'test@kangwon.ac.kr',
  kind: 'MEMBER' as const,
  status: 'ACTIVE' as const,
  suspendedUntil: null,
  profileBasics: { gender: 'M' as const, campus: 'CHUNCHEON' as const },
  deletedAt: null,
  displayIdentity: {
    userId: 'user-1',
    nickname: '테스터',
  },
};

describe('AuthSessionService', () => {
  const prisma = {
    authSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    // The reconsent gate reads the account kind, published legal versions and the member's consents (none here: not
    // pending).
    userAccount: { findUnique: vi.fn() },
    legalDocumentVersion: { findMany: vi.fn() },
    legalAcceptanceRecord: { findMany: vi.fn() },
    getDatabaseNow: vi.fn(),
    runSerializableTransaction: vi.fn(),
    $transaction: vi.fn(),
  };
  const sessionEndSignal = { send: vi.fn() };
  const securityEvents = {
    recordSafely: vi
      .fn<(arg0: AuthSecurityEventInput) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  const sessionMetrics = {
    recordRenewal: vi.fn(),
  };

  const repository = new AuthSessionRepository(prisma as never, sessionEndSignal as never);
  const currentSessionQuery = new CurrentSessionQuery(repository, securityEvents as never);
  const issueSessionCommand = new IssueSessionCommand(repository);
  const authSettings = {
    renewalPreviousTokenGraceEnabled: true,
    signupMode: 'open',
    signupAllowlist: new Set<string>(),
  };
  const renewSessionCommand = new RenewSessionCommand(
    repository,
    authSettings as never,
    securityEvents as never,
    sessionMetrics,
  );
  const revokeSessionsCommand = new RevokeSessionsCommand(repository);
  const logoutSessionCommand = new LogoutSessionCommand(
    repository,
    revokeSessionsCommand,
    securityEvents as never,
  );
  const service = new AuthSessionService(
    currentSessionQuery,
    issueSessionCommand,
    renewSessionCommand,
    logoutSessionCommand,
    new ListSessionsQuery(repository),
    new RevokeOtherSessionCommand(repository, securityEvents as never),
    new RevokeOtherDevicesCommand(repository, securityEvents as never),
    sessionEndSignal as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(new Date('2026-04-23T00:00:00.000Z'));
    prisma.userAccount.findUnique.mockResolvedValue({ kind: 'MEMBER' });
    prisma.legalDocumentVersion.findMany.mockResolvedValue([]);
    prisma.legalAcceptanceRecord.findMany.mockResolvedValue([]);
    prisma.runSerializableTransaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({
        authSession: {
          create: prisma.authSession.create,
          findUnique: prisma.authSession.findUnique,
          updateMany: prisma.authSession.updateMany,
        },
        userAccount: prisma.userAccount,
        legalDocumentVersion: prisma.legalDocumentVersion,
        legalAcceptanceRecord: prisma.legalAcceptanceRecord,
      }),
    );
    prisma.$transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({ authSession: { updateMany: prisma.authSession.updateMany } }),
    );
  });

  it('토큰이 없으면 인증되지 않은 세션을 반환한다', async () => {
    await expect(service.getSession(null)).resolves.toEqual({
      authenticated: false,
      reason: 'MISSING_TOKEN',
    });

    expect(prisma.authSession.create).not.toHaveBeenCalled();
    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
  });

  it('세션 row를 생성하고 opaque access token과 renewal token family seed를 발급한다', async () => {
    prisma.authSession.create.mockImplementation((input: { data: { id: string } }) => ({
      id: input.data.id,
    }));

    const authResult = await service.issueAuthResult('user-1', 'test@kangwon.ac.kr', true);

    expect(authResult.accessToken).toMatch(new RegExp(`^v1\\.${authResult.sessionId}\\.`));
    expect(authResult.sessionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(authResult.renewalToken?.startsWith(`v1.${authResult.sessionId}.`)).toBe(true);
    expect(authResult.accessToken.split('.')[2]).toHaveLength(43);
    expect(authResult.renewalToken?.split('.')[2]).toHaveLength(43);

    const [createCall] = prisma.authSession.create.mock.calls as Array<
      [
        {
          data: {
            id: string;
            userId: string;
            rememberMe: boolean;
            sessionTokenHash: string;
            sessionTokenExpiresAt: Date;
            refreshTokenHash: string;
            expiresAt: Date;
          };
          select: { id: true };
        },
      ]
    >;
    expect(createCall).toBeDefined();
    if (!createCall) {
      throw new Error('Expected authSession.create call');
    }
    expect(createCall[0]).toMatchObject({
      data: {
        id: authResult.sessionId,
        userId: 'user-1',
        rememberMe: true,
      },
      select: { id: true },
    });
    expect(createCall[0].data.sessionTokenHash).toBe(hashTokenForTest(authResult.accessToken));
    expect(createCall[0].data.sessionTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createCall[0].data.sessionTokenExpiresAt).toEqual(new Date('2026-04-23T00:15:00.000Z'));
    expect(createCall[0].data.refreshTokenHash).toBe(
      hashTokenForTest(authResult.renewalToken ?? ''),
    );
    expect(createCall[0].data).not.toHaveProperty('accessToken');
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('prepared session은 token material만 만들고 전달받은 transaction client로 row를 append한다', async () => {
    const transactionCreate = vi.fn().mockImplementation((input: { data: { id: string } }) => ({
      id: input.data.id,
    }));

    const prepared = await service.prepareSessionIssue('user-1', 'test@kangwon.ac.kr', false);

    expect(prisma.authSession.create).not.toHaveBeenCalled();
    expect(prepared.result.accessToken).toMatch(
      new RegExp(`^v1\\.${prepared.result.sessionId}\\.`),
    );
    expect(prepared.persistence).toMatchObject({
      sessionId: prepared.result.sessionId,
      userId: 'user-1',
      rememberMe: false,
      sessionTokenHash: hashTokenForTest(prepared.result.accessToken),
      refreshTokenHash: hashTokenForTest(prepared.result.renewalToken ?? ''),
    });
    expect(prepared.persistence).not.toHaveProperty('accessToken');
    expect(prepared.persistence).not.toHaveProperty('renewalToken');

    await service.appendPreparedSession(
      {
        authSession: { create: transactionCreate },
        userAccount: prisma.userAccount,
        legalDocumentVersion: prisma.legalDocumentVersion,
        legalAcceptanceRecord: prisma.legalAcceptanceRecord,
      } as never,
      prepared,
    );

    expect(transactionCreate).toHaveBeenCalledWith({
      data: {
        id: prepared.persistence.sessionId,
        userId: 'user-1',
        rememberMe: false,
        sessionTokenHash: prepared.persistence.sessionTokenHash,
        sessionTokenExpiresAt: prepared.persistence.sessionTokenExpiresAt,
        refreshTokenHash: prepared.persistence.refreshTokenHash,
        expiresAt: prepared.persistence.expiresAt,
        clientKind: 'WEB',
        deviceName: '알 수 없는 기기',
        lastUsedAt: new Date('2026-04-23T00:00:00.000Z'),
        reconsentRequired: false,
        reconsentCheckAt: null,
      },
      select: { id: true },
    });
    expect(prisma.authSession.create).not.toHaveBeenCalled();
  });

  it('rememberMe가 꺼진 세션도 15분 access 만료 뒤 복구할 renewal token을 발급한다', async () => {
    prisma.authSession.create.mockImplementation((input: { data: { id: string } }) => ({
      id: input.data.id,
    }));

    const authResult = await service.issueAuthResult('user-1', 'test@kangwon.ac.kr', false);

    expect(authResult.accessToken).toMatch(new RegExp(`^v1\\.${authResult.sessionId}\\.`));
    expect(authResult.renewalToken).toMatch(new RegExp(`^v1\\.${authResult.sessionId}\\.`));
    const [createCall] = prisma.authSession.create.mock.calls as Array<
      [
        {
          data: {
            sessionTokenHash: string;
            sessionTokenExpiresAt: Date;
            refreshTokenHash: string;
            expiresAt: Date;
          };
        },
      ]
    >;
    expect(createCall?.[0].data.sessionTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createCall?.[0].data.sessionTokenExpiresAt).toEqual(
      new Date('2026-04-23T00:15:00.000Z'),
    );
    expect(createCall?.[0].data.refreshTokenHash).toBe(
      hashTokenForTest(authResult.renewalToken ?? ''),
    );
    expect(createCall?.[0].data.expiresAt).toEqual(new Date('2026-04-24T00:00:00.000Z'));
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('malformed renewal transport는 required metric을 남기고 재로그인을 요구한다', async () => {
    await expect(service.renewSession('legacy-token')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });

    expect(sessionMetrics.recordRenewal).toHaveBeenCalledWith('required');
    expect(prisma.getDatabaseNow).not.toHaveBeenCalled();
  });

  it('renewSession은 renewal token과 opaque access token hash를 함께 rotate한다', async () => {
    const renewalToken = makeOpaqueToken('session-1');
    const renewalTokenHash = hashTokenForTest(renewalToken);
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: renewalTokenHash,
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    const renewalResult = await service.renewSession(renewalToken);

    expect(renewalResult.success).toBe(true);
    if (!renewalResult.success) {
      throw new Error('Expected renewal to succeed');
    }
    expect(renewalResult.accessToken).toMatch(/^v1\.session-1\./);
    expect(renewalResult.renewalToken).toMatch(/^v1\.session-1\./);
    expect(renewalResult.rememberMe).toBe(true);

    const [rotationCall] = prisma.authSession.updateMany.mock.calls as Array<
      [
        {
          where: {
            id: string;
            rememberMe: boolean;
            refreshTokenHash: string;
            revokedAt: null;
            expiresAt: { gt: Date };
          };
          data: {
            previousRefreshTokenHash: string;
            previousRefreshTokenValidUntil: Date;
            refreshTokenHash: string;
            sessionTokenHash: string;
            sessionTokenExpiresAt: Date;
            renewalSeed: string;
          };
        },
      ]
    >;
    expect(rotationCall).toBeDefined();
    if (!rotationCall) {
      throw new Error('Expected renewal rotation updateMany call');
    }
    expect(rotationCall[0].where).toEqual({
      id: 'session-1',
      rememberMe: true,
      refreshTokenHash: renewalTokenHash,
      revokedAt: null,
      expiresAt: {
        gt: new Date('2026-04-23T00:00:00.000Z'),
      },
    });
    expect(rotationCall[0].data.refreshTokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(rotationCall[0].data.previousRefreshTokenHash).toBe(renewalTokenHash);
    expect(rotationCall[0].data.previousRefreshTokenValidUntil).toEqual(
      new Date('2026-04-23T00:00:08.000Z'),
    );
    expect(rotationCall[0].data.sessionTokenHash).toBe(
      hashTokenForTest(renewalResult.accessToken ?? ''),
    );
    expect(rotationCall[0].data.renewalSeed).toMatch(/^[A-Za-z0-9_-]{43}$/);
    for (const token of [renewalResult.accessToken, renewalResult.renewalToken]) {
      expect(JSON.stringify(rotationCall[0].data)).not.toContain(token?.split('.')[2]);
    }
    expect(rotationCall[0].data.sessionTokenExpiresAt).toEqual(
      new Date('2026-04-23T00:15:00.000Z'),
    );
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SESSION_REFRESH_SUCCESS',
        targetUserId: 'user-1',
        sessionId: 'session-1',
        metadata: { rememberMe: true },
      }),
    );
    expect(sessionMetrics.recordRenewal).toHaveBeenCalledWith('renewed');
  });

  it('renewSession은 rememberMe=false를 browser-session persistence로 보존한다', async () => {
    const renewalToken = makeOpaqueToken('session-browser');
    const renewalTokenHash = hashTokenForTest(renewalToken);
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-browser',
      userId: 'user-1',
      rememberMe: false,
      refreshTokenHash: renewalTokenHash,
      sessionTokenExpiresAt: new Date('2026-04-22T23:59:59.000Z'),
      expiresAt: new Date('2026-04-24T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    const renewalResult = await service.renewSession(renewalToken);

    expect(renewalResult).toMatchObject({
      success: true,
      rememberMe: false,
    });
    const [rotationCall] = prisma.authSession.updateMany.mock.calls as unknown as Array<
      [
        {
          where: {
            id: string;
            rememberMe: boolean;
            refreshTokenHash: string;
          };
        },
      ]
    >;
    expect(rotationCall?.[0].where).toMatchObject({
      id: 'session-browser',
      rememberMe: false,
      refreshTokenHash: renewalTokenHash,
    });
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SESSION_REFRESH_SUCCESS',
        sessionId: 'session-browser',
        metadata: { rememberMe: false },
      }),
    );
    expect(sessionMetrics.recordRenewal).toHaveBeenCalledWith('renewed');
  });

  it('renewSession old token reuse는 token family를 revoke하고 재로그인을 요구한다', async () => {
    const oldRenewalToken = makeOpaqueToken('session-1', 'b'.repeat(43));
    const rotatedRenewalTokenHash = hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43)));
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: rotatedRenewalTokenHash,
      previousRefreshTokenHash: null,
      previousRefreshTokenValidUntil: null,
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.renewSession(oldRenewalToken)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REUSED',
    });

    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'session-1',
        revokedAt: null,
      },
      data: {
        revokedAt: new Date('2026-04-23T00:00:00.000Z'),
      },
    });
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SESSION_TOKEN_REUSE_DETECTED',
        severity: 'WARNING',
        targetUserId: 'user-1',
        sessionId: 'session-1',
        metadata: {
          metricName: 'auth.session.token_reuse',
          tokenKind: 'renewal',
        },
      }),
    );
    expect(sessionMetrics.recordRenewal).toHaveBeenCalledWith('reused');
  });

  it('직전 renewal token은 grace 안에서 stale로 분류하고 session을 revoke하지 않는다', async () => {
    const previousRenewalToken = makeOpaqueToken('session-1', 'b'.repeat(43));
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43))),
      previousRefreshTokenHash: hashTokenForTest(previousRenewalToken),
      previousRefreshTokenValidUntil: new Date('2026-04-23T00:00:08.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });

    await expect(service.renewSession(previousRenewalToken)).resolves.toEqual({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_STALE',
      error: '다른 요청에서 로그인 상태를 갱신하고 있습니다.',
      retryAfterMilliseconds: 50,
      userActionable: true,
    });
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
    expect(securityEvents.recordSafely).not.toHaveBeenCalled();
    expect(sessionMetrics.recordRenewal).toHaveBeenCalledWith('stale');
  });

  it('직전 renewal token도 grace 경계에서는 unknown reuse로 분류한다', async () => {
    const previousRenewalToken = makeOpaqueToken('session-1', 'b'.repeat(43));
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43))),
      previousRefreshTokenHash: hashTokenForTest(previousRenewalToken),
      previousRefreshTokenValidUntil: new Date('2026-04-23T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.renewSession(previousRenewalToken)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REUSED',
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-1', revokedAt: null },
      data: { revokedAt: new Date('2026-04-23T00:00:00.000Z') },
    });
  });

  it('previous-token grace flag가 꺼지면 직전 token도 unknown reuse로 처리한다', async () => {
    const previousRenewalToken = makeOpaqueToken('session-1', 'b'.repeat(43));
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43))),
      previousRefreshTokenHash: hashTokenForTest(previousRenewalToken),
      previousRefreshTokenValidUntil: new Date('2026-04-23T00:00:08.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });
    const command = new RenewSessionCommand(
      repository,
      { renewalPreviousTokenGraceEnabled: false } as never,
      securityEvents as never,
    );

    await expect(command.execute(previousRenewalToken)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REUSED',
    });
  });

  describe('쓰이지 않은 갱신을 바로 앞 token으로 다시 물을 때', () => {
    const replacedToken = makeOpaqueToken('session-1', 'b'.repeat(43));
    const renewalSeed = 'e'.repeat(43);
    const unused = deriveRenewedTokens('session-1', replacedToken, renewalSeed);

    beforeEach(() => {
      prisma.authSession.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        rememberMe: true,
        refreshTokenHash: unused.renewalTokenHash,
        previousRefreshTokenHash: hashTokenForTest(replacedToken),
        previousRefreshTokenValidUntil: new Date('2026-04-23T00:00:08.000Z'),
        renewalSeed,
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
        user: activeSessionUser,
      });
      prisma.authSession.updateMany.mockResolvedValue({ count: 1 });
    });

    it('같은 token을 답하고 recovered로 센다', async () => {
      await expect(service.renewSession(replacedToken)).resolves.toMatchObject({
        success: true,
        accessToken: unused.accessToken,
        renewalToken: unused.renewalToken,
      });
      expect(sessionMetrics.recordRenewal).toHaveBeenCalledExactlyOnceWith('recovered');
    });

    it('previous-token grace flag가 꺼지면 token을 답하지 않고 reuse로 처리한다', async () => {
      const command = new RenewSessionCommand(
        repository,
        { renewalPreviousTokenGraceEnabled: false } as never,
        securityEvents as never,
      );

      await expect(command.execute(replacedToken)).resolves.toMatchObject({
        success: false,
        code: 'AUTH_SESSION_RENEWAL_REUSED',
      });
      expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
        where: { id: 'session-1', revokedAt: null },
        data: { revokedAt: new Date('2026-04-23T00:00:00.000Z') },
      });
    });
  });

  it('renewSession rotation race는 logout/reset/delete revoke가 먼저 반영되면 fail-closed 처리한다', async () => {
    const renewalToken = makeOpaqueToken('session-1', 'd'.repeat(43));
    const renewalTokenHash = hashTokenForTest(renewalToken);
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: renewalTokenHash,
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        status: 'ACTIVE' as const,
        suspendedUntil: null,
        deletedAt: null,
        displayIdentity: { userId: 'user-1' },
      },
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.renewSession(renewalToken)).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });
  });

  it.each([
    [
      'expired',
      {
        rememberMe: true,
        refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1')),
        expiresAt: new Date('2026-04-23T00:00:00.000Z'),
        revokedAt: null,
        user: {
          status: 'ACTIVE' as const,
          suspendedUntil: null,
          deletedAt: null,
          displayIdentity: { userId: 'user-1' },
        },
      },
    ],
    [
      'revoked',
      {
        rememberMe: true,
        refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1')),
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: new Date('2026-04-22T00:00:00.000Z'),
        user: {
          status: 'ACTIVE' as const,
          suspendedUntil: null,
          deletedAt: null,
          displayIdentity: { userId: 'user-1' },
        },
      },
    ],
    [
      'deleted user',
      {
        rememberMe: true,
        refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1')),
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
        user: {
          status: 'ACTIVE' as const,
          suspendedUntil: null,
          deletedAt: new Date('2026-04-22T00:00:00.000Z'),
          displayIdentity: { userId: 'user-1' },
        },
      },
    ],
    [
      'missing display identity',
      {
        rememberMe: true,
        refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1')),
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
        user: {
          status: 'ACTIVE' as const,
          suspendedUntil: null,
          deletedAt: null,
          displayIdentity: null,
        },
      },
    ],
  ])('renewSession은 %s 상태를 fail-closed 처리한다', async (_label, sessionState) => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      ...sessionState,
    });

    await expect(service.renewSession(makeOpaqueToken('session-1'))).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('renewSession은 transaction이 충돌 재시도를 다 쓰면 재로그인 요구로 바꾸지 않고 재시도 소진 오류를 전파한다', async () => {
    const exhausted = new SerializableTransactionRetryExhaustedError(new Error('conflict'));
    prisma.runSerializableTransaction.mockRejectedValue(exhausted);

    await expect(service.renewSession(makeOpaqueToken('session-1'))).rejects.toBe(exhausted);

    expect(sessionMetrics.recordRenewal).not.toHaveBeenCalled();
    expect(securityEvents.recordSafely).not.toHaveBeenCalled();
  });

  it('renewSession은 malformed renewal token이면 session row를 조회하지 않는다', async () => {
    await expect(service.renewSession('v1.session-1.short')).resolves.toMatchObject({
      success: false,
      code: 'AUTH_SESSION_RENEWAL_REQUIRED',
    });

    expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'OPAQUE_TRANSPORT_REJECTED',
        severity: 'WARNING',
        metadata: {
          tokenKind: 'renewal',
          reason: 'malformed_or_legacy',
        },
      }),
    );
  });

  it('유효한 opaque token이면 현재 사용자 세션을 조회한다', async () => {
    const accessToken = makeOpaqueToken('session-1');
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: activeSessionUser,
    });

    await expect(service.getSession(accessToken)).resolves.toMatchObject({
      authenticated: true,
      user: {
        id: 'user-1',
        email: 'test@kangwon.ac.kr',
        nickname: '테스터',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });

    expect(prisma.authSession.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sessionTokenHash: hashTokenForTest(accessToken) },
      }),
    );
  });

  it('old JWT-like token은 인증 실패 처리하고 session row를 조회하지 않는다', async () => {
    await expect(service.getSession('eyJhbGciOiJIUzI1NiJ9.payload.signature')).resolves.toEqual({
      authenticated: false,
      reason: 'MALFORMED_TOKEN',
    });

    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'OPAQUE_TRANSPORT_REJECTED',
        metadata: {
          tokenKind: 'access',
          reason: 'malformed_or_legacy',
        },
      }),
    );
  });

  it('old JWT-like token은 actor context resolve에서도 session row를 조회하지 않는다', async () => {
    await expect(
      service.resolveCurrentUserContext('eyJhbGciOiJIUzI1NiJ9.payload.signature'),
    ).resolves.toBeNull();

    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    [
      'revoked',
      'SESSION_REVOKED',
      {
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: new Date('2026-04-22T00:00:00.000Z'),
      },
    ],
    [
      'access-token-expired',
      'ACCESS_EXPIRED',
      {
        sessionTokenExpiresAt: new Date('2026-04-22T23:59:59.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
      },
    ],
    [
      'absolute-session-expired',
      'SESSION_EXPIRED',
      {
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2026-04-22T23:59:59.000Z'),
        revokedAt: null,
      },
    ],
    [
      'legacy-session-without-access-token-hash-expiry',
      'ACCESS_EXPIRED',
      {
        sessionTokenExpiresAt: null,
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
      },
    ],
  ])(
    'opaque access session resolve는 %s 상태를 fail-closed 처리한다',
    async (_label, reason, state) => {
      prisma.authSession.findUnique.mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        ...state,
        user: activeSessionUser,
      });

      await expect(service.getSession(makeOpaqueToken('session-1'))).resolves.toEqual({
        authenticated: false,
        reason,
      });
    },
  );

  it('삭제 처리된 사용자는 유효한 opaque token이 있어도 세션 인증에서 제외한다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-deleted',
      userId: 'user-deleted',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        ...activeSessionUser,
        id: 'user-deleted',
        email: 'deleted@kangwon.ac.kr',
        deletedAt: new Date('2026-05-12T00:00:00.000Z'),
      },
    });

    await expect(service.getSession(makeOpaqueToken('session-deleted'))).resolves.toEqual({
      authenticated: false,
      reason: 'ACCOUNT_DELETED',
    });
  });

  it.each([
    [
      'revoked',
      {
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: new Date('2026-04-22T00:00:00.000Z'),
        user: activeSessionUser,
      },
    ],
    [
      'access-token-expired',
      {
        sessionTokenExpiresAt: new Date('2026-04-22T23:59:59.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
        user: activeSessionUser,
      },
    ],
    [
      'deleted user',
      {
        sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
        expiresAt: new Date('2099-04-30T00:00:00.000Z'),
        revokedAt: null,
        user: {
          ...activeSessionUser,
          deletedAt: new Date('2026-05-12T00:00:00.000Z'),
        },
      },
    ],
  ])('actor context resolve는 %s 상태를 fail-closed 처리한다', async (_label, state) => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      ...state,
    });

    await expect(
      service.resolveCurrentUserContext(makeOpaqueToken('session-1')),
    ).resolves.toBeNull();
  });

  it('profile basics가 없는 사용자는 유효한 opaque token이 있어도 세션 인증에서 제외한다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-missing-basics',
      userId: 'user-missing-basics',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: { ...activeSessionUser, id: 'user-missing-basics', profileBasics: null },
    });

    await expect(service.getSession(makeOpaqueToken('session-missing-basics'))).resolves.toEqual({
      authenticated: false,
      reason: 'ACCOUNT_IDENTITY_INCOMPLETE',
    });
  });

  it('display identity가 없는 사용자는 유효한 opaque token이 있어도 세션 인증에서 제외한다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-missing-identity',
      userId: 'user-missing-identity',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: {
        ...activeSessionUser,
        id: 'user-missing-identity',
        email: 'missing-identity@kangwon.ac.kr',
        displayIdentity: null,
      },
    });

    await expect(service.getSession(makeOpaqueToken('session-missing-identity'))).resolves.toEqual({
      authenticated: false,
      reason: 'ACCOUNT_IDENTITY_INCOMPLETE',
    });
  });

  it('authenticated user context는 현재 session id를 포함한다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: activeSessionUser,
    });

    await expect(service.resolveCurrentUserContext(makeOpaqueToken('session-1'))).resolves.toEqual({
      id: 'user-1',
      actorType: 'USER',
      actorId: 'user-1',
      sessionId: 'session-1',
      gender: 'M',
      campus: 'CHUNCHEON',
      accountKind: 'MEMBER',
      capabilities: [
        'user:read:self',
        'user:update:self',
        'auth:session:revoke:self',
        'auth:password:change:self',
      ],
    });
  });

  it('authenticated user context는 계정 종류를 그대로 실어 guard가 합성 계정을 가린다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      sessionTokenExpiresAt: new Date('2099-04-30T00:00:00.000Z'),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null,
      user: { ...activeSessionUser, kind: 'SYNTHETIC_UNATTENDED' as const },
    });

    await expect(
      service.resolveCurrentUserContext(makeOpaqueToken('session-1')),
    ).resolves.toMatchObject({ id: 'user-1', accountKind: 'SYNTHETIC_UNATTENDED' });
  });

  it('logout은 access token hash가 가리키는 session만 revoke한다', async () => {
    const accessToken = makeOpaqueToken('session-1');
    prisma.authSession.findUnique.mockResolvedValue({ id: 'session-1', userId: 'user-1' });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.logout(accessToken)).resolves.toEqual({ success: true });

    expect(prisma.authSession.findUnique).toHaveBeenCalledWith({
      where: { sessionTokenHash: hashTokenForTest(accessToken) },
      select: { id: true, userId: true },
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['session-1'] },
        revokedAt: null,
      },
      data: {
        revokedAt: new Date('2026-04-23T00:00:00.000Z'),
      },
    });
    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'SESSION_REVOKED',
        targetUserId: 'user-1',
        sessionId: 'session-1',
        metadata: { reason: 'logout', revokedCount: 1 },
      }),
    );
  });

  it.each([
    ['같은 회원의 session 둘', 'user-1', 'user-1'],
    ['다른 회원의 session 둘', 'user-2', undefined],
  ])(
    'logout은 token 둘이 %s을 가리키면 회원이 하나일 때만 사건에 회원 id를 적는다',
    async (_label, accessUserId, targetUserId) => {
      const renewalToken = makeOpaqueToken('session-1');
      prisma.authSession.findUnique
        .mockResolvedValueOnce({
          id: 'session-1',
          userId: 'user-1',
          refreshTokenHash: hashTokenForTest(renewalToken),
        })
        .mockResolvedValueOnce({ id: 'session-2', userId: accessUserId });
      prisma.authSession.updateMany.mockResolvedValue({ count: 2 });

      await expect(service.logout(makeOpaqueToken('session-2'), renewalToken)).resolves.toEqual({
        success: true,
      });

      const [event] = securityEvents.recordSafely.mock.calls.at(-1) ?? [];
      expect(event).toMatchObject({
        type: 'SESSION_REVOKED',
        metadata: { reason: 'logout', revokedCount: 2 },
      });
      expect(event).toHaveProperty('targetUserId', targetUserId);
      expect(event).toHaveProperty('sessionId', undefined);
    },
  );

  it('logout은 forged opaque access token의 session id만 믿고 revoke하지 않는다', async () => {
    prisma.authSession.findUnique.mockResolvedValue(null);

    await expect(service.logout(makeOpaqueToken('session-1', 'z'.repeat(43)))).resolves.toEqual({
      success: true,
    });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('logout은 old JWT-like token이면 session row를 조회하지 않고 cookie clear 성공만 반환한다', async () => {
    await expect(service.logout('eyJhbGciOiJIUzI1NiJ9.payload.signature')).resolves.toEqual({
      success: true,
    });

    expect(prisma.authSession.findUnique).not.toHaveBeenCalled();
    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('logout은 access token이 없어도 current renewal token hash가 일치하면 revoke한다', async () => {
    const renewalToken = makeOpaqueToken('session-1');
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      refreshTokenHash: hashTokenForTest(renewalToken),
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.logout(null, renewalToken)).resolves.toEqual({
      success: true,
    });

    expect(prisma.authSession.findUnique).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      select: { id: true, userId: true, refreshTokenHash: true, previousRefreshTokenHash: true },
    });
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['session-1'] },
        revokedAt: null,
      },
      data: {
        revokedAt: new Date('2026-04-23T00:00:00.000Z'),
      },
    });
  });

  it('logout은 갱신이 방금 바꾼 직전 renewal token으로도 유예 시간과 관계없이 session을 끝낸다', async () => {
    const replacedToken = makeOpaqueToken('session-1');
    prisma.authSession.findUnique.mockResolvedValueOnce({
      id: 'session-1',
      userId: 'user-1',
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43))),
      previousRefreshTokenHash: hashTokenForTest(replacedToken),
      previousRefreshTokenValidUntil: new Date('2026-04-22T23:59:00.000Z'),
    });
    prisma.authSession.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.logout(null, replacedToken)).resolves.toEqual({ success: true });

    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['session-1'] }, revokedAt: null },
      data: { revokedAt: new Date('2026-04-23T00:00:00.000Z') },
    });
  });

  it('logout은 previous-token grace flag가 꺼진 갱신이 바꾼 직전 renewal token으로도 session을 끝낸다', async () => {
    const replacedToken = makeOpaqueToken('session-1');
    const row = {
      id: 'session-1',
      userId: 'user-1',
      rememberMe: true,
      refreshTokenHash: hashTokenForTest(replacedToken),
      expiresAt: new Date('2099-04-30T00:00:00.000Z'),
      revokedAt: null as Date | null,
      user: activeSessionUser,
    };
    prisma.authSession.findUnique.mockImplementation(() => Promise.resolve({ ...row }));
    prisma.authSession.updateMany.mockImplementation(({ data }: { data: object }) => {
      Object.assign(row, data);
      return Promise.resolve({ count: 1 });
    });
    authSettings.renewalPreviousTokenGraceEnabled = false;
    try {
      await expect(service.renewSession(replacedToken)).resolves.toMatchObject({ success: true });
      await expect(service.logout(null, replacedToken)).resolves.toEqual({ success: true });
    } finally {
      authSettings.renewalPreviousTokenGraceEnabled = true;
    }

    expect(row.refreshTokenHash).not.toBe(hashTokenForTest(replacedToken));
    expect(row.revokedAt).toEqual(new Date('2026-04-23T00:00:00.000Z'));
  });

  it('logout은 현재 token도 직전 token도 아닌 renewal token으로는 revoke하지 않는다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'a'.repeat(43))),
      previousRefreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'c'.repeat(43))),
    });

    await expect(
      service.logout(null, makeOpaqueToken('session-1', 'b'.repeat(43))),
    ).resolves.toEqual({ success: true });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });

  it('logout은 forged renewal token의 session id만 믿고 revoke하지 않는다', async () => {
    prisma.authSession.findUnique.mockResolvedValue({
      id: 'session-1',
      refreshTokenHash: hashTokenForTest(makeOpaqueToken('session-1', 'a'.repeat(43))),
    });

    await expect(
      service.logout(null, makeOpaqueToken('session-1', 'b'.repeat(43))),
    ).resolves.toEqual({
      success: true,
    });

    expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
  });
});
