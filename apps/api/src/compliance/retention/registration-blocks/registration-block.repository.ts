import type { Prisma } from '@repo/database/client';
import type { RegistrationBlockReason } from '@repo/database/enums';
import { retainedEmailHash } from '@repo/retention-data-access';
import { readRetentionIdentityHmacKey } from '../config/retention-keys.js';

/** Why and until when the email of a withdrawing account cannot open a new account. */
export interface RegistrationBlock {
  readonly reason: RegistrationBlockReason;
  readonly sanctionId: string | null;
  readonly blockedUntil: Date;
}

/** Written by the retention_worker role in the withdrawal transaction; the row keeps the keyed hash, not the email. */
export async function createRegistrationBlockTx(
  tx: Pick<Prisma.TransactionClient, 'registrationBlock'>,
  input: { withdrawnUserId: string; email: string; block: RegistrationBlock },
): Promise<void> {
  const hmacKey = readRetentionIdentityHmacKey();
  await tx.registrationBlock.create({
    data: {
      emailHash: retainedEmailHash(hmacKey, input.email),
      hmacKeyVersion: hmacKey.keyVersion,
      withdrawnUserId: input.withdrawnUserId,
      ...input.block,
    },
    select: { id: true },
  });
}

/**
 * Makes the block of a withdrawn member equal to `block`, in the retention_worker role: a changed end or reason is
 * rewritten and a block that no longer applies is deleted with its hash. A new row takes the hash from the identity
 * anchor, because the email itself is gone, so it is not made once the anchor is disposed or when `mayCreate` is false.
 */
export async function settleRegistrationBlockTx(
  tx: Pick<Prisma.TransactionClient, 'registrationBlock' | 'retainedIdentity'>,
  input: { withdrawnUserId: string; block: RegistrationBlock | null; mayCreate: boolean },
): Promise<void> {
  const { withdrawnUserId, block } = input;
  if (!block) {
    await tx.registrationBlock.deleteMany({ where: { withdrawnUserId } });
    return;
  }
  const { count } = await tx.registrationBlock.updateMany({
    where: { withdrawnUserId },
    data: block,
  });
  if (count > 0 || !input.mayCreate) {
    return;
  }
  const anchor = await tx.retainedIdentity.findUnique({
    where: { originalUserId: withdrawnUserId },
    select: { emailHash: true },
  });
  if (!anchor?.emailHash) {
    return;
  }
  // The anchor keeps no key version; its hash was made with the one key in use.
  await tx.registrationBlock.create({
    data: {
      emailHash: anchor.emailHash,
      hmacKeyVersion: readRetentionIdentityHmacKey().keyVersion,
      withdrawnUserId,
      ...block,
    },
    select: { id: true },
  });
}

/** Whether a block that has not ended names this email. */
export async function isRegistrationBlocked(
  client: Pick<Prisma.TransactionClient, 'registrationBlock'>,
  input: { email: string; now: Date },
): Promise<boolean> {
  const block = await client.registrationBlock.findFirst({
    where: {
      emailHash: retainedEmailHash(readRetentionIdentityHmacKey(), input.email),
      blockedUntil: { gt: input.now },
    },
    select: { id: true },
  });
  return block !== null;
}
