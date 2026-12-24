import type {
  ParticipantVisibilityHoldKind,
  Prisma,
  ReportReason,
  UserAccountStatus,
} from '@repo/database/client';
import {
  suspensionEnd,
  type SanctionKind,
  type SanctionSeverity,
  type SanctionStepKind,
} from '@repo/safety-util';
import { endOfKoreaDate } from './korea-date.js';
import {
  findOpenParticipations,
  placeVisibilityHolds,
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
  readonly reportCaseId: string;
  /** The season the report is about, under which the member's records list the sanction. */
  readonly seasonId: string | null;
  /** The participation a content restriction reaches; the other kinds find theirs. */
  readonly participantId: string | null;
  readonly restriction: ParticipantVisibilityHoldKind;
  readonly stepOverrideReason: string | null;
  readonly operatorAuditEventId: string;
  readonly now: Date;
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
  const { kind, severity, targetUserId, now } = input;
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
      ? suspensionEnd(severity, now)
      : null;
  const { id } = await tx.sanction.create({
    data: {
      targetUserId,
      kind,
      severity,
      reason: input.reason,
      reportCaseId: input.reportCaseId,
      seasonId: restricted?.seasonId ?? input.seasonId,
      participantId: restricted?.id ?? null,
      startsAt: now,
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
  return { id, kind, startsAt: now, endsAt };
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
