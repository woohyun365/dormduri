import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionRepository } from './auth-session.repository.js';
import { RevokeOtherDevicesCommand } from './revoke-other-devices.command.js';
import type { AuthSecurityEventInput } from '../security-events/auth-security-event.types.js';

const databaseNow = new Date('2026-12-14T00:00:00.000Z');
const requestContext = { requestIp: '127.0.0.1', userAgent: 'vitest-agent' };

describe('RevokeOtherDevicesCommand', () => {
  const prisma = {
    authSession: { updateMany: vi.fn() },
    getDatabaseNow: vi.fn(),
    $transaction: vi.fn(),
  };
  const sessionEndSignal = { send: vi.fn() };
  const securityEvents = {
    recordSafely: vi
      .fn<(input: AuthSecurityEventInput) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  const command = new RevokeOtherDevicesCommand(
    new AuthSessionRepository(prisma as never, sessionEndSignal as never),
    securityEvents as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(databaseNow);
    prisma.$transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
      callback({ authSession: prisma.authSession }),
    );
  });

  it('요청 session을 뺀 그 회원의 끝나지 않은 session을 update 한 번으로 끝내고 끝낸 수를 돌려준다', async () => {
    prisma.authSession.updateMany.mockResolvedValue({ count: 2 });

    await expect(
      command.execute({ id: 'user-1', sessionId: 'session-current' }, requestContext),
    ).resolves.toEqual({ success: true, revokedCount: 2 });

    expect(prisma.authSession.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        revokedAt: null,
        expiresAt: { gt: databaseNow },
        id: { not: 'session-current' },
      },
      data: { revokedAt: databaseNow },
    });
    expect(sessionEndSignal.send).toHaveBeenCalledExactlyOnceWith(
      { authSession: prisma.authSession },
      ['user-1'],
    );
  });

  it('보안 사건 SESSION_REVOKED에 사유 other_devices와 끝낸 수를 남기고 session id는 싣지 않는다', async () => {
    prisma.authSession.updateMany.mockResolvedValue({ count: 3 });

    await command.execute({ id: 'user-1', sessionId: 'session-current' }, requestContext);

    expect(securityEvents.recordSafely).toHaveBeenCalledTimes(1);
    const [event] = securityEvents.recordSafely.mock.calls[0]!;
    expect(event).toEqual({
      type: 'SESSION_REVOKED',
      severity: 'INFO',
      actorUserId: 'user-1',
      targetUserId: 'user-1',
      requestIp: '127.0.0.1',
      userAgent: 'vitest-agent',
      metadata: { reason: 'other_devices', revokedCount: 3 },
    });
    expect(event).not.toHaveProperty('sessionId');
  });

  it('다른 기기가 없으면 0으로 성공하고 사건에도 0을 남긴다', async () => {
    prisma.authSession.updateMany.mockResolvedValue({ count: 0 });

    await expect(command.execute({ id: 'user-1', sessionId: 'session-current' })).resolves.toEqual({
      success: true,
      revokedCount: 0,
    });
    expect(sessionEndSignal.send).not.toHaveBeenCalled();

    expect(securityEvents.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { reason: 'other_devices', revokedCount: 0 } }),
    );
  });
});
