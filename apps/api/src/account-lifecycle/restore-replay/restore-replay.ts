import type { RetentionSweepResult } from '../../lifecycle/retention-sweep.types.js';
import type { RetentionDisposalTaskRun } from '#compliance/retention/application/ports/retention-sweep.port.js';
import type { ArchiveJobSweepResult } from '#compliance/retention/archive-jobs/archive-job.types.js';
import type { AccountDeletionReplayOutcome } from '#user/account-lifecycle/account-deletion/request-account-deletion.command.js';
import type { RestoreReplayAccount } from './restore-replay-accounts.js';

/** A run that still finds due rows after this many retention sweep runs stops and reports what is left. */
export const RESTORE_REPLAY_MAX_SWEEP_RUNS = 10;

export interface RestoreReplayDeps {
  getDatabaseNow(): Promise<Date>;
  replayAccountDeletion(
    userId: string,
    input: { deletedAt: Date },
  ): Promise<AccountDeletionReplayOutcome>;
  revokeAllAuthSessions(revokedAt: Date): Promise<number>;
  discardPendingVerificationMails(discardedAt: Date): Promise<number>;
  runRetentionSweep(): Promise<RetentionSweepResult>;
  /** Reports the class of an error, never its message: an error may quote a row value. */
  reportError(step: 'account' | 'retention-sweep', error: unknown): void;
}

export interface RestoreReplaySummary {
  /** Every account replayed or skipped, every session and verification mail handled and nothing left due. */
  complete: boolean;
  /** Null when the run had no account list (the replaced database could not be read). */
  accounts: {
    listed: number;
    deleted: number;
    alreadyDeleted: number;
    notFound: number;
    seasonBlocked: number;
    failed: number;
  } | null;
  sessionsRevoked: number;
  verificationMailsDiscarded: number;
  retentionSweep: {
    runs: number;
    drained: boolean;
    disposedRows: number;
    archiveJobsSucceeded: number;
    archiveJobsRetryScheduled: number;
    archiveJobsManualReview: number;
    notDrainedTasks: string[];
    failedTasks: string[];
    disabledTasks: string[];
  };
}

const OUTCOME_COUNT_KEY = {
  deleted: 'deleted',
  'already-deleted': 'alreadyDeleted',
  'not-found': 'notFound',
  'season-blocked': 'seasonBlocked',
} as const satisfies Record<AccountDeletionReplayOutcome, string>;

/**
 * Puts a restored database back in step before traffic (data-retention.md DR-R14): withdraws again every listed
 * account that withdrew after the restore point, ends every session, discards the verification code mails that had
 * not gone out and runs the retention sweep until no row is due. The summary holds counts only, no account id. A
 * second run with the same list finds the accounts withdrawn and changes nothing more.
 */
export async function runRestoreReplay(
  deps: RestoreReplayDeps,
  input: { accounts: readonly RestoreReplayAccount[] | null; maxSweepRuns?: number },
): Promise<RestoreReplaySummary> {
  const accounts = input.accounts === null ? null : await replayAccounts(deps, input.accounts);

  const now = await deps.getDatabaseNow();
  const sessionsRevoked = await deps.revokeAllAuthSessions(now);
  const verificationMailsDiscarded = await deps.discardPendingVerificationMails(now);

  const retentionSweep = await sweepUntilDrained(
    deps,
    input.maxSweepRuns ?? RESTORE_REPLAY_MAX_SWEEP_RUNS,
  );

  return {
    complete: (accounts === null || accounts.failed === 0) && retentionSweep.drained,
    accounts,
    sessionsRevoked,
    verificationMailsDiscarded,
    retentionSweep,
  };
}

async function replayAccounts(deps: RestoreReplayDeps, accounts: readonly RestoreReplayAccount[]) {
  const counts = {
    listed: accounts.length,
    deleted: 0,
    alreadyDeleted: 0,
    notFound: 0,
    seasonBlocked: 0,
    failed: 0,
  };
  for (const account of accounts) {
    try {
      const outcome = await deps.replayAccountDeletion(account.userId, {
        deletedAt: account.deletedAt,
      });
      counts[OUTCOME_COUNT_KEY[outcome]] += 1;
    } catch (error) {
      counts.failed += 1;
      deps.reportError('account', error);
    }
  }
  return counts;
}

async function sweepUntilDrained(deps: RestoreReplayDeps, maxRuns: number) {
  const totals = {
    runs: 0,
    drained: false,
    disposedRows: 0,
    archiveJobsSucceeded: 0,
    archiveJobsRetryScheduled: 0,
    archiveJobsManualReview: 0,
    notDrainedTasks: [] as string[],
    failedTasks: [] as string[],
    disabledTasks: [] as string[],
  };

  while (totals.runs < maxRuns && !totals.drained) {
    totals.runs += 1;
    let run: RetentionSweepResult;
    try {
      run = await deps.runRetentionSweep();
    } catch (error) {
      deps.reportError('retention-sweep', error);
      totals.failedTasks = ['retention-sweep'];
      break;
    }

    const notDrained: string[] = [];
    let archiveJobsProcessed = 0;
    for (const [name, result] of Object.entries(run.results)) {
      if (isDisposalTaskRun(result)) {
        totals.disposedRows += result.disposedCount;
        if (result.stoppedBy !== 'drained' || result.oldestDueAt !== null) {
          notDrained.push(name);
        }
      } else if (name === 'archive-job-retry') {
        const archive = result as ArchiveJobSweepResult;
        archiveJobsProcessed = archive.processedCount;
        totals.archiveJobsSucceeded += archive.succeededCount;
        totals.archiveJobsRetryScheduled += archive.retryScheduledCount;
        totals.archiveJobsManualReview += archive.manualReviewCount;
      }
    }
    if (archiveJobsProcessed > 0) {
      // Another run claims the archive jobs a full batch left due.
      notDrained.push('archive-job-retry');
    }

    totals.notDrainedTasks = [...notDrained, ...run.deferredTasks];
    totals.failedTasks = [...run.failedTasks];
    totals.disabledTasks = [...run.disabledTasks];
    totals.drained =
      totals.notDrainedTasks.length === 0 &&
      totals.failedTasks.length === 0 &&
      totals.disabledTasks.length === 0;
  }

  return totals;
}

function isDisposalTaskRun(result: unknown): result is RetentionDisposalTaskRun {
  return typeof result === 'object' && result !== null && 'stoppedBy' in result;
}
