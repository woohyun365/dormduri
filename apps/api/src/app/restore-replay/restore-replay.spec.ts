import { describe, expect, it, vi } from 'vitest';
import type { RetentionSweepResult } from '../../lifecycle/retention-sweep.types.js';
import type { AccountDeletionReplayOutcome } from '#user/account-lifecycle/account-deletion/request-account-deletion.command.js';
import { runRestoreReplay, type RestoreReplayDeps } from './restore-replay.js';

const NOW = new Date('2026-12-13T09:00:00.000Z');
const ACCOUNTS = [
  {
    userId: '0b6f5f0e-6a43-4f3e-9d2a-1c4d8e7f6a51',
    deletedAt: new Date('2026-12-13T08:51:00.000Z'),
  },
  {
    userId: '7c1e2d3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f',
    deletedAt: new Date('2026-12-13T08:52:00.000Z'),
  },
  {
    userId: '1d2c3b4a-5f6e-4d7c-8b9a-0f1e2d3c4b5a',
    deletedAt: new Date('2026-12-13T08:53:00.000Z'),
  },
  {
    userId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
    deletedAt: new Date('2026-12-13T08:54:00.000Z'),
  },
  {
    userId: '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
    deletedAt: new Date('2026-12-13T08:55:00.000Z'),
  },
];

function sweepRun(
  overrides: Partial<RetentionSweepResult> & { results?: Record<string, unknown> } = {},
): RetentionSweepResult {
  return {
    ranAt: NOW.toISOString(),
    results: {
      'thread-retention-activation': { activatedCount: 0 },
      'archive-job-retry': {
        processedCount: 0,
        succeededCount: 0,
        retryScheduledCount: 0,
        manualReviewCount: 0,
        waitingConditionCount: 0,
      },
      'retention-access-log': {
        disposedCount: 0,
        batchCount: 0,
        oldestDueAt: null,
        stoppedBy: 'drained',
      },
      ...overrides.results,
    },
    failedTasks: overrides.failedTasks ?? [],
    disabledTasks: overrides.disabledTasks ?? [],
    deferredTasks: overrides.deferredTasks ?? [],
  };
}

function makeDeps(options: {
  outcomes?: Array<AccountDeletionReplayOutcome | Error>;
  sweeps?: Array<RetentionSweepResult | Error>;
}) {
  const calls: string[] = [];
  const outcomes = [...(options.outcomes ?? [])];
  const sweeps = [...(options.sweeps ?? [sweepRun()])];
  const deps = {
    getDatabaseNow: vi.fn(() => Promise.resolve(NOW)),
    replayAccountDeletion: vi.fn(() => {
      calls.push('account');
      const next = outcomes.shift() ?? 'deleted';
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    }),
    revokeAllAuthSessions: vi.fn(() => {
      calls.push('sessions');
      return Promise.resolve(12);
    }),
    discardPendingVerificationMails: vi.fn(() => {
      calls.push('mails');
      return Promise.resolve(2);
    }),
    runRetentionSweep: vi.fn(() => {
      calls.push('sweep');
      const next = sweeps.shift() ?? sweepRun();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    }),
    reportError: vi.fn(),
  } satisfies RestoreReplayDeps;
  return { deps, calls };
}

