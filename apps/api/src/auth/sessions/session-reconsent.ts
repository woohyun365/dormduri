import type { Prisma } from '@repo/database/client';
import {
  readLegalReconsentGate,
  type LegalReconsentReadClient,
} from '../../legal/queries/legal-reconsent-pending.query.js';

/** The reconsent gate columns of a session (AU-R156). */
export interface SessionReconsentGate {
  readonly reconsentRequired: boolean;
  /** When the guard must check the member again: an approved version that asks again takes effect. */
  readonly reconsentCheckAt: Date | null;
}

/** Runs the legal pending check for the member at `now` (the database clock). */
export async function evaluateSessionReconsent(
  client: LegalReconsentReadClient,
  userId: string,
  now: Date,
): Promise<SessionReconsentGate> {
  const gate = await readLegalReconsentGate(client, userId, now);
  return { reconsentRequired: gate.pending, reconsentCheckAt: gate.nextCheckAt };
}

/**
 * Clears the reconsent mark of every session of the member. The legal reconsent command calls it in the
 * transaction whose consent left nothing pending, so no session stays behind the gate after consent.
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
