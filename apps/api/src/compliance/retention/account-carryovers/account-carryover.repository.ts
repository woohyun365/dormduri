import type { Prisma } from '@repo/database/client';
import { disposeEndedAccountCarryovers } from '@repo/database/sql';
import { retainedEmailHash } from '@repo/retention-data-access';
import {
  RETENTION_DAY_MS,
  SAFETY_RECORD_RETENTION_DAYS,
  THREE_YEARS_DAYS,
} from '../catalogue/retention-periods.js';
import { readRetentionIdentityHmacKey } from '../config/retention-keys.js';
import { leavesWithdrawalRecords } from './withdrawal-records-effective-at.js';

const keepUntilOf = (withdrawnAt: Date) =>
  new Date(withdrawnAt.getTime() + THREE_YEARS_DAYS * RETENTION_DAY_MS);

/** A measure made before this is past its retention period, so it no longer counts for a member (DR-R27). */
export function carriedMeasuresSince(at: Date): Date {
  return new Date(at.getTime() - SAFETY_RECORD_RETENTION_DAYS * RETENTION_DAY_MS);
}

/** Written by the retention_worker role in the withdrawal transaction; the row keeps the keyed hash, not the email. */
export async function createAccountCarryoverTx(
  tx: Pick<Prisma.TransactionClient, 'accountCarryover'>,
  input: { withdrawnUserId: string; email: string; withdrawnAt: Date },
): Promise<void> {
  if (!leavesWithdrawalRecords(input.withdrawnAt)) {
    return;
  }
  const hmacKey = readRetentionIdentityHmacKey();
  await tx.accountCarryover.create({
    data: {
      emailHash: retainedEmailHash(hmacKey, input.email),
      hmacKeyVersion: hmacKey.keyVersion,
      withdrawnUserId: input.withdrawnUserId,
      keepUntil: keepUntilOf(input.withdrawnAt),
    },
    select: { id: true },
  });
}

/**
 * The same for a member who had already withdrawn when a report about them came in. The email itself is gone, so the hash
 * comes from the identity anchor; nothing is written once the anchor is disposed or when the row exists.
 */
export async function createAccountCarryoverFromAnchorTx(
  tx: Pick<Prisma.TransactionClient, 'accountCarryover' | 'retainedIdentity'>,
  input: { withdrawnUserId: string; now: Date },
): Promise<void> {
  const { withdrawnUserId } = input;
  const anchor = await tx.retainedIdentity.findUnique({
    where: { originalUserId: withdrawnUserId },
    select: { emailHash: true, deletedAt: true },
  });
  if (!anchor?.emailHash || !leavesWithdrawalRecords(anchor.deletedAt)) {
    return;
  }
  const keepUntil = keepUntilOf(anchor.deletedAt);
  if (keepUntil.getTime() <= input.now.getTime()) {
    return;
  }
  await tx.accountCarryover.createMany({
    data: [
      {
        emailHash: anchor.emailHash,
        // The anchor keeps no key version; its hash was made with the one key in use.
        hmacKeyVersion: readRetentionIdentityHmacKey().keyVersion,
        withdrawnUserId,
        keepUntil,
      },
    ],
    skipDuplicates: true,
  });
}

/**
 * Points every link of this email that has not ended at the account just made, also one an earlier sign-up had taken, and
 * returns the withdrawn accounts. One statement whatever it finds.
 */
export async function linkAccountCarryoversTx(
  tx: Pick<Prisma.TransactionClient, 'accountCarryover'>,
  input: { email: string; userId: string; now: Date },
): Promise<string[]> {
  const linked = await tx.accountCarryover.updateManyAndReturn({
    where: {
      emailHash: retainedEmailHash(readRetentionIdentityHmacKey(), input.email),
      keepUntil: { gt: input.now },
    },
    data: { currentUserId: input.userId, linkedAt: input.now },
    select: { withdrawnUserId: true },
  });
  return linked.map((carryover) => carryover.withdrawnUserId);
}

/**
 * Deletes the links that ended or have nothing left to carry, at most `limit`, and returns how many. With
 * `withdrawnUserId` it settles one member at once, after a report about them closed or a measure was lifted.
 */
export async function disposeEndedAccountCarryoversTx(
  tx: Pick<Prisma.TransactionClient, '$queryRawTyped'>,
  input: { now: Date; limit: number; withdrawnUserId?: string },
): Promise<number> {
  const [row] = await tx.$queryRawTyped<disposeEndedAccountCarryovers.Result>(
    disposeEndedAccountCarryovers(
      input.now,
      input.limit,
      'account-carryover',
      carriedMeasuresSince(input.now),
      input.withdrawnUserId ?? null,
    ),
  );
  return row?.deletedCount ?? 0;
}
