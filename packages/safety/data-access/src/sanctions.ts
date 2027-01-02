import type {
  ParticipantVisibilityHoldKind,
  Prisma,
  ReportReason,
  UserAccountStatus,
} from '@repo/database/client';
import {
  sanctionNoticeStatus,
  suspensionEnd,
  type SanctionKind,
  type SanctionSeverity,
  type SanctionStepKind,
} from '@repo/safety-util';
import { endOfKoreaDate } from './korea-date.js';
import {
  findOpenParticipations,
  placeVisibilityHolds,
  releaseSanctionHolds,
  type ParticipantVisibilityClient,
} from './participant-visibility.js';
import { SafetyStateError } from './safety-state-error.js';

export type SanctionClient = ParticipantVisibilityClient &
  Pick<Prisma.TransactionClient, 'sanction'>;

export interface NewSanction {
  readonly targetUserId: string;
  /** `FEEDBACK` tells the member and restricts nothing. */
  readonly kind: SanctionStepKind | 'FEEDBACK';
  readonly severity: SanctionSeverity;
  readonly reason: ReportReason;
  /** The report it answers; null for a sanction without a report, which has a basis instead. */
  readonly reportCaseId: string | null;
  /** What the operator found, for a sanction without a report. */
  readonly basis?: string | null;
  /** The season the report is about, or the one that runs now; the member's records list the sanction under it. */
  readonly seasonId: string | null;
  /** The participation a content restriction reaches; the other kinds find theirs. */
  readonly participantId: string | null;
  readonly restriction: ParticipantVisibilityHoldKind;
  readonly stepOverrideReason: string | null;
  readonly operatorAuditEventId: string;
  readonly now: Date;
  /** Where a suspension is counted from when it replaces another one; otherwise it starts now. */
  readonly startsAt?: Date;
}

export interface ImposedSanction {
  readonly id: string;
  readonly kind: SanctionKind;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
}

/**
 * Writes a sanction and the holds it places on the member's participations: a suspension and a permanent ban hide every
 * one whose season has not ended, a content restriction reaches the reported one until its season ends. The account is
 * another domain: the caller writes it from `readMemberRestriction` in the same transaction.
 */
export async function imposeSanction(
  tx: SanctionClient,
  input: NewSanction,
): Promise<ImposedSanction> {
  const { kind, severity, targetUserId, now, startsAt = now } = input;
  const participations =
    kind === 'FEEDBACK' || kind === 'WARNING'
      ? []
      : await findOpenParticipations(tx, targetUserId, now);
  const restricted =
    kind === 'CONTENT_RESTRICTION'
      ? participations.find(({ id }) => id === input.participantId)
      : undefined;
  if (kind === 'CONTENT_RESTRICTION' && !restricted) {
    throw new SafetyStateError('PARTICIPATION_NOT_OPEN');
  }

  const endsAt = restricted
    ? endOfKoreaDate(restricted.seasonEndDate)
    : kind === 'SUSPENSION'
      ? suspensionEnd(severity, startsAt)
      : null;
  if (endsAt !== null && endsAt <= now) throw new SafetyStateError('SUSPENSION_ALREADY_OVER');
  const { id } = await tx.sanction.create({
    data: {
      targetUserId,
      kind,
      severity,
      reason: input.reason,
      reportCaseId: input.reportCaseId,
      basis: input.basis ?? null,
      seasonId: restricted?.seasonId ?? input.seasonId,
      participantId: restricted?.id ?? null,
      startsAt,
      endsAt,
      stepOverrideReason: input.stepOverrideReason,
      operatorAuditEventId: input.operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
  await placeVisibilityHolds(tx, {
    sanctionId: id,
    participantIds: restricted ? [restricted.id] : participations.map((open) => open.id),
    kind: restricted ? input.restriction : 'HIDE',
    now,
  });
  return { id, kind, startsAt, endsAt };
}

const SANCTION_RECORD_SELECT = {
  id: true,
  targetUserId: true,
  kind: true,
  reason: true,
  reportCaseId: true,
  basis: true,
  seasonId: true,
  startsAt: true,
  endsAt: true,
  revokedAt: true,
} as const satisfies Prisma.SanctionSelect;

/** A sanction as the operator who revokes or replaces it finds it. */
export type SanctionRecord = Prisma.SanctionGetPayload<{ select: typeof SANCTION_RECORD_SELECT }>;

export async function readSanction(
  client: Pick<SanctionClient, 'sanction'>,
  id: string,
): Promise<SanctionRecord> {
  const sanction = await client.sanction.findUnique({
    where: { id },
    select: SANCTION_RECORD_SELECT,
  });
  if (!sanction) throw new SafetyStateError('SANCTION_NOT_FOUND');
  return sanction;
}

export interface SanctionRevocation {
  readonly id: string;
  /** Why, in the operator's words. The member does not see it. */
  readonly reason: string;
  readonly operatorAuditEventId: string;
  readonly now: Date;
}

/**
 * Takes a sanction back, also one that has ended: a revoked sanction no longer counts for the next step or for what is
 * kept of a withdrawn member. Only what this sanction hides comes back. The account is another domain: the caller writes
 * it from `readMemberRestriction` in the same transaction.
 */
export async function revokeSanction(
  tx: SanctionClient,
  { id, reason, operatorAuditEventId, now }: SanctionRevocation,
): Promise<SanctionRecord> {
  const { count } = await tx.sanction.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now, revokeReason: reason, revokeAuditEventId: operatorAuditEventId },
  });
  const sanction = await readSanction(tx, id);
  if (count !== 1) throw new SafetyStateError('SANCTION_ALREADY_REVOKED');
  await releaseSanctionHolds(tx, { sanctionId: id, now });
  return sanction;
}

