import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RealtimeConnectionStandingQuery,
  RECONSENT_REEVALUATION_CONCURRENCY,
} from './realtime-connection-standing.query.js';
import type { SessionStandingRecord } from './auth-session.repository.js';

const NOW = new Date('2026-04-23T00:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW.getTime() + offsetMs);
const HOUR = 60 * 60 * 1_000;

function record(
  id: string,
  overrides: Partial<Omit<SessionStandingRecord, 'user'>> & {
    user?: Partial<SessionStandingRecord['user']>;
  } = {},
): SessionStandingRecord {
  const { user, ...session } = overrides;
  return {
    id,
    userId: `user-of-${id}`,
    expiresAt: at(24 * HOUR),
    revokedAt: null,
    lastUsedAt: at(-HOUR),
    reconsentRequired: false,
    reconsentCheckAt: null,
    ...session,
    user: {
      deletedAt: null,
      status: 'ACTIVE',
      suspendedUntil: null,
      profileBasics: { userId: `user-of-${id}` },
      displayIdentity: { userId: `user-of-${id}` },
      ...user,
    },
  };
}

describe('RealtimeConnectionStandingQuery', () => {
  const repository = {
    getDatabaseNow: vi.fn(),
    findSessionStandings: vi.fn(),
    readReconsentSchedule: vi.fn(),
    refreshReconsentGate: vi.fn(),
  };
  let query: RealtimeConnectionStandingQuery;

  beforeEach(() => {
    vi.resetAllMocks();
    query = new RealtimeConnectionStandingQuery(repository as never);
    vi.spyOn(query['logger'], 'warn').mockImplementation(() => undefined);
    repository.getDatabaseNow.mockResolvedValue(NOW);
    repository.readReconsentSchedule.mockResolvedValue({
      latestEffectiveAt: null,
      nextEffectiveAt: null,
    });
    repository.refreshReconsentGate.mockResolvedValue({
      reconsentRequired: false,
      reconsentCheckAt: null,
    });
  });

  function given(...records: SessionStandingRecord[]) {
    repository.findSessionStandings.mockResolvedValue(records);
  }

  function judge(ids: string[], reconsentEvaluatedThrough: Date | null = null) {
    return query.judge(ids.map((sessionId) => ({ sessionId, reconsentEvaluatedThrough })));
  }

  it('keeps a session in good standing and hands back its absolute expiry with the database clock', async () => {
    given(record('s-1'));
    repository.readReconsentSchedule.mockResolvedValue({
      latestEffectiveAt: null,
      nextEffectiveAt: at(HOUR),
    });

    await expect(judge(['s-1'])).resolves.toEqual({
      databaseNow: NOW,
      standings: [
        { sessionId: 's-1', open: true, expiresAt: at(24 * HOUR), reconsentEvaluatedThrough: null },
      ],
      nextReconsentAt: at(HOUR),
      incomplete: false,
    });
    expect(repository.readReconsentSchedule).toHaveBeenCalledWith(NOW);
  });

  it.each([
    ['a revoked session', record('s-1', { revokedAt: at(-1) }), 'SESSION_ENDED'],
    ['a session at its absolute expiry', record('s-1', { expiresAt: NOW }), 'SESSION_ENDED'],
    ['a deleted account', record('s-1', { user: { deletedAt: at(-1) } }), 'SESSION_ENDED'],
    [
      'an account without profile',
      record('s-1', { user: { profileBasics: null } }),
      'SESSION_ENDED',
    ],
    [
      'an account without display identity',
      record('s-1', { user: { displayIdentity: null } }),
      'SESSION_ENDED',
    ],
    [
      'a suspended account',
      record('s-1', { user: { status: 'SUSPENDED', suspendedUntil: at(1) } }),
      'ACCOUNT_RESTRICTED',
    ],
    ['a banned account', record('s-1', { user: { status: 'BANNED' } }), 'ACCOUNT_RESTRICTED'],
    [
      'a banned account that also owes reconsent',
      record('s-1', { reconsentRequired: true, user: { status: 'BANNED' } }),
      'ACCOUNT_RESTRICTED',
    ],
    [
      'a revoked session of a banned account',
      record('s-1', { revokedAt: at(-1), user: { status: 'BANNED' } }),
      'SESSION_ENDED',
    ],
    [
      'a member who owes reconsent',
      record('s-1', { reconsentRequired: true }),
      'RECONSENT_REQUIRED',
    ],
  ] as const)('closes %s', async (_, row, reason) => {
    given(row);

    const { standings } = await judge(['s-1']);

    expect(standings).toEqual([{ sessionId: 's-1', open: false, reason }]);
    expect(repository.refreshReconsentGate).not.toHaveBeenCalled();
  });

  it('keeps an account whose suspension ended at the database clock', async () => {
    given(record('s-1', { user: { status: 'SUSPENDED', suspendedUntil: NOW } }));

    expect((await judge(['s-1'])).standings[0]).toMatchObject({ open: true });
  });

  it('answers every request, and a session without a row is ended', async () => {
    given(record('s-2'));

    expect((await judge(['s-1', 's-2'])).standings).toEqual([
      { sessionId: 's-1', open: false, reason: 'SESSION_ENDED' },
      expect.objectContaining({ sessionId: 's-2', open: true }),
    ]);
  });

  describe('reconsent that took effect', () => {
    const effectiveAt = at(-HOUR / 2);

    beforeEach(() => {
      repository.readReconsentSchedule.mockResolvedValue({
        latestEffectiveAt: effectiveAt,
        nextEffectiveAt: null,
      });
    });

    it('reads the gate again although the stored check time does not know the version', async () => {
      given(record('s-1', { reconsentCheckAt: null, lastUsedAt: at(-HOUR) }));
      repository.refreshReconsentGate.mockResolvedValue({
        reconsentRequired: true,
        reconsentCheckAt: null,
      });

      const { standings } = await judge(['s-1']);

      expect(repository.refreshReconsentGate).toHaveBeenCalledExactlyOnceWith(
        's-1',
        'user-of-s-1',
        { effectiveAt },
      );
      expect(standings).toEqual([{ sessionId: 's-1', open: false, reason: 'RECONSENT_REQUIRED' }]);
    });

    it('remembers the effective time once the member is not held', async () => {
      given(record('s-1'));

      expect((await judge(['s-1'])).standings[0]).toMatchObject({
        open: true,
        reconsentEvaluatedThrough: effectiveAt,
      });
    });

    it('does not read it again for a session judged at that time or issued after it', async () => {
      given(record('s-1'));
      await judge(['s-1'], effectiveAt);
      given(record('s-1', { lastUsedAt: effectiveAt }));
      expect((await judge(['s-1'])).standings[0]).toMatchObject({
        open: true,
        reconsentEvaluatedThrough: effectiveAt,
      });

      expect(repository.refreshReconsentGate).not.toHaveBeenCalled();
    });

    it('reads it again for a session judged only against an earlier version', async () => {
      given(record('s-1'));

      await judge(['s-1'], at(-HOUR));

      expect(repository.refreshReconsentGate).toHaveBeenCalledOnce();
    });

    it('follows a stored check time that passed, a held session included', async () => {
      given(record('s-1', { reconsentCheckAt: NOW, reconsentRequired: true, lastUsedAt: NOW }));

      expect((await judge(['s-1'])).standings[0]).toMatchObject({ open: true });
      expect(repository.refreshReconsentGate).toHaveBeenCalledExactlyOnceWith(
        's-1',
        'user-of-s-1',
        {},
      );
    });

    it('keeps the stored answer when reading again fails, forgets nothing and reports it incomplete', async () => {
      given(record('s-1'), record('s-2'));
      repository.refreshReconsentGate.mockImplementation((id: string) =>
        id === 's-1'
          ? Promise.reject(new Error('serialization failure'))
          : Promise.resolve({ reconsentRequired: true, reconsentCheckAt: null }),
      );

      const result = await judge(['s-1', 's-2']);

      expect(result.incomplete).toBe(true);
      expect(result.standings).toEqual([
        { sessionId: 's-1', open: true, expiresAt: at(24 * HOUR), reconsentEvaluatedThrough: null },
        { sessionId: 's-2', open: false, reason: 'RECONSENT_REQUIRED' },
      ]);
      // The next judgment tries again.
      given(record('s-1'));
      repository.refreshReconsentGate.mockResolvedValue({
        reconsentRequired: true,
        reconsentCheckAt: null,
      });
      expect((await judge(['s-1'])).standings[0]).toMatchObject({ reason: 'RECONSENT_REQUIRED' });
    });

    it('reads a few sessions at a time and one session once', async () => {
      const ids = Array.from(
        { length: 2 * RECONSENT_REEVALUATION_CONCURRENCY + 1 },
        (_, index) => `s-${index}`,
      );
      given(...ids.map((id) => record(id)));
      const finish: Array<() => void> = [];
      let running = 0;
      let peak = 0;
      repository.refreshReconsentGate.mockImplementation(async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise<void>((resolve) => finish.push(resolve));
        running -= 1;
        return { reconsentRequired: false, reconsentCheckAt: null };
      });

      const judgments = [judge(ids), judge(ids)];
      await vi.waitFor(() => expect(finish).toHaveLength(RECONSENT_REEVALUATION_CONCURRENCY));
      let finished = 0;
      while (finished < ids.length) {
        await vi.waitFor(() => expect(finish.length).toBeGreaterThan(finished));
        finish[finished]?.();
        finished += 1;
      }
      const results = await Promise.all(judgments);

      expect(RECONSENT_REEVALUATION_CONCURRENCY).toBe(4);
      expect(peak).toBe(RECONSENT_REEVALUATION_CONCURRENCY);
      expect(repository.refreshReconsentGate).toHaveBeenCalledTimes(ids.length);
      for (const { standings } of results) {
        expect(standings.every((standing) => standing.open)).toBe(true);
      }
    });
  });

  it('fails as a whole when the database cannot be read', async () => {
    repository.findSessionStandings.mockRejectedValue(new Error('database unavailable'));

    await expect(judge(['s-1'])).rejects.toThrow('database unavailable');
  });
});
