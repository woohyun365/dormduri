import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RESTORE_REPLAY_SESSION_TRANSACTION_TIMEOUT_MS,
  revokeAllAuthSessions,
} from './restore-replay.repository.js';

const REVOKED_AT = new Date('2026-04-23T00:00:00.000Z');

describe('revokeAllAuthSessions', () => {
  const tx = { authSession: { updateManyAndReturn: vi.fn() } };
  const prisma = { $transaction: vi.fn() };
  const signal = { send: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.$transaction.mockImplementation((operation: (client: unknown) => unknown) =>
      operation(tx),
    );
  });

  it('ends every live session and names their members in one transaction with a minute to finish', async () => {
    tx.authSession.updateManyAndReturn.mockResolvedValue([
      { userId: 'user-1' },
      { userId: 'user-1' },
      { userId: 'user-2' },
    ]);

    await expect(revokeAllAuthSessions(prisma as never, signal, REVOKED_AT)).resolves.toBe(3);

    expect(tx.authSession.updateManyAndReturn).toHaveBeenCalledExactlyOnceWith({
      where: { revokedAt: null },
      data: { revokedAt: REVOKED_AT },
      select: { userId: true },
    });
    expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, ['user-1', 'user-1', 'user-2']);
    expect(prisma.$transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      timeout: RESTORE_REPLAY_SESSION_TRANSACTION_TIMEOUT_MS,
    });
    expect(RESTORE_REPLAY_SESSION_TRANSACTION_TIMEOUT_MS).toBe(60_000);
  });

  it('fails when the members cannot be named', async () => {
    tx.authSession.updateManyAndReturn.mockResolvedValue([{ userId: 'user-1' }]);
    signal.send.mockRejectedValue(new Error('notify failed'));

    await expect(revokeAllAuthSessions(prisma as never, signal, REVOKED_AT)).rejects.toThrow(
      'notify failed',
    );
  });
});
