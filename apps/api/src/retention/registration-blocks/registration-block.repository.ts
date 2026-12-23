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
