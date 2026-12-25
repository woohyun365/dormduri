import type { ParticipantVisibilityHoldKind, Prisma } from '@repo/database/client';
import { koreaDate } from './korea-date.js';

export type ParticipantVisibilityClient = Pick<
  Prisma.TransactionClient,
  'participantVisibilityHold' | 'seasonParticipant'
>;

/** A member's participation in a season that has not ended, the only one a restriction can reach. */
export interface OpenParticipation {
  readonly id: string;
  readonly seasonId: string;
  /** The last day of the season, a date column. */
  readonly seasonEndDate: Date;
}

export async function findOpenParticipations(
  client: Pick<ParticipantVisibilityClient, 'seasonParticipant'>,
  userId: string,
  now: Date,
): Promise<OpenParticipation[]> {
  const rows = await client.seasonParticipant.findMany({
    where: { userId, season: { seasonEndDate: { gte: koreaDate(now) } } },
    orderBy: { id: 'asc' },
    select: { id: true, seasonId: true, season: { select: { seasonEndDate: true } } },
  });
  return rows.map(({ id, seasonId, season }) => ({
    id,
    seasonId,
    seasonEndDate: season.seasonEndDate,
  }));
}

export async function placeVisibilityHolds(
  tx: ParticipantVisibilityClient,
  input: {
    readonly sanctionId: string;
    readonly participantIds: readonly string[];
    readonly kind: ParticipantVisibilityHoldKind;
    readonly now: Date;
  },
): Promise<void> {
  const { sanctionId, participantIds, kind, now } = input;
  if (participantIds.length === 0) return;
  await tx.participantVisibilityHold.createMany({
    data: participantIds.map((participantId) => ({
      sanctionId,
      participantId,
      kind,
      placedAt: now,
    })),
  });
  await projectVisibility(tx, participantIds, now);
}

/** Lifts the holds of suspensions of a member that have run out. Returns how many it lifted. */
export async function releaseEndedSuspensionHolds(
  tx: ParticipantVisibilityClient,
  { userId, now }: { readonly userId: string; readonly now: Date },
): Promise<number> {
  const holds = await tx.participantVisibilityHold.findMany({
    where: {
      ...endedSuspensionHold(now),
      sanction: { ...endedSuspension(now), targetUserId: userId },
    },
    select: { id: true, participantId: true },
  });
  if (holds.length === 0) return 0;
  const { count } = await tx.participantVisibilityHold.updateMany({
    where: { id: { in: holds.map(({ id }) => id) }, releasedAt: null },
    data: { releasedAt: now },
  });
  await projectVisibility(tx, [...new Set(holds.map(({ participantId }) => participantId))], now);
  return count;
}

/** Lifts what one sanction hides. A participation that another sanction hides too stays hidden. */
export async function releaseSanctionHolds(
  tx: ParticipantVisibilityClient,
  { sanctionId, now }: { readonly sanctionId: string; readonly now: Date },
): Promise<void> {
  const open = { sanctionId, releasedAt: null };
  const holds = await tx.participantVisibilityHold.findMany({
    where: open,
    select: { participantId: true },
  });
  if (holds.length === 0) return;
  await tx.participantVisibilityHold.updateMany({ where: open, data: { releasedAt: now } });
  await projectVisibility(tx, [...new Set(holds.map(({ participantId }) => participantId))], now);
}

/** Members with a hold of a suspension that has run out. */
export async function findEndedSuspensionHoldUserIds(
  client: Pick<ParticipantVisibilityClient, 'participantVisibilityHold'>,
  now: Date,
): Promise<string[]> {
  const holds = await client.participantVisibilityHold.findMany({
    where: endedSuspensionHold(now),
    select: { sanction: { select: { targetUserId: true } } },
  });
  return [...new Set(holds.map(({ sanction }) => sanction.targetUserId))];
}

function endedSuspension(now: Date) {
  return { kind: 'SUSPENSION', endsAt: { lte: now } } as const satisfies Prisma.SanctionWhereInput;
}

function endedSuspensionHold(now: Date) {
  return {
    releasedAt: null,
    sanction: endedSuspension(now),
  } as const satisfies Prisma.ParticipantVisibilityHoldWhereInput;
}

/**
 * Writes what the open holds of a participation say: the time of the earliest one of each kind, or null. Lifting one
 * hold therefore leaves the participation hidden while another holds.
 */
async function projectVisibility(
  tx: ParticipantVisibilityClient,
  participantIds: readonly string[],
  now: Date,
): Promise<void> {
  const open = await tx.participantVisibilityHold.findMany({
    where: { participantId: { in: [...participantIds] }, releasedAt: null },
    orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
    select: { participantId: true, kind: true, placedAt: true },
  });
  for (const participantId of participantIds) {
    const since = (kind: ParticipantVisibilityHoldKind) =>
      open.find((hold) => hold.participantId === participantId && hold.kind === kind)?.placedAt ??
      null;
    const hiddenByAdminAt = since('HIDE');
    await tx.seasonParticipant.updateMany({
      where: { id: participantId },
      data: {
        hiddenByAdminAt,
        hiddenReasonCode: hiddenByAdminAt === null ? null : 'POLICY_VIOLATION',
        deactivatedAt: since('DEACTIVATE'),
        updatedAt: now,
      },
    });
  }
}
