import {
  normalizeDisplayIdentityNickname,
  parseDisplayIdentityNickname,
} from '@repo/account-contract';
import type { DisplayIdentityNicknameChangeReason, Prisma } from '@repo/database/client';

export type MemberNicknameChangeClient = Pick<
  Prisma.TransactionClient,
  'accountChangeEvent' | 'userDisplayIdentity' | 'userDisplayIdentityNicknameChangeEvent'
>;

/** A nickname as shown and as compared. */
export interface NicknameValue {
  readonly nickname: string;
  readonly normalized: string;
}

/** For a nickname that is stored already; it may be older than today's rules. */
export function toNicknameValue(nickname: string): NicknameValue {
  return { nickname, normalized: normalizeDisplayIdentityNickname(nickname) };
}

/** For a nickname the service makes: null when the rules of length and letters members follow refuse it (PM-R27). */
export function parseNicknameValue(nickname: string): NicknameValue | null {
  const parsed = parseDisplayIdentityNickname(nickname);
  return parsed.ok ? { nickname: parsed.value, normalized: parsed.normalized } : null;
}

/**
 * - `NICKNAME_CHANGED`: the member has another nickname, or changed it at another time, than the caller read.
 * - `NICKNAME_TAKEN`: another member took the nickname first. PostgreSQL has ended the transaction, so it must roll back.
 * - `NICKNAME_TEMPORARY`: an operator gave the member this nickname already.
 */
export type MemberNicknameChangeErrorCode =
  'NICKNAME_CHANGED' | 'NICKNAME_TAKEN' | 'NICKNAME_TEMPORARY';

/** A nickname that was not changed. The caller's transaction must roll back, its other rows included. */
export class MemberNicknameChangeError extends Error {
  constructor(readonly code: MemberNicknameChangeErrorCode) {
    super(`member nickname change refused: ${code}`);
    this.name = 'MemberNicknameChangeError';
  }
}

/**
 * The change a member makes. The caller has checked the word list, the 30 days since the last change and the season lock;
 * `current.nicknameChangedAt` is what it checked them with, so of two changes at once only one is written.
 */
export async function changeOwnNickname(
  tx: MemberNicknameChangeClient,
  input: {
    readonly userId: string;
    readonly current: NicknameValue & { readonly nicknameChangedAt: Date | null };
    readonly next: NicknameValue;
    readonly now: Date;
  },
): Promise<void> {
  const { userId, current, next, now } = input;
  await writeNickname(
    tx,
    { userId, nicknameChangedAt: current.nicknameChangedAt },
    { next, nicknameChangedAt: now },
  );
  await tx.userDisplayIdentityNicknameChangeEvent.create({
    data: {
      userId,
      source: 'USER_SELF',
      reason: 'USER_REQUEST',
      actorType: 'USER',
      actorId: userId,
      ...changedValues(current, next),
      changedAt: now,
    },
    select: { id: true },
  });
}

/** What an operator's change names in the member's records: the admin audit event and the measure, never the operator. */
interface OperatorChange {
  readonly userId: string;
  readonly contentMeasureId: string;
  readonly operatorAuditEventId: string;
  /** Whether the caller changed the copies of the nickname in the member's seasons with it. */
  readonly seasonProfileSnapshotUpdated: boolean;
  /** Database time of the caller's transaction. */
  readonly now: Date;
}

/**
 * Replaces the nickname with a temporary one, for an operator (docs/policies/community-safety.md 닉네임 제재 특칙). The
 * member may choose another one without waiting 30 days. The season lock and the wait do not stop an operator
 * (docs/policies/profile-model.md PM-R23), and the caller has checked that the member has not withdrawn.
 */
export async function enforceMemberNickname(
  tx: MemberNicknameChangeClient,
  input: OperatorChange & {
    /** The id of the change record, which the measure names. */
    readonly nicknameChangeId: string;
    readonly current: NicknameValue;
    readonly temporary: NicknameValue;
    readonly reason: Extract<
      DisplayIdentityNicknameChangeReason,
      'RESERVED_OR_BLOCKED_TERM' | 'REPORT_REVIEW' | 'SAFETY_INCIDENT'
    >;
  },
): Promise<void> {
  const { nicknameChangeId, current, temporary, reason, ...change } = input;
  if (await isTemporaryNickname(tx, change.userId, current)) {
    throw new MemberNicknameChangeError('NICKNAME_TEMPORARY');
  }
  await writeOperatorChange(tx, change, {
    id: nicknameChangeId,
    current,
    next: temporary,
    reason,
    type: 'NICKNAME_ENFORCED',
  });
}

/** What a restore finds: the nickname the measure replaced and why the live nickname can or cannot go back. */
export interface NicknameRestoration {
  readonly temporary: NicknameValue;
  readonly original: NicknameValue;
  /** Another member uses the original nickname now. */
  readonly originalTaken: boolean;
  /** `KEPT_MEMBER_CHOICE` comes first: a member who chose a nickname keeps it whether the original is free or not. */
  readonly outcome: 'RESTORED' | 'KEPT_MEMBER_CHOICE' | 'KEPT_ORIGINAL_TAKEN';
}

