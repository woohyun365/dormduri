import type { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';

type RestoreReplayClient = Pick<PrismaService, 'authMailOutboxEvent'>;

/** The update and its signals grow with the members signed in, so they take longer than Prisma's 5,000 ms limit. */
export const RESTORE_REPLAY_SESSION_TRANSACTION_TIMEOUT_MS = 60_000;

/**
 * Ends every session the restored copy brought back: sessions that a member ended, or that a password change or a
 * withdrawal ended, after the restore point are live again in the copy. Every member signs in again. The session end
 * signal goes out in the same transaction, for an API that already serves the copy.
 */
export async function revokeAllAuthSessions(
  prisma: Pick<PrismaService, '$transaction'>,
  sessionEndSignal: Pick<AccountSessionEndSignal, 'send'>,
  revokedAt: Date,
): Promise<number> {
  return prisma.$transaction(
    async (tx) => {
      const revoked = await tx.authSession.updateManyAndReturn({
        where: { revokedAt: null },
        data: { revokedAt },
        select: { userId: true },
      });
      await sessionEndSignal.send(
        tx,
        revoked.map((session) => session.userId),
      );
      return revoked.length;
    },
    { timeout: RESTORE_REPLAY_SESSION_TRANSACTION_TIMEOUT_MS },
  );
}

/**
 * Discards the verification code mails that had not gone out in the restored copy (waiting or claimed), with
 * their encrypted envelope: a code asked for before the restore point may already have gone out once. Legal
 * revision notices and password change notices stay; the dispatcher already skips an expired mail and the notice
 * of a member who withdrew.
 */
export async function discardPendingVerificationMails(
  client: RestoreReplayClient,
  discardedAt: Date,
): Promise<number> {
  const { count } = await client.authMailOutboxEvent.updateMany({
    where: {
      mailKind: {
        in: [
          'SIGNUP_VERIFICATION',
          'PASSWORD_RESET_VERIFICATION',
          'PASSWORD_CHANGE_VERIFICATION',
          'RECOVERY_EMAIL_VERIFICATION',
          'FIND_EMAIL_VERIFICATION',
        ],
      },
      status: { in: ['PENDING', 'PROCESSING'] },
    },
    data: {
      status: 'SUPERSEDED',
      payloadCiphertext: null,
      payloadIv: null,
      payloadAuthTag: null,
      lockedAt: null,
      lockedBy: null,
      completedAt: discardedAt,
      updatedAt: discardedAt,
    },
  });
  return count;
}
