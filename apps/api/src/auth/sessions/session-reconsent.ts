import type { Prisma } from '@repo/database/client';
import {
  readLegalReconsentGate,
  type LegalReconsentReadClient,
} from '#compliance/legal/queries/legal-reconsent-pending.query.js';

/** The reconsent gate columns of a session (AU-R156). */
export interface SessionReconsentGate {
  readonly reconsentRequired: boolean;
  /** When the guard must check the member again: an approved version that asks again takes effect. */
  readonly reconsentCheckAt: Date | null;
}

/** The gate reads the account kind with the published legal versions and the account's consents. */
export type SessionReconsentReadClient = LegalReconsentReadClient &
  Pick<Prisma.TransactionClient, 'userAccount'>;

/** The gate of a session that is never held: nothing pending and no time to check again. */
const UNGATED: SessionReconsentGate = { reconsentRequired: false, reconsentCheckAt: null };

/**
 * Runs the legal pending check for the account at `now` (the database clock). Unattended synthetic accounts (deploy
 * smoke and cron) are left out, so a version that asks again does not fail them; the Owner check account stays in
 * and consents like a member (D-AST5, catalog VO-15).
 */
export async function evaluateSessionReconsent(
  client: SessionReconsentReadClient,
  userId: string,
  now: Date,
): Promise<SessionReconsentGate> {
  const account = await client.userAccount.findUnique({
    where: { id: userId },
    select: { kind: true },
  });
  if (account?.kind === 'SYNTHETIC_UNATTENDED') {
    return UNGATED;
  }
  const gate = await readLegalReconsentGate(client, userId, now);
  return { reconsentRequired: gate.pending, reconsentCheckAt: gate.nextCheckAt };
}

/**
 * Clears the reconsent mark of every session of the member. The legal reconsent command reaches it through the
 * completion port, in the transaction whose consent left nothing pending, so no session stays behind the gate after
 * consent.
 */
export function clearSessionReconsentMarks(
  client: Pick<Prisma.TransactionClient, 'authSession'>,
  userId: string,
) {
  return client.authSession.updateMany({
    where: { userId, reconsentRequired: true },
    data: { reconsentRequired: false },
  });
}
