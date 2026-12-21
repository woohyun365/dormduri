import type { Prisma } from '@repo/database/client';
import type { AuthMailKind } from '@repo/database/enums';
import { pruneOldAuthVerificationMails } from '@repo/database/sql';

/**
 * Verification code mails: their rows are deleted 90 days after delivery ended, or after expiry when delivery never
 * ended (data-retention.md, the auth mail row). The SQL statement names the same kinds.
 */
export const AUTH_VERIFICATION_MAIL_KINDS = [
  'SIGNUP_VERIFICATION',
  'PASSWORD_RESET_VERIFICATION',
  'PASSWORD_CHANGE_VERIFICATION',
  'RECOVERY_EMAIL_VERIFICATION',
  'FIND_EMAIL_VERIFICATION',
] as const satisfies readonly AuthMailKind[];

/** Account notice mails: their rows stay with the account row and go when it is deleted. */
export const AUTH_ACCOUNT_NOTICE_MAIL_KINDS = [
  'PASSWORD_CHANGED',
  'LEGAL_REVISION_NOTICE',
] as const satisfies readonly AuthMailKind[];

export function pruneAuthVerificationMailsBefore(
  tx: Prisma.TransactionClient,
  batch: { cutoff: Date; limit: number; task: string; now: Date },
) {
  return tx.$queryRawTyped<pruneOldAuthVerificationMails.Result>(
    pruneOldAuthVerificationMails(batch.cutoff, batch.limit, batch.task, batch.now),
  );
}

/** The oldest delivery end and the oldest expiry of an undelivered mail, both before the cutoff. */
export async function findOldestAuthVerificationMailBases(
  tx: Prisma.TransactionClient,
  cutoff: Date,
): Promise<Array<Date | null | undefined>> {
  const kinds = { mailKind: { in: [...AUTH_VERIFICATION_MAIL_KINDS] } };
  const [completed, expired] = await Promise.all([
    tx.authMailOutboxEvent.findFirst({
      where: { ...kinds, completedAt: { lt: cutoff } },
      orderBy: { completedAt: 'asc' },
      select: { completedAt: true },
    }),
    tx.authMailOutboxEvent.findFirst({
      where: { ...kinds, completedAt: null, expiresAt: { lt: cutoff } },
      orderBy: { expiresAt: 'asc' },
      select: { expiresAt: true },
    }),
  ]);
  return [completed?.completedAt, expired?.expiresAt];
}
