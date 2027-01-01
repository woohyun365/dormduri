import { OPERATOR_PASSWORD_RESET_MINUTES } from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';
import { addMs, MINUTE_MS } from '#platform/time/clock.js';
import { generateOpaqueToken, sha256Hex } from '../crypto/tokens.js';

/** A password reset code is used once within this long (OA-R13, OA-R14). */
export const PASSWORD_RESET_TTL_MS = OPERATOR_PASSWORD_RESET_MINUTES * MINUTE_MS;

export interface IssuedPasswordReset {
  readonly resetId: string;
  readonly code: string;
  readonly expiresAt: string;
}

/** The prefix keeps reset codes and invitation codes in separate hash spaces. */
export function passwordResetCodeHash(code: string): string {
  return sha256Hex(`password-reset:${code}`);
}

export async function revokePendingPasswordResets(
  tx: BackofficeTransaction,
  accountId: string,
  now: Date,
): Promise<void> {
  await tx.adminPasswordReset.updateMany({
    where: { accountId, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { revokedAt: now },
  });
}

/**
 * Stores a new code for the account and ends its earlier pending code, so only the newest one works.
 * `issuedByAccountId` is null when the out-of-band command issues it as the system.
 */
export async function issuePasswordReset(
  tx: BackofficeTransaction,
  input: { accountId: string; issuedByAccountId: string | null; now: Date },
): Promise<IssuedPasswordReset> {
  await revokePendingPasswordResets(tx, input.accountId, input.now);
  const code = generateOpaqueToken();
  const expiresAt = addMs(input.now, PASSWORD_RESET_TTL_MS);
  const reset = await tx.adminPasswordReset.create({
    data: {
      accountId: input.accountId,
      codeHash: passwordResetCodeHash(code),
      issuedByAccountId: input.issuedByAccountId,
      expiresAt,
    },
    select: { id: true },
  });
  return { resetId: reset.id, code, expiresAt: expiresAt.toISOString() };
}