/** Judges the restore of a nickname measure from the change that measure made. */
export async function readNicknameRestoration(
  tx: MemberNicknameChangeClient,
  { userId, nicknameChangeId }: { readonly userId: string; readonly nicknameChangeId: string },
): Promise<NicknameRestoration> {
  const change = await tx.userDisplayIdentityNicknameChangeEvent.findUniqueOrThrow({
    where: { id: nicknameChangeId },
    select: {
      previousNickname: true,
      previousNicknameNormalized: true,
      nextNickname: true,
      nextNicknameNormalized: true,
    },
  });
  const original = {
    nickname: change.previousNickname,
    normalized: change.previousNicknameNormalized,
  };
  const temporary = { nickname: change.nextNickname, normalized: change.nextNicknameNormalized };
  const live = await tx.userDisplayIdentity.findUniqueOrThrow({
    where: { userId },
    select: { nicknameNormalized: true },
  });
  const owner = await tx.userDisplayIdentity.findUnique({
    where: { nicknameNormalized: original.normalized },
    select: { userId: true },
  });
  const originalTaken = owner !== null && owner.userId !== userId;
  const keptOrRestored = originalTaken ? 'KEPT_ORIGINAL_TAKEN' : 'RESTORED';
  return {
    temporary,
    original,
    originalTaken,
    outcome:
      live.nicknameNormalized === temporary.normalized ? keptOrRestored : 'KEPT_MEMBER_CHOICE',
  };
}

/** Puts the original nickname back. The caller calls it only for the outcome `RESTORED`. */
export async function restoreMemberNickname(
  tx: MemberNicknameChangeClient,
  input: OperatorChange & Pick<NicknameRestoration, 'temporary' | 'original'>,
): Promise<void> {
  const { temporary, original, ...change } = input;
  await writeOperatorChange(tx, change, {
    current: temporary,
    next: original,
    reason: 'ENFORCEMENT_LIFTED',
    type: 'NICKNAME_RESTORED',
  });
}

/** The last change of the nickname tells: a member who chose one since has a change of their own after the operator's. */
async function isTemporaryNickname(
  tx: MemberNicknameChangeClient,
  userId: string,
  current: NicknameValue,
): Promise<boolean> {
  const last = await tx.userDisplayIdentityNicknameChangeEvent.findFirst({
    where: { userId },
    orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    select: { actorType: true, reason: true, nextNicknameNormalized: true },
  });
  return (
    last !== null &&
    last.actorType === 'ADMIN' &&
    last.reason !== 'ENFORCEMENT_LIFTED' &&
    last.nextNicknameNormalized === current.normalized
  );
}

async function writeOperatorChange(
  tx: MemberNicknameChangeClient,
  {
    userId,
    contentMeasureId,
    operatorAuditEventId,
    seasonProfileSnapshotUpdated,
    now,
  }: OperatorChange,
  change: {
    readonly id?: string;
    readonly current: NicknameValue;
    readonly next: NicknameValue;
    readonly reason: DisplayIdentityNicknameChangeReason;
    readonly type: 'NICKNAME_ENFORCED' | 'NICKNAME_RESTORED';
  },
): Promise<void> {
  const { id, current, next, reason, type } = change;
  await writeNickname(
    tx,
    { userId, nicknameNormalized: current.normalized },
    { next, nicknameChangedAt: null },
  );
  await tx.userDisplayIdentityNicknameChangeEvent.create({
    data: {
      ...(id === undefined ? {} : { id }),
      userId,
      source: 'POLICY_ENFORCEMENT',
      reason,
      actorType: 'ADMIN',
      operatorAuditEventId,
      contentMeasureId,
      ...changedValues(current, next),
      seasonProfileSnapshotUpdated,
      changedAt: now,
    },
    select: { id: true },
  });
  await tx.accountChangeEvent.create({
    data: { userId, type, actorType: 'ADMIN', operatorAuditEventId, createdAt: now },
    select: { id: true },
  });
}

/** Prisma moves `updatedAt` with every write; by it a nickname check knows a nickname it has not judged. */
async function writeNickname(
  tx: MemberNicknameChangeClient,
  where: Prisma.UserDisplayIdentityWhereInput & { readonly userId: string },
  { next, nicknameChangedAt }: { next: NicknameValue; nicknameChangedAt: Date | null },
): Promise<void> {
  const { count } = await tx.userDisplayIdentity
    .updateMany({
      where,
      data: {
        nickname: next.nickname,
        nicknameNormalized: next.normalized,
        nicknameChangedAt,
      },
    })
    .catch((error: unknown) => {
      // The normalized nickname is the only unique column this writes.
      if (error instanceof Error && 'code' in error && error.code === 'P2002') {
        throw new MemberNicknameChangeError('NICKNAME_TAKEN');
      }
      throw error;
    });
  if (count !== 1) throw new MemberNicknameChangeError('NICKNAME_CHANGED');
}

function changedValues(previous: NicknameValue, next: NicknameValue) {
  return {
    previousNickname: previous.nickname,
    previousNicknameNormalized: previous.normalized,
    nextNickname: next.nickname,
    nextNicknameNormalized: next.normalized,
  };
}