describe('runRestoreReplay', () => {
  it('replays every listed withdrawal with its original time, then ends sessions, discards mails and sweeps', async () => {
    const { deps, calls } = makeDeps({
      outcomes: ['deleted', 'already-deleted', 'not-found', 'season-blocked', 'deleted'],
      sweeps: [
        sweepRun({
          results: {
            'retention-access-log': {
              disposedCount: 7,
              batchCount: 1,
              oldestDueAt: null,
              stoppedBy: 'drained',
            },
          },
        }),
      ],
    });

    const summary = await runRestoreReplay(deps, { accounts: ACCOUNTS });

    expect(deps.replayAccountDeletion.mock.calls).toEqual(
      ACCOUNTS.map((account) => [account.userId, { deletedAt: account.deletedAt }]),
    );
    expect(calls).toEqual([
      'account',
      'account',
      'account',
      'account',
      'account',
      'sessions',
      'mails',
      'sweep',
    ]);
    expect(deps.revokeAllAuthSessions).toHaveBeenCalledWith(NOW);
    expect(deps.discardPendingVerificationMails).toHaveBeenCalledWith(NOW);
    expect(summary).toEqual({
      complete: true,
      accounts: {
        listed: 5,
        deleted: 2,
        alreadyDeleted: 1,
        notFound: 1,
        seasonBlocked: 1,
        failed: 0,
      },
      sessionsRevoked: 12,
      verificationMailsDiscarded: 2,
      retentionSweep: {
        runs: 1,
        drained: true,
        disposedRows: 7,
        archiveJobsSucceeded: 0,
        archiveJobsRetryScheduled: 0,
        archiveJobsManualReview: 0,
        notDrainedTasks: [],
        failedTasks: [],
        disabledTasks: [],
      },
    });
    for (const account of ACCOUNTS) {
      expect(JSON.stringify(summary)).not.toContain(account.userId);
    }
  });

  it('counts a failed account, reports only the error, goes on with the rest and is not complete', async () => {
    const failure = new Error(`row ${ACCOUNTS[0]!.userId} failed`);
    const { deps } = makeDeps({ outcomes: [failure, 'deleted'] });

    const summary = await runRestoreReplay(deps, { accounts: ACCOUNTS.slice(0, 2) });

    expect(summary.accounts).toMatchObject({ listed: 2, deleted: 1, failed: 1 });
    expect(summary.complete).toBe(false);
    expect(deps.reportError).toHaveBeenCalledWith('account', failure);
    expect(JSON.stringify(summary)).not.toContain(ACCOUNTS[0]!.userId);
  });

  it('runs without an account list when the replaced database could not be read', async () => {
    const { deps, calls } = makeDeps({});

    const summary = await runRestoreReplay(deps, { accounts: null });

    expect(deps.replayAccountDeletion).not.toHaveBeenCalled();
    expect(calls).toEqual(['sessions', 'mails', 'sweep']);
    expect(summary).toMatchObject({ complete: true, accounts: null, sessionsRevoked: 12 });
  });

  it('sweeps again until no task has a due row, a deferred task or a full archive batch left', async () => {
    const { deps } = makeDeps({
      sweeps: [
        sweepRun({
          results: {
            'retention-access-log': {
              disposedCount: 500,
              batchCount: 5,
              oldestDueAt: '2026-12-01T00:00:00.000Z',
              stoppedBy: 'time-limit',
            },
          },
          deferredTasks: ['data-disposal-record'],
        }),
        sweepRun({
          results: {
            'archive-job-retry': {
              processedCount: 3,
              succeededCount: 2,
              retryScheduledCount: 1,
              manualReviewCount: 0,
              waitingConditionCount: 0,
            },
            'retention-access-log': {
              disposedCount: 20,
              batchCount: 1,
              oldestDueAt: null,
              stoppedBy: 'drained',
            },
          },
        }),
        sweepRun(),
      ],
    });

    const summary = await runRestoreReplay(deps, { accounts: null });

    expect(deps.runRetentionSweep).toHaveBeenCalledTimes(3);
    expect(summary.retentionSweep).toEqual({
      runs: 3,
      drained: true,
      disposedRows: 520,
      archiveJobsSucceeded: 2,
      archiveJobsRetryScheduled: 1,
      archiveJobsManualReview: 0,
      notDrainedTasks: [],
      failedTasks: [],
      disabledTasks: [],
    });
  });

  it('stops at the run limit and names what is still due, failed or turned off', async () => {
    const stuck = sweepRun({
      results: {
        'retention-access-log': {
          disposedCount: 100,
          batchCount: 1,
          oldestDueAt: '2026-12-01T00:00:00.000Z',
          stoppedBy: 'time-limit',
        },
      },
      failedTasks: ['auth-login-attempt'],
      disabledTasks: ['retained-vault-object'],
    });
    const { deps } = makeDeps({ sweeps: [stuck, stuck] });

    const summary = await runRestoreReplay(deps, { accounts: null, maxSweepRuns: 2 });

    expect(deps.runRetentionSweep).toHaveBeenCalledTimes(2);
    expect(summary.complete).toBe(false);
    expect(summary.retentionSweep).toMatchObject({
      runs: 2,
      drained: false,
      disposedRows: 200,
      notDrainedTasks: ['retention-access-log'],
      failedTasks: ['auth-login-attempt'],
      disabledTasks: ['retained-vault-object'],
    });
  });

  it('treats a turned-off task as not drained even when every other task is', async () => {
    const { deps } = makeDeps({
      sweeps: [sweepRun({ disabledTasks: ['retention-access-log'] })],
    });

    const summary = await runRestoreReplay(deps, { accounts: null, maxSweepRuns: 1 });

    expect(summary.complete).toBe(false);
    expect(summary.retentionSweep.disabledTasks).toEqual(['retention-access-log']);
  });

  it('reports a sweep that throws and stops sweeping', async () => {
    const failure = new Error('connection lost');
    const { deps } = makeDeps({ sweeps: [failure] });

    const summary = await runRestoreReplay(deps, { accounts: null });

    expect(deps.runRetentionSweep).toHaveBeenCalledTimes(1);
    expect(deps.reportError).toHaveBeenCalledWith('retention-sweep', failure);
    expect(summary.complete).toBe(false);
    expect(summary.retentionSweep).toMatchObject({
      runs: 1,
      drained: false,
      failedTasks: ['retention-sweep'],
    });
  });
});
