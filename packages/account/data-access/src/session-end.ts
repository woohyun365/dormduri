import type { Prisma } from '@repo/database/client';

/** Tells the user API instances that sessions of these members ended. It goes out only when the transaction commits. */
export interface SessionEndSignal {
  send(
    tx: Pick<Prisma.TransactionClient, '$queryRawTyped'>,
    userIds: readonly string[],
  ): Promise<void>;
}

export type MemberSessionEndClient = Pick<
  Prisma.TransactionClient,
  'authSession' | 'userAccount' | 'authSecurityEvent' | 'accountChangeEvent' | '$queryRawTyped'
>;

/**
 * - `MEMBER_NOT_FOUND`: no account has this id.
 * - `MEMBER_WITHDRAWN`: the withdrawal ended the sessions already, and the member's records take no more rows.
 */
export type MemberSessionEndErrorCode = 'MEMBER_NOT_FOUND' | 'MEMBER_WITHDRAWN';

/** The account the sessions cannot be ended for. The caller's transaction must roll back, its audit row included. */
export class MemberSessionEndError extends Error {
  constructor(readonly code: MemberSessionEndErrorCode) {
    super(`member session end refused: ${code}`);
    this.name = 'MemberSessionEndError';
  }
}

export interface MemberSessionEnd {
  readonly userId: string;
  /** The admin audit row the caller wrote first in the same transaction. The member's records name no operator. */
  readonly operatorAuditEventId: string;
  /** Database time of the caller's transaction. */
  readonly now: Date;
  readonly sessionEndSignal: SessionEndSignal;
}

/**
 * Ends every session of one member that has not ended, for an operator, and leaves the account as it was
 * (docs/policies/authentication.md AU-R155). The security event, the account change and the signal that closes the open
 * realtime connections (AU-R163) share the caller's Read Committed transaction. A member with no open session still gets
 * both records: the operator acted.
 *
 * The sessions are written before the account is read. A withdrawal under way holds their rows, so this waits for it and
 * then reads the withdrawn account.
 */
export async function endMemberSessions(
  tx: MemberSessionEndClient,
  { userId, operatorAuditEventId, now, sessionEndSignal }: MemberSessionEnd,
): Promise<{ readonly endedSessionCount: number }> {
  const { count } = await tx.authSession.updateMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    data: { revokedAt: now },
  });
  const account = await tx.userAccount.findUnique({
    where: { id: userId },
    select: { deletedAt: true },
  });
  if (account === null) throw new MemberSessionEndError('MEMBER_NOT_FOUND');
  if (account.deletedAt !== null) throw new MemberSessionEndError('MEMBER_WITHDRAWN');

  await tx.authSecurityEvent.create({
    data: {
      type: 'SESSION_REVOKE_ALL',
      severity: 'WARNING',
      targetUserId: userId,
      metadata: { reason: 'revoke_all', revokedCount: count },
      createdAt: now,
    },
    select: { id: true },
  });
  await tx.accountChangeEvent.create({
    data: {
      userId,
      type: 'SESSIONS_ENDED_BY_OPERATOR',
      actorType: 'ADMIN',
      operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
  if (count > 0) await sessionEndSignal.send(tx, [userId]);
  return { endedSessionCount: count };
}
