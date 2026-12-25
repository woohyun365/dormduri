import type { AccountSessionEndSignal } from '#user/auth/sessions/account-session-end-signal.js';
import type { RetentionSweepScheduler } from '../../lifecycle/retention-sweep.scheduler.js';
import type { PrismaService } from '#platform/database/prisma.service.js';
import type { AccountDeletionService } from '#user/account-lifecycle/account-deletion/account-deletion.service.js';
import type { RestoreReplayDeps } from './restore-replay.js';
import {
  discardPendingVerificationMails,
  revokeAllAuthSessions,
} from './restore-replay.repository.js';

/** The product services the restore replay runs on: the withdrawal command and the retention sweep of the API. */
export function createRestoreReplayDeps(input: {
  accountDeletion: Pick<AccountDeletionService, 'replayAccountDeletion'>;
  retentionSweep: Pick<RetentionSweepScheduler, 'runSweep'>;
  prisma: PrismaService;
  sessionEndSignal: Pick<AccountSessionEndSignal, 'send'>;
  reportError: RestoreReplayDeps['reportError'];
}): RestoreReplayDeps {
  const { accountDeletion, retentionSweep, prisma, sessionEndSignal } = input;
  return {
    getDatabaseNow: () => prisma.getDatabaseNow(),
    replayAccountDeletion: (userId, replay) =>
      accountDeletion.replayAccountDeletion(userId, replay),
    revokeAllAuthSessions: (revokedAt) =>
      revokeAllAuthSessions(prisma, sessionEndSignal, revokedAt),
    discardPendingVerificationMails: (discardedAt) =>
      discardPendingVerificationMails(prisma, discardedAt),
    // A manual run: it records no scheduled-run metrics.
    runRetentionSweep: () => retentionSweep.runSweep(),
    reportError: input.reportError,
  };
}