/** A warning or a restriction that still holds. Feedback and a sanction that ended can only be revoked. */
export function isReplaceableSanction(
  sanction: Pick<SanctionRecord, 'kind' | 'endsAt' | 'revokedAt'>,
  now: Date,
): boolean {
  return sanction.kind === 'WARNING'
    ? sanction.revokedAt === null
    : sanctionNoticeStatus(sanction, now) === 'ACTIVE';
}

/** What the operator puts in place of a sanction; the report, the basis and the season come from the old one. */
export type SanctionReplacement = SanctionRevocation & {
  readonly next: Pick<
    NewSanction,
    'severity' | 'reason' | 'participantId' | 'restriction' | 'stepOverrideReason'
  > & { readonly kind: SanctionStepKind };
};

/**
 * Revokes a sanction and imposes another in its place, which the old row names. A suspension that takes the place of a
 * suspension or a ban is counted from the start of the old one, so a changed length gives no second punishment for the
 * days already served.
 */
export async function replaceSanction(
  tx: SanctionClient,
  { next, ...revocation }: SanctionReplacement,
): Promise<{ readonly replaced: SanctionRecord; readonly imposed: ImposedSanction }> {
  const { id, operatorAuditEventId, now } = revocation;
  if (!isReplaceableSanction(await readSanction(tx, id), now)) {
    throw new SafetyStateError('SANCTION_NOT_REPLACEABLE');
  }
  const replaced = await revokeSanction(tx, revocation);
  const continues =
    next.kind === 'SUSPENSION' &&
    (replaced.kind === 'SUSPENSION' || replaced.kind === 'PERMANENT_BAN');
  const imposed = await imposeSanction(tx, {
    ...next,
    targetUserId: replaced.targetUserId,
    reportCaseId: replaced.reportCaseId,
    basis: replaced.basis,
    seasonId: replaced.seasonId,
    operatorAuditEventId,
    now,
    ...(continues ? { startsAt: replaced.startsAt } : {}),
  });
  await tx.sanction.updateMany({ where: { id }, data: { replacedBySanctionId: imposed.id } });
  return { replaced, imposed };
}

/** The account state that the sanctions of a member call for. `until` is null while a restriction has no end. */
export interface MemberRestriction {
  readonly status: UserAccountStatus;
  readonly until: Date | null;
}

/**
 * The account state from every sanction in force: a permanent ban first, then a suspension without an end, then the
 * suspension that ends last. A short suspension therefore never shortens or lifts a heavier one.
 */
export async function readMemberRestriction(
  client: Pick<SanctionClient, 'sanction'>,
  userId: string,
  now: Date,
): Promise<MemberRestriction> {
  const inForce = await client.sanction.findMany({
    where: {
      targetUserId: userId,
      kind: { in: ['SUSPENSION', 'PERMANENT_BAN'] },
      revokedAt: null,
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    },
    select: { kind: true, endsAt: true },
  });
  if (inForce.length === 0) return { status: 'ACTIVE', until: null };
  if (inForce.some(({ kind }) => kind === 'PERMANENT_BAN'))
    return { status: 'BANNED', until: null };
  const ends = inForce.map(({ endsAt }) => endsAt?.getTime() ?? null);
  const latest = ends.includes(null) ? null : Math.max(...ends.map(Number));
  return { status: 'SUSPENDED', until: latest === null ? null : new Date(latest) };
}
