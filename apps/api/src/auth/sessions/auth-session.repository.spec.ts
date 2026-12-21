import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionRepository } from './auth-session.repository.js';

const NOW = new Date('2026-04-23T00:00:00.000Z');
const LATER = new Date('2026-05-01T00:00:00.000Z');

describe('AuthSessionRepository session end signal', () => {
  const tx = {
    authSession: { updateMany: vi.fn(), findUnique: vi.fn() },
    userAccount: { findUnique: vi.fn() },
    legalDocumentVersion: { findMany: vi.fn() },
    legalAcceptanceRecord: { findMany: vi.fn() },
  };
  const prisma = {
    // A write outside the transaction would go here; none of these calls may use it.
    authSession: { updateMany: vi.fn() },
    getDatabaseNow: vi.fn(),
    $transaction: vi.fn(),
    runSerializableTransaction: vi.fn(),
  };
  const signal = { send: vi.fn() };
  const repository = new AuthSessionRepository(prisma as never, signal as never);

  beforeEach(() => {
    vi.resetAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(NOW);
    const run = (operation: (client: unknown) => unknown) => operation(tx);
    prisma.$transaction.mockImplementation(run);
    prisma.runSerializableTransaction.mockImplementation(run);
    tx.authSession.updateMany.mockResolvedValue({ count: 1 });
    tx.legalDocumentVersion.findMany.mockResolvedValue([]);
    tx.legalAcceptanceRecord.findMany.mockResolvedValue([]);
  });

  const revocations: Array<[string, () => Promise<{ count: number }>, string[]]> = [
    [
      'one own session',
      () => repository.revokeActiveSessionOfUser('user-1', 's-1', NOW),
      ['user-1'],
    ],
    [
      'the other sessions',
      () => repository.revokeOtherActiveSessionsOfUser('user-1', 's-1', NOW),
      ['user-1'],
    ],
    ['every session', () => repository.revokeAllSessionsOfUser('user-1', NOW), ['user-1']],
    [
      'the oldest sessions',
      () => repository.revokeSessionsByIds(['s-1', 's-2'], ['user-1', 'user-2'], NOW),
      ['user-1', 'user-2'],
    ],
    [
      'the session of a caller transaction',
      () => repository.revokeSessionById(tx as never, { id: 's-1', userId: 'user-1' }, NOW),
      ['user-1'],
    ],
  ];

  it.each(revocations)(
    'names the members when it ended %s, in one transaction',
    async (_, end, userIds) => {
      await expect(end()).resolves.toEqual({ count: 1 });

      expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, userIds);
      expect(prisma.authSession.updateMany).not.toHaveBeenCalled();
      expect(prisma.runSerializableTransaction).not.toHaveBeenCalled();
    },
  );

  it.each(revocations)('sends nothing when it ended no row of %s', async (_, end) => {
    tx.authSession.updateMany.mockResolvedValue({ count: 0 });

    await expect(end()).resolves.toEqual({ count: 0 });

    expect(signal.send).not.toHaveBeenCalled();
  });

  it.each(revocations)(
    'fails with the signal when it cannot name the members of %s',
    async (_, end) => {
      signal.send.mockRejectedValue(new Error('notify failed'));

      await expect(end()).rejects.toThrow('notify failed');
    },
  );

  describe('renewal', () => {
    const rotate = (reconsentRequired: boolean) =>
      repository.rotateRenewalToken(
        tx as never,
        {
          sessionId: 's-1',
          userId: 'user-1',
          currentRefreshTokenHash: 'current',
          nextRenewalTokenHash: 'next',
          nextAccessTokenHash: 'access',
          nextSessionTokenExpiresAt: LATER,
          rememberMe: false,
          previousRefreshTokenValidUntil: null,
          databaseNow: NOW,
          reconsentRequired,
          reconsentCheckAt: null,
        } as never,
      );

    it('names the member only when the renewed session owes reconsent', async () => {
      await rotate(false);
      expect(signal.send).not.toHaveBeenCalled();

      await rotate(true);
      expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, ['user-1']);
    });

    it('sends nothing when another renewal won', async () => {
      tx.authSession.updateMany.mockResolvedValue({ count: 0 });

      await rotate(true);

      expect(signal.send).not.toHaveBeenCalled();
    });
  });

  describe('reconsent gate', () => {
    const askedAt = new Date('2026-04-22T00:00:00.000Z');
    /** One terms version that asks again, in effect since the 20th, and no consent. */
    function owesReconsent() {
      tx.legalDocumentVersion.findMany.mockResolvedValue([
        version('terms-1', false, '2026-01-01'),
        version('terms-2', true, '2026-04-20'),
      ]);
    }
    function version(id: string, consentRequired: boolean, effectiveDate: string) {
      return {
        id,
        kind: 'TERMS_OF_SERVICE',
        version: id,
        noticeClass: consentRequired ? 'GENERAL' : 'INITIAL',
        consentRequired,
        effectiveDate: new Date(`${effectiveDate}T00:00:00.000Z`),
        appliesUntil: null,
        publishedAt: new Date('2026-01-01T00:00:00.000Z'),
        withdrawnAt: null,
        contentSchemaVersion: 1,
      };
    }

    it('keeps the stored gate while its check time has not passed', async () => {
      tx.authSession.findUnique.mockResolvedValue({
        reconsentRequired: false,
        reconsentCheckAt: LATER,
      });
      owesReconsent();

      await expect(repository.refreshReconsentGate('s-1', 'user-1')).resolves.toEqual({
        reconsentRequired: false,
        reconsentCheckAt: LATER,
      });

      expect(tx.authSession.updateMany).not.toHaveBeenCalled();
      expect(signal.send).not.toHaveBeenCalled();
    });

    it('reads the gate again for an effective time the stored check time does not know, stores it and names the member', async () => {
      tx.authSession.findUnique.mockResolvedValue({
        reconsentRequired: false,
        reconsentCheckAt: null,
      });
      owesReconsent();

      await expect(
        repository.refreshReconsentGate('s-1', 'user-1', { effectiveAt: askedAt }),
      ).resolves.toEqual({ reconsentRequired: true, reconsentCheckAt: null });

      expect(tx.authSession.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { id: 's-1', revokedAt: null },
        data: { reconsentRequired: true, reconsentCheckAt: null },
      });
      expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, ['user-1']);
    });

    it('names nobody when nothing is pending', async () => {
      await repository.refreshReconsentGate('s-1', 'user-1', { effectiveAt: askedAt });

      expect(tx.authSession.updateMany).toHaveBeenCalledOnce();
      expect(signal.send).not.toHaveBeenCalled();
    });
  });
});
